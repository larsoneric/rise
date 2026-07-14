/**
 * workoutService — program-day resolution, the lazy missed-sweep, and the
 * WorkoutInstance status machine helpers (architecture.md §3 + M3 resolved decisions).
 */
import fs from "node:fs";
import { z } from "zod";
import { prisma } from "../db/client.js";
import {
  programSchema,
  type ProgramDefinition,
  type ScoringType,
} from "../schemas/content.js";
import { addDays, dateStringToUtc, todayLocalDate, utcToDateString } from "../utils/dates.js";

// Program version files are immutable once written, so caching by path is safe.
const programCache = new Map<string, ProgramDefinition>();

export function loadProgramFile(filePath: string): ProgramDefinition {
  const cached = programCache.get(filePath);
  if (cached) return cached;
  const parsed = programSchema.parse(JSON.parse(fs.readFileSync(filePath, "utf8")));
  programCache.set(filePath, parsed);
  return parsed;
}

/** Exposed for tests that rewrite program files under the same temp path. */
export function clearProgramCache(): void {
  programCache.clear();
}

export interface ResolvedExercise {
  exerciseSlug: string;
  name: string;
  description: string;
  instructions: string;
  scoringType: ScoringType;
  scoringConfig: Record<string, unknown>; // effective: library config + schedule override
  xpValue: number; // effective: xpOverride ?? library xpValue
  tags: string[];
  sets?: number;
  reps?: number;
  blockLabel: string;
}

export interface ResolvedDay {
  title: string;
  estimatedMinutes?: number;
  weekNumber: number;
  dayKey: string;
  exercises: ResolvedExercise[];
}

export class WorkoutError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 400,
  ) {
    super(message);
  }
}

/** Resolve a WorkoutInstance's day: program JSON day entry + exercise library rows + overrides. */
export async function resolveInstanceDay(instance: {
  weekNumber: number;
  dayKey: string;
  assignment: { template: { filePath: string; name: string; slug: string } };
}): Promise<ResolvedDay> {
  const program = loadProgramFile(instance.assignment.template.filePath);
  const week = program.schedule.find((w) => w.week === instance.weekNumber);
  const day = week?.days.find((d) => d.dayKey === instance.dayKey);
  if (!day) {
    throw new WorkoutError(
      `program "${program.slug}" has no week ${instance.weekNumber} / ${instance.dayKey} entry`,
      500,
    );
  }

  const slugs = [...new Set(day.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseSlug)))];
  const rows = await prisma.exercise.findMany({ where: { slug: { in: slugs } } });
  const bySlug = new Map(rows.map((r) => [r.slug, r]));

  const exercises: ResolvedExercise[] = [];
  for (const block of day.blocks) {
    for (const e of block.exercises) {
      const row = bySlug.get(e.exerciseSlug);
      if (!row) throw new WorkoutError(`exercise "${e.exerciseSlug}" not found in library`, 500);
      exercises.push({
        exerciseSlug: e.exerciseSlug,
        name: row.name,
        description: row.description,
        instructions: row.instructions,
        scoringType: row.scoringType as ScoringType,
        scoringConfig: { ...JSON.parse(row.scoringConfig), ...(e.scoringOverride ?? {}) },
        xpValue: e.xpOverride ?? row.xpValue,
        tags: row.tags ? JSON.parse(row.tags) : [],
        sets: e.sets,
        reps: e.reps,
        blockLabel: block.label,
      });
    }
  }

  return {
    title: day.title,
    estimatedMinutes: day.estimatedMinutes,
    weekNumber: instance.weekNumber,
    dayKey: instance.dayKey,
    exercises,
  };
}

/**
 * Lazy pending -> missed sweep (no cron by design): flip this athlete's pending
 * instances whose scheduledDate is before today. Called by every endpoint that
 * reads or acts on instances, so the status is correct by observation time.
 */
export async function sweepMissed(athleteId: string, today: string = todayLocalDate()): Promise<number> {
  const result = await prisma.workoutInstance.updateMany({
    where: {
      status: "pending",
      scheduledDate: { lt: dateStringToUtc(today) },
      assignment: { athleteId },
    },
    data: { status: "missed" },
  });
  return result.count;
}

/**
 * The reschedule rest-day rule: the day after the instance's ORIGINAL scheduled
 * date must have no other instance in the SAME assignment (any status), the move
 * must be one-time, and the target must not already be in the past.
 * Deliberately never looks at other assignments (resolved decision).
 */
export async function checkMoveToTomorrow(
  instance: {
    id: string;
    assignmentId: string;
    status: string;
    scheduledDate: Date;
    rescheduledFromDate: Date | null;
  },
  today: string = todayLocalDate(),
): Promise<{ ok: boolean; targetDate: string; reason?: string }> {
  const targetDate = addDays(utcToDateString(instance.scheduledDate), 1);
  if (!["pending", "missed"].includes(instance.status)) {
    return { ok: false, targetDate, reason: `a ${instance.status} workout can't be moved` };
  }
  if (instance.rescheduledFromDate !== null) {
    return { ok: false, targetDate, reason: "this workout was already moved once — no chaining" };
  }
  if (targetDate < today) {
    return { ok: false, targetDate, reason: `the day after its original date (${targetDate}) has already passed` };
  }
  const clash = await prisma.workoutInstance.findFirst({
    where: {
      assignmentId: instance.assignmentId,
      id: { not: instance.id },
      scheduledDate: dateStringToUtc(targetDate),
    },
  });
  if (clash) {
    return { ok: false, targetDate, reason: `${targetDate} isn't a rest day in this program` };
  }
  return { ok: true, targetDate };
}

// ---------- Result value validation (architecture.md §4 result shapes) ----------

const measurementValue = z.strictObject({ value: z.number().finite() });
const repsValue = z.strictObject({ reps: z.number().int().min(0) });
const countValue = z
  .strictObject({ successCount: z.number().int().min(0), attempts: z.number().int().min(1) })
  .refine((v) => v.successCount <= v.attempts, { message: "successCount can't exceed attempts" });
const booleanValue = z.strictObject({ passed: z.boolean() });

function scaleValue(config: Record<string, unknown>) {
  const min = typeof config.min === "number" ? config.min : 1;
  const max = typeof config.max === "number" ? config.max : 5;
  return z.strictObject({ rating: z.number().int().min(min).max(max) });
}

export function valueSchemaFor(scoringType: ScoringType, config: Record<string, unknown>): z.ZodType<unknown> {
  switch (scoringType) {
    case "measurement":
      return measurementValue;
    case "reps":
      return repsValue;
    case "count":
      return countValue;
    case "boolean":
      return booleanValue;
    case "scale":
      return scaleValue(config);
  }
}

export interface StoredExerciseResult {
  exerciseSlug: string;
  scoringType: ScoringType;
  value: unknown;
  notes?: string;
}

export const submittedResultsSchema = z
  .array(
    z.strictObject({
      exerciseSlug: z.string().min(1),
      value: z.unknown(),
      notes: z.string().max(500).optional(),
    }),
  )
  .min(1);

/**
 * Validate submitted results against the day's scheduled exercises:
 * every scheduled exercise needs exactly one result, no extras, and each value
 * must match its exercise's scoring-type shape (server-side scoringType, never
 * trusted from the client). Returns the storable entries.
 */
export function validateResults(
  day: ResolvedDay,
  submitted: z.infer<typeof submittedResultsSchema>,
): StoredExerciseResult[] {
  const submittedSlugs = submitted.map((r) => r.exerciseSlug);
  if (new Set(submittedSlugs).size !== submittedSlugs.length) {
    throw new WorkoutError("duplicate exerciseSlug in results");
  }
  const scheduled = new Map(day.exercises.map((e) => [e.exerciseSlug, e]));
  const unknown = submittedSlugs.filter((s) => !scheduled.has(s));
  if (unknown.length > 0) {
    throw new WorkoutError(`results include exercises not in this workout: ${unknown.join(", ")}`);
  }
  const missing = [...scheduled.keys()].filter((s) => !submittedSlugs.includes(s));
  if (missing.length > 0) {
    throw new WorkoutError(`missing results for: ${missing.join(", ")}`);
  }

  return submitted.map((r) => {
    const exercise = scheduled.get(r.exerciseSlug)!;
    const parsed = valueSchemaFor(exercise.scoringType, exercise.scoringConfig).safeParse(r.value);
    if (!parsed.success) {
      throw new WorkoutError(
        `invalid ${exercise.scoringType} value for "${r.exerciseSlug}": ${z.prettifyError(parsed.error)}`,
      );
    }
    return {
      exerciseSlug: r.exerciseSlug,
      scoringType: exercise.scoringType,
      value: parsed.data,
      ...(r.notes ? { notes: r.notes } : {}),
    };
  });
}

/** Effective XP for completing a day: Σ per-exercise XP, value-independent. */
export function dayXp(day: ResolvedDay): number {
  return day.exercises.reduce((sum, e) => sum + e.xpValue, 0);
}
