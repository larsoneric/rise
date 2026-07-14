/**
 * checkInService — resolves which check-ins are due (sport + program scoped, by
 * frequency), derives autoComputed values from Exercise.tags history, and
 * evaluates gates: a tripped gate skips that assignment's pending workout today
 * (architecture.md §3/§4 + "Gamification details pinned during M4").
 */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { prisma } from "../db/client.js";
import {
  sportSchema,
  type CheckInDefinition,
  type SportDefinition,
} from "../schemas/content.js";
import {
  loadProgramFile,
  resolveInstanceDay,
  sweepMissed,
  valueSchemaFor,
  WorkoutError,
} from "./workoutService.js";
import { dateStringToUtc, todayLocalDate, utcToDateString } from "../utils/dates.js";

export interface DueCheckIn {
  key: string;
  label: string; // {placeholders} substituted
  scoringType: CheckInDefinition["scoringType"];
  scoringConfig: Record<string, unknown>;
  frequency: string;
  scope: "sport" | "program";
  scopeId: string; // sportId, or programAssignment.id
  programName: string | null;
  hasGate: boolean;
  autoComputed: { key: string; value: number | null; display: string } | null;
}

function frequencyTag(frequency: string): string | null {
  const m = /^on_([a-z0-9_]+)_days$/.exec(frequency);
  return m ? m[1] : null;
}

function loadSportDefinition(dataPath: string, sportId: string): SportDefinition | null {
  const file = path.join(dataPath, "sports", `${sportId}.json`);
  try {
    return sportSchema.parse(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch {
    return null;
  }
}

/**
 * Days since the most recent COMPLETED instance whose day contained a <tag>-tagged
 * exercise — derived from real WorkoutResult/Exercise history, athlete-wide.
 * null = no such completion on record.
 */
export async function daysSinceLastTagged(athleteId: string, tag: string, today: string = todayLocalDate()): Promise<number | null> {
  const tagged = await prisma.exercise.findMany({ where: { tags: { not: null } }, select: { slug: true, tags: true } });
  const taggedSlugs = new Set(
    tagged.filter((e) => (JSON.parse(e.tags!) as string[]).includes(tag)).map((e) => e.slug),
  );
  if (taggedSlugs.size === 0) return null;

  const results = await prisma.workoutResult.findMany({
    where: { athleteId, workoutInstance: { status: "completed" } },
    select: { exerciseResults: true, workoutInstance: { select: { scheduledDate: true } } },
  });

  let latest: string | null = null;
  for (const r of results) {
    const slugs = (JSON.parse(r.exerciseResults) as { exerciseSlug: string }[]).map((e) => e.exerciseSlug);
    if (!slugs.some((s) => taggedSlugs.has(s))) continue;
    const date = utcToDateString(r.workoutInstance.scheduledDate);
    if (date <= today && (latest === null || date > latest)) latest = date;
  }
  if (latest === null) return null;

  const diffMs = dateStringToUtc(today).getTime() - dateStringToUtc(latest).getTime();
  return Math.round(diffMs / 86_400_000);
}

function substituteLabel(label: string, key: string, value: number | null): { label: string; display: string } {
  // No record = it's been a while — "7+" is the safe substitution for a rest-confirm question.
  const display = value === null ? "7+" : String(value);
  return { label: label.replaceAll(`{${key}}`, display), display };
}

interface TodayInstance {
  id: string;
  status: string;
  assignmentId: string;
  weekNumber: number;
  dayKey: string;
  assignment: { id: string; template: { filePath: string; name: string; slug: string; sportId: string } };
}

async function todaysInstances(athleteId: string, today: string): Promise<TodayInstance[]> {
  return prisma.workoutInstance.findMany({
    where: {
      scheduledDate: dateStringToUtc(today),
      assignment: { athleteId, status: "active" },
    },
    include: { assignment: { include: { template: true } } },
  });
}

async function answeredTodayKeys(athleteId: string, today: string): Promise<Set<string>> {
  const responses = await prisma.checkInResponse.findMany({ where: { athleteId } });
  return new Set(
    responses
      .filter((r) => todayLocalDate(r.recordedAt) === today)
      .map((r) => `${r.scope}:${r.scopeId}:${r.checkInKey}`),
  );
}

async function dayHasTag(instance: TodayInstance, tag: string): Promise<boolean> {
  const day = await resolveInstanceDay(instance);
  return day.exercises.some((e) => e.tags.includes(tag));
}

export async function getDueCheckIns(athleteId: string, dataPath: string, today: string = todayLocalDate()): Promise<DueCheckIn[]> {
  await sweepMissed(athleteId, today);
  const instances = await todaysInstances(athleteId, today);
  // Check-ins are a pre-workout ritual: only due while a relevant workout is still pending.
  const pending = instances.filter((w) => w.status === "pending");
  if (pending.length === 0) return [];

  const answered = await answeredTodayKeys(athleteId, today);
  const due: DueCheckIn[] = [];

  async function resolveDefinition(
    def: CheckInDefinition,
    scope: "sport" | "program",
    scopeId: string,
    programName: string | null,
    tagInstance: TodayInstance | null, // instance whose day decides on_<tag>_days dueness
  ): Promise<void> {
    if (answered.has(`${scope}:${scopeId}:${def.key}`)) return;
    const tag = frequencyTag(def.frequency);
    if (tag !== null) {
      if (!tagInstance || !(await dayHasTag(tagInstance, tag))) return;
    }
    let label = def.label;
    let autoComputed: DueCheckIn["autoComputed"] = null;
    if (def.autoComputed && tag) {
      const value = await daysSinceLastTagged(athleteId, tag, today);
      const sub = substituteLabel(def.label, def.autoComputed, value);
      label = sub.label;
      autoComputed = { key: def.autoComputed, value, display: sub.display };
    }
    due.push({
      key: def.key,
      label,
      scoringType: def.scoringType,
      scoringConfig: def.scoringConfig as Record<string, unknown>,
      frequency: def.frequency,
      scope,
      scopeId,
      programName,
      hasGate: def.gate !== undefined,
      autoComputed,
    });
  }

  // Sport-scoped: one instance per sport having ≥1 pending instance today
  const bySport = new Map<string, TodayInstance[]>();
  for (const w of pending) {
    const sportId = w.assignment.template.sportId;
    bySport.set(sportId, [...(bySport.get(sportId) ?? []), w]);
  }
  for (const [sportId, sportInstances] of bySport) {
    const sport = loadSportDefinition(dataPath, sportId);
    if (!sport) continue;
    for (const def of sport.checkIns) {
      // for on_<tag>_days, due if ANY of today's pending instances in this sport has the tag
      let tagInstance: TodayInstance | null = sportInstances[0];
      const tag = frequencyTag(def.frequency);
      if (tag) {
        tagInstance = null;
        for (const w of sportInstances) {
          if (await dayHasTag(w, tag)) {
            tagInstance = w;
            break;
          }
        }
        if (!tagInstance) continue;
      }
      await resolveDefinition(def, "sport", sportId, null, tagInstance);
    }
  }

  // Program-scoped: per pending instance's assignment
  for (const w of pending) {
    const program = loadProgramFile(w.assignment.template.filePath);
    for (const def of program.checkIns) {
      await resolveDefinition(def, "program", w.assignmentId, w.assignment.template.name, w);
    }
  }

  return due;
}

// --------------------------------------------------------------- submission

const submissionSchema = z.strictObject({
  checkInKey: z.string().min(1),
  scope: z.enum(["sport", "program"]),
  scopeId: z.string().min(1),
  value: z.unknown(),
});
export type CheckInSubmission = z.infer<typeof submissionSchema>;
export { submissionSchema as checkInSubmissionSchema };

export interface GateOutcome {
  evaluated: boolean;
  failed: boolean;
  skippedInstanceId: string | null;
}

export interface SubmitResult {
  responseId: string;
  gate: GateOutcome;
}

function gateFails(gate: NonNullable<CheckInDefinition["gate"]>, value: Record<string, unknown>): boolean {
  const failWhen = gate.failWhen;
  if ("equals" in failWhen) {
    return value.passed === failWhen.equals;
  }
  const numeric = typeof value.rating === "number" ? value.rating : typeof value.value === "number" ? value.value : null;
  if (numeric === null) return false;
  switch (failWhen.op) {
    case ">=": return numeric >= failWhen.value;
    case "<=": return numeric <= failWhen.value;
    case ">": return numeric > failWhen.value;
    case "<": return numeric < failWhen.value;
    case "==": return numeric === failWhen.value;
    default: return false;
  }
}

export async function submitCheckIn(
  athleteId: string,
  submission: CheckInSubmission,
  dataPath: string,
  today: string = todayLocalDate(),
): Promise<SubmitResult> {
  await sweepMissed(athleteId, today);

  // Locate the definition in its scope
  let def: CheckInDefinition | undefined;
  let assignmentId: string | null = null;
  if (submission.scope === "program") {
    const assignment = await prisma.programAssignment.findFirst({
      where: { id: submission.scopeId, athleteId },
      include: { template: true },
    });
    if (!assignment) throw new WorkoutError("assignment not found for this athlete", 404);
    def = loadProgramFile(assignment.template.filePath).checkIns.find((c) => c.key === submission.checkInKey);
    assignmentId = assignment.id;
  } else {
    const sport = loadSportDefinition(dataPath, submission.scopeId);
    def = sport?.checkIns.find((c) => c.key === submission.checkInKey);
  }
  if (!def) {
    throw new WorkoutError(`no check-in "${submission.checkInKey}" defined for ${submission.scope} "${submission.scopeId}"`, 404);
  }

  const parsed = valueSchemaFor(def.scoringType, def.scoringConfig as Record<string, unknown>).safeParse(submission.value);
  if (!parsed.success) {
    throw new WorkoutError(`invalid ${def.scoringType} answer: ${z.prettifyError(parsed.error)}`);
  }
  const value = parsed.data as Record<string, unknown>;

  const response = await prisma.checkInResponse.create({
    data: {
      athleteId,
      checkInKey: def.key,
      scope: submission.scope,
      scopeId: submission.scopeId,
      value: JSON.stringify(value),
    },
  });

  // Gates are honored on program-scoped check-ins only (resolved decision, M4).
  const gate: GateOutcome = { evaluated: false, failed: false, skippedInstanceId: null };
  if (def.gate && submission.scope === "program" && assignmentId) {
    gate.evaluated = true;
    gate.failed = gateFails(def.gate, value);
    if (gate.failed) {
      const target = await prisma.workoutInstance.findFirst({
        where: { assignmentId, scheduledDate: dateStringToUtc(today), status: "pending" },
      });
      if (target) {
        await prisma.workoutInstance.update({
          where: { id: target.id },
          data: { status: "skipped", skipCheckInKey: def.key, skippedAt: new Date() },
        });
        gate.skippedInstanceId = target.id;
      }
    }
  }

  return { responseId: response.id, gate };
}
