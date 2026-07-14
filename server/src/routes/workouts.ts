import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../db/client.js";
import {
  checkMoveToTomorrow,
  dayXp,
  resolveInstanceDay,
  submittedResultsSchema,
  sweepMissed,
  validateResults,
  WorkoutError,
} from "../services/workoutService.js";
import { applyCompletionGamification } from "../services/gamificationEngine.js";
import { dataPath } from "../config.js";
import { dateStringToUtc, todayLocalDate, utcToDateString } from "../utils/dates.js";

const CHILD_SAFE = { config: { childSafe: true } };

const instanceInclude = {
  assignment: { include: { template: true } },
  result: true,
} as const;

async function getInstance(id: string) {
  return prisma.workoutInstance.findUnique({ where: { id }, include: instanceInclude });
}

type InstanceWithContext = NonNullable<Awaited<ReturnType<typeof getInstance>>>;

function instanceSummary(w: InstanceWithContext) {
  return {
    id: w.id,
    assignmentId: w.assignmentId,
    status: w.status,
    scheduledDate: utcToDateString(w.scheduledDate),
    weekNumber: w.weekNumber,
    dayKey: w.dayKey,
    program: {
      slug: w.assignment.template.slug,
      version: w.assignment.template.version,
      name: w.assignment.template.name,
      sportId: w.assignment.template.sportId,
    },
    excuseReason: w.excuseReason,
    excusedAt: w.excusedAt,
    rescheduledFromDate: w.rescheduledFromDate ? utcToDateString(w.rescheduledFromDate) : null,
    rescheduledAt: w.rescheduledAt,
    skipCheckInKey: w.skipCheckInKey, // set by M4's check-in gates; already first-class here
    skippedAt: w.skippedAt,
    result: w.result
      ? {
          id: w.result.id,
          completedAt: w.result.completedAt,
          xpEarned: w.result.xpEarned,
          editedAt: w.result.editedAt,
          exerciseResults: JSON.parse(w.result.exerciseResults),
        }
      : null,
  };
}

export default async function workoutRoutes(app: FastifyInstance): Promise<void> {
  // ---- today: ALL of today's instances across active assignments + rest-day flag ----
  app.get<{ Params: { id: string } }>("/api/athletes/:id/today", async (req, reply) => {
    const athlete = await prisma.athlete.findUnique({ where: { id: req.params.id } });
    if (!athlete) return reply.code(404).send({ error: "athlete not found" });

    const today = todayLocalDate();
    await sweepMissed(athlete.id, today);

    const instances = await prisma.workoutInstance.findMany({
      where: {
        scheduledDate: dateStringToUtc(today),
        assignment: { athleteId: athlete.id, status: "active" },
      },
      include: instanceInclude,
      orderBy: { id: "asc" },
    });

    const workouts = [];
    for (const w of instances) {
      const day = await resolveInstanceDay(w);
      const move = await checkMoveToTomorrow(w, today);
      workouts.push({
        ...instanceSummary(w),
        title: day.title,
        estimatedMinutes: day.estimatedMinutes ?? null,
        exerciseCount: day.exercises.length,
        xpValue: dayXp(day),
        canMoveToTomorrow: move.ok,
      });
    }

    return { date: today, restDay: workouts.length === 0, workouts };
  });

  // ---- full day detail for the workout runner ----
  app.get<{ Params: { id: string } }>("/api/workout-instances/:id", async (req, reply) => {
    const instance = await getInstance(req.params.id);
    if (!instance) return reply.code(404).send({ error: "workout not found" });
    await sweepMissed(instance.assignment.athleteId);
    const fresh = (await getInstance(req.params.id))!;
    const day = await resolveInstanceDay(fresh);
    return {
      ...instanceSummary(fresh),
      title: day.title,
      estimatedMinutes: day.estimatedMinutes ?? null,
      xpValue: dayXp(day),
      exercises: day.exercises,
    };
  });

  // ---- complete (kid-initiated) ----
  const completeSchema = z.strictObject({
    exerciseResults: submittedResultsSchema,
    parentNote: z.string().max(500).optional(),
  });

  app.post<{ Params: { id: string } }>("/api/workout-instances/:id/complete", CHILD_SAFE, async (req, reply) => {
    const parsed = completeSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: z.prettifyError(parsed.error) });

    const instance = await getInstance(req.params.id);
    if (!instance) return reply.code(404).send({ error: "workout not found" });
    if (instance.result || instance.status === "completed") {
      return reply.code(409).send({ error: "this workout is already completed" });
    }
    if (["excused", "skipped"].includes(instance.status)) {
      return reply.code(409).send({ error: `a ${instance.status} workout can't be completed` });
    }
    // pending (today/future/past-but-unswept) and missed can both be completed —
    // finishing late is always better than not finishing.

    const day = await resolveInstanceDay(instance);
    let stored;
    try {
      stored = validateResults(day, parsed.data.exerciseResults);
    } catch (err) {
      if (err instanceof WorkoutError) return reply.code(err.statusCode).send({ error: err.message });
      throw err;
    }

    const xpEarned = dayXp(day);
    const [result] = await prisma.$transaction([
      prisma.workoutResult.create({
        data: {
          workoutInstanceId: instance.id,
          athleteId: instance.assignment.athleteId,
          exerciseResults: JSON.stringify(stored),
          xpEarned,
          parentNote: parsed.data.parentNote ?? null,
        },
      }),
      prisma.workoutInstance.update({ where: { id: instance.id }, data: { status: "completed" } }),
      prisma.xpEvent.create({
        data: { athleteId: instance.assignment.athleteId, amount: xpEarned, reason: "workout_complete" },
      }),
    ]);

    // M4 gamification hook: PR detection, streak bonus, achievement sweep.
    const gamification = await applyCompletionGamification({
      athleteId: instance.assignment.athleteId,
      resultId: result.id,
      entries: stored,
      dataPath: dataPath(),
    });

    req.log.info(
      { instanceId: instance.id, xpEarned, prs: gamification.prs.length, streak: gamification.streak },
      "workout completed",
    );
    return reply.code(201).send({
      resultId: result.id,
      xpEarned,
      status: "completed",
      prs: gamification.prs,
      bonusXp: gamification.bonusXp,
      streak: gamification.streak,
      newAchievements: gamification.newAchievements,
    });
  });

  // ---- excuse (kid-initiated, missed only, reason required) ----
  const excuseSchema = z.strictObject({ reason: z.string().trim().min(1, "a reason is required").max(300) });

  app.post<{ Params: { id: string } }>("/api/workout-instances/:id/excuse", CHILD_SAFE, async (req, reply) => {
    const parsed = excuseSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: z.prettifyError(parsed.error) });

    const instance = await getInstance(req.params.id);
    if (!instance) return reply.code(404).send({ error: "workout not found" });

    await sweepMissed(instance.assignment.athleteId);
    const fresh = (await getInstance(req.params.id))!;
    if (fresh.status !== "missed") {
      return reply.code(409).send({ error: `only a missed workout can be excused (this one is ${fresh.status})` });
    }

    await prisma.workoutInstance.update({
      where: { id: fresh.id },
      data: { status: "excused", excuseReason: parsed.data.reason, excusedAt: new Date() },
    });
    req.log.info({ instanceId: fresh.id, reason: parsed.data.reason }, "workout excused");
    return { status: "excused", reason: parsed.data.reason };
  });

  // ---- reschedule / "move to tomorrow" (kid-initiated) ----
  app.post<{ Params: { id: string } }>("/api/workout-instances/:id/reschedule", CHILD_SAFE, async (req, reply) => {
    const instance = await getInstance(req.params.id);
    if (!instance) return reply.code(404).send({ error: "workout not found" });

    const today = todayLocalDate();
    await sweepMissed(instance.assignment.athleteId, today);
    const fresh = (await getInstance(req.params.id))!;

    const move = await checkMoveToTomorrow(fresh, today);
    if (!move.ok) return reply.code(409).send({ error: move.reason });

    const updated = await prisma.workoutInstance.update({
      where: { id: fresh.id },
      data: {
        scheduledDate: dateStringToUtc(move.targetDate),
        rescheduledFromDate: fresh.scheduledDate,
        rescheduledAt: new Date(),
        status: "pending", // a missed instance comes back to life on its new day
      },
    });
    req.log.info({ instanceId: fresh.id, from: utcToDateString(fresh.scheduledDate), to: move.targetDate }, "workout rescheduled");
    return {
      status: updated.status,
      scheduledDate: move.targetDate,
      rescheduledFromDate: utcToDateString(fresh.scheduledDate),
    };
  });

  // ---- edit a logged result (kid-initiated; prior value snapshots to ResultEditLog) ----
  const editSchema = z.strictObject({ exerciseResults: submittedResultsSchema });

  app.patch<{ Params: { id: string } }>("/api/workout-results/:id", CHILD_SAFE, async (req, reply) => {
    const parsed = editSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: z.prettifyError(parsed.error) });

    const result = await prisma.workoutResult.findUnique({
      where: { id: req.params.id },
      include: { workoutInstance: { include: { assignment: { include: { template: true } } } } },
    });
    if (!result) return reply.code(404).send({ error: "result not found" });

    const day = await resolveInstanceDay(result.workoutInstance);
    let stored;
    try {
      stored = validateResults(day, parsed.data.exerciseResults);
    } catch (err) {
      if (err instanceof WorkoutError) return reply.code(err.statusCode).send({ error: err.message });
      throw err;
    }

    const editedAt = new Date();
    await prisma.$transaction([
      // snapshot FIRST, every time — nothing is silently erased
      prisma.resultEditLog.create({
        data: { workoutResultId: result.id, previousValue: result.exerciseResults, editedAt },
      }),
      prisma.workoutResult.update({
        where: { id: result.id },
        data: { exerciseResults: JSON.stringify(stored), editedAt },
        // xpEarned deliberately unchanged — base XP is completion-based (resolved decision)
      }),
    ]);

    req.log.info({ resultId: result.id }, "workout result edited");
    return { id: result.id, editedAt, exerciseResults: stored, xpEarned: result.xpEarned };
  });

  // ---- history: all instances across assignments, newest first ----
  app.get<{ Params: { id: string } }>("/api/athletes/:id/history", async (req, reply) => {
    const athlete = await prisma.athlete.findUnique({ where: { id: req.params.id } });
    if (!athlete) return reply.code(404).send({ error: "athlete not found" });

    const today = todayLocalDate();
    await sweepMissed(athlete.id, today);

    const instances = await prisma.workoutInstance.findMany({
      where: { assignment: { athleteId: athlete.id } },
      include: instanceInclude,
      orderBy: [{ scheduledDate: "desc" }, { id: "asc" }],
    });

    const entries = [];
    for (const w of instances) {
      const move =
        w.status === "pending" || w.status === "missed" ? await checkMoveToTomorrow(w, today) : { ok: false };
      entries.push({
        ...instanceSummary(w),
        editCount: undefined as number | undefined,
        canMoveToTomorrow: move.ok,
        canExcuse: w.status === "missed",
      });
    }

    // attach edit counts in one query instead of N
    const resultIds = instances.filter((w) => w.result).map((w) => w.result!.id);
    const editCounts =
      resultIds.length > 0
        ? await prisma.resultEditLog.groupBy({
            by: ["workoutResultId"],
            where: { workoutResultId: { in: resultIds } },
            _count: { id: true },
          })
        : [];
    const editsByResult = new Map(editCounts.map((e) => [e.workoutResultId, e._count.id]));
    for (const entry of entries) {
      entry.editCount = entry.result ? (editsByResult.get(entry.result.id) ?? 0) : 0;
    }

    return { date: today, entries };
  });
}
