/**
 * M3 integration suite: assignment creation, /today (multi-assignment), the
 * WorkoutInstance status machine (complete/excuse/reschedule/edit), result-shape
 * validation, and history — including every edge case called out in the plan:
 * mid-week starts, cross-assignment /today overlap, reschedule isolation between
 * assignments, retroactive reschedule, and double-edit log chronology.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { prisma } from "../db/client.js";
import type { ProgramDefinition } from "../schemas/content.js";
import { importProgram } from "../services/programImporter.js";
import { addDays, dateStringToUtc, todayLocalDate, utcToDateString } from "../utils/dates.js";

let app: FastifyInstance;
let cookie: string;
let dataDir: string;
let athleteId: string;

const TODAY = todayLocalDate();
const YESTERDAY = addDays(TODAY, -1);
const TOMORROW = addDays(TODAY, 1);

// "alpha": mon/wed/fri × 2 weeks, one exercise of each scoring type per day.
// "beta": tue/thu × 1 week — schedules workouts on alpha's rest days.
const exercises = [
  { slug: "m-ex", scoringType: "measurement", scoringConfig: { unit: "seconds", direction: "lower_is_better" }, xpValue: 15 },
  { slug: "r-ex", scoringType: "reps", scoringConfig: { unit: "reps", targetValue: 8 }, xpValue: 10 },
  { slug: "c-ex", scoringType: "count", scoringConfig: { targetAttempts: 10 }, xpValue: 10 },
  { slug: "b-ex", scoringType: "boolean", scoringConfig: {}, xpValue: 5 },
  { slug: "s-ex", scoringType: "scale", scoringConfig: { min: 1, max: 5 }, xpValue: 5 },
];

function day(dayKey: string) {
  return {
    dayKey: dayKey as "mon",
    title: `Training (${dayKey})`,
    estimatedMinutes: 20,
    blocks: [
      {
        label: "Main",
        exercises: [
          { exerciseSlug: "m-ex" },
          { exerciseSlug: "r-ex", xpOverride: 20 }, // library 10, overridden to 20
          { exerciseSlug: "c-ex", scoringOverride: { targetAttempts: 12 } },
          { exerciseSlug: "b-ex" },
          { exerciseSlug: "s-ex" },
        ],
      },
    ],
  };
}
const DAY_XP = 15 + 20 + 10 + 5 + 5; // = 55, r-ex override applied

const alphaProgram: ProgramDefinition = {
  slug: "alpha",
  sport: "testball",
  name: "Alpha Program",
  description: "d",
  durationWeeks: 2,
  daysPerWeek: 3,
  goals: [],
  checkIns: [],
  schedule: [
    { week: 1, days: [day("mon"), day("wed"), day("fri")] },
    { week: 2, days: [day("mon"), day("wed"), day("fri")] },
  ],
} as ProgramDefinition;

const betaProgram: ProgramDefinition = {
  ...alphaProgram,
  slug: "beta",
  name: "Beta Program",
  durationWeeks: 1,
  daysPerWeek: 2,
  schedule: [{ week: 1, days: [day("tue"), day("thu")] }],
} as ProgramDefinition;

const validResults = [
  { exerciseSlug: "m-ex", value: { value: 4.8 } },
  { exerciseSlug: "r-ex", value: { reps: 8 } },
  { exerciseSlug: "c-ex", value: { successCount: 7, attempts: 12 } },
  { exerciseSlug: "b-ex", value: { passed: true } },
  { exerciseSlug: "s-ex", value: { rating: 3 }, notes: "felt good" },
];

async function assign(slug: string, startDate: string): Promise<{ id: string; instances: { id: string; scheduledDate: string; status: string }[] }> {
  const res = await app.inject({
    method: "POST",
    url: "/api/assignments",
    headers: { cookie },
    payload: { athleteId, programSlug: slug, startDate },
  });
  expect(res.statusCode).toBe(201);
  const id = res.json().id;
  const rows = await prisma.workoutInstance.findMany({
    where: { assignmentId: id },
    orderBy: { scheduledDate: "asc" },
  });
  return {
    id,
    instances: rows.map((r) => ({ id: r.id, scheduledDate: utcToDateString(r.scheduledDate), status: r.status })),
  };
}

/** Fixture helper: pin an instance to an exact calendar date (generator itself is unit-tested). */
async function setDate(instanceId: string, date: string): Promise<void> {
  await prisma.workoutInstance.update({ where: { id: instanceId }, data: { scheduledDate: dateStringToUtc(date) } });
}

function nextMonday(): string {
  let d = addDays(TODAY, 1);
  while (dateStringToUtc(d).getUTCDay() !== 1) d = addDays(d, 1);
  return d;
}
const NEXT_MONDAY = nextMonday();

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rise-m3-"));
  delete process.env.ADMIN_PASSWORD;
  app = await buildApp({ logger: false });
  const login = await app.inject({ method: "POST", url: "/api/admin/login", payload: { password: "password" } });
  const setCookie = login.headers["set-cookie"];
  cookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie!).split(";")[0];

  for (const e of exercises) {
    await prisma.exercise.create({
      data: {
        slug: e.slug,
        sportId: "testball",
        name: e.slug,
        description: "d",
        instructions: "i",
        scoringType: e.scoringType,
        scoringConfig: JSON.stringify(e.scoringConfig),
        xpValue: e.xpValue,
      },
    });
  }
  await importProgram(alphaProgram, { dataPath: dataDir });
  await importProgram(betaProgram, { dataPath: dataDir });
});

beforeEach(async () => {
  await prisma.resultEditLog.deleteMany();
  await prisma.workoutResult.deleteMany();
  await prisma.xpEvent.deleteMany();
  await prisma.workoutInstance.deleteMany();
  await prisma.programAssignment.deleteMany();
  await prisma.athlete.deleteMany();
  const athlete = await prisma.athlete.create({ data: { name: "Test Kid" } });
  athleteId = athlete.id;
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

// ---------------------------------------------------------------- assignments

describe("POST /api/assignments", () => {
  it("creates the assignment and materializes 6 instances for a Monday start", async () => {
    const { instances } = await assign("alpha", NEXT_MONDAY);
    expect(instances).toHaveLength(6);
    expect(instances[0].scheduledDate).toBe(NEXT_MONDAY);
    expect(instances.every((i) => i.status === "pending")).toBe(true);
    const rows = await prisma.workoutInstance.findMany({ where: {}, orderBy: { scheduledDate: "asc" } });
    expect(rows.map((r) => r.weekNumber)).toEqual([1, 1, 1, 2, 2, 2]);
    expect(rows.map((r) => r.dayKey)).toEqual(["mon", "wed", "fri", "mon", "wed", "fri"]);
  });

  it("materializes a partial first week for a mid-week start", async () => {
    const wednesday = addDays(NEXT_MONDAY, 2);
    const { instances } = await assign("alpha", wednesday);
    expect(instances).toHaveLength(5); // week 1 wed+fri, week 2 mon/wed/fri
    expect(instances[0].scheduledDate).toBe(wednesday);
  });

  it("requires admin, validates the athlete/program, and rejects duplicates", async () => {
    const noAuth = await app.inject({
      method: "POST",
      url: "/api/assignments",
      payload: { athleteId, programSlug: "alpha", startDate: NEXT_MONDAY },
    });
    expect(noAuth.statusCode).toBe(401);

    const badProgram = await app.inject({
      method: "POST",
      url: "/api/assignments",
      headers: { cookie },
      payload: { athleteId, programSlug: "nope", startDate: NEXT_MONDAY },
    });
    expect(badProgram.statusCode).toBe(404);

    await assign("alpha", NEXT_MONDAY);
    const dup = await app.inject({
      method: "POST",
      url: "/api/assignments",
      headers: { cookie },
      payload: { athleteId, programSlug: "alpha", startDate: addDays(NEXT_MONDAY, 7) },
    });
    expect(dup.statusCode).toBe(409); // one active assignment per program slug

    const beta = await app.inject({
      method: "POST",
      url: "/api/assignments",
      headers: { cookie },
      payload: { athleteId, programSlug: "beta", startDate: NEXT_MONDAY },
    });
    expect(beta.statusCode).toBe(201); // different program overlaps freely
  });
});

describe("GET /api/athletes/:id/assignments", () => {
  it("returns per-status counts and sweeps missed lazily", async () => {
    const { instances } = await assign("alpha", NEXT_MONDAY);
    await setDate(instances[0].id, YESTERDAY); // pending + past -> should sweep to missed

    const res = await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/assignments` });
    expect(res.statusCode).toBe(200);
    const [a] = res.json();
    expect(a.program.slug).toBe("alpha");
    expect(a.counts.total).toBe(6);
    expect(a.counts.missed).toBe(1);
    expect(a.counts.pending).toBe(5);
  });
});

// ---------------------------------------------------------------------- today

describe("GET /api/athletes/:id/today", () => {
  it("is a rest day when nothing is scheduled today", async () => {
    await assign("alpha", NEXT_MONDAY); // everything in the future
    const res = await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/today` });
    expect(res.json()).toMatchObject({ date: TODAY, restDay: true, workouts: [] });
  });

  it("returns one card per due workout across multiple active assignments", async () => {
    const alpha = await assign("alpha", NEXT_MONDAY);
    const beta = await assign("beta", NEXT_MONDAY);
    await setDate(alpha.instances[0].id, TODAY);
    await setDate(beta.instances[0].id, TODAY);

    const res = await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/today` });
    const body = res.json();
    expect(body.restDay).toBe(false);
    expect(body.workouts).toHaveLength(2);
    const programs = body.workouts.map((w: { program: { slug: string } }) => w.program.slug).sort();
    expect(programs).toEqual(["alpha", "beta"]);
    expect(body.workouts[0]).toMatchObject({ status: "pending", xpValue: DAY_XP, exerciseCount: 5 });
  });

  it("keeps completed instances visible today (all-done ≠ rest day)", async () => {
    const alpha = await assign("alpha", NEXT_MONDAY);
    await setDate(alpha.instances[0].id, TODAY);
    const complete = await app.inject({
      method: "POST",
      url: `/api/workout-instances/${alpha.instances[0].id}/complete`,
      payload: { exerciseResults: validResults },
    });
    expect(complete.statusCode).toBe(201);

    const res = await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/today` });
    const body = res.json();
    expect(body.restDay).toBe(false);
    expect(body.workouts).toHaveLength(1);
    expect(body.workouts[0].status).toBe("completed");
  });

  it("computes canMoveToTomorrow per assignment — another program's workout tomorrow doesn't block it", async () => {
    const alpha = await assign("alpha", NEXT_MONDAY);
    const beta = await assign("beta", NEXT_MONDAY);
    await setDate(alpha.instances[0].id, TODAY); // alpha: tomorrow is free (its next is far off)
    await setDate(beta.instances[0].id, TOMORROW); // beta HAS a workout tomorrow

    const res = await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/today` });
    const alphaCard = res.json().workouts.find((w: { program: { slug: string } }) => w.program.slug === "alpha");
    expect(alphaCard.canMoveToTomorrow).toBe(true); // beta's schedule is irrelevant
  });
});

// ------------------------------------------------------------------- complete

describe("POST /api/workout-instances/:id/complete", () => {
  let instanceId: string;

  beforeEach(async () => {
    const alpha = await assign("alpha", NEXT_MONDAY);
    await setDate(alpha.instances[0].id, TODAY);
    instanceId = alpha.instances[0].id;
  });

  it("accepts one valid result per scheduled exercise and awards day XP + XpEvent", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/api/workout-instances/${instanceId}/complete`,
      payload: { exerciseResults: validResults },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().xpEarned).toBe(DAY_XP);

    const instance = await prisma.workoutInstance.findUniqueOrThrow({ where: { id: instanceId }, include: { result: true } });
    expect(instance.status).toBe("completed");
    const storedResults = JSON.parse(instance.result!.exerciseResults);
    expect(storedResults).toHaveLength(5);
    // scoringType comes from the server's library, stored per entry
    expect(storedResults.find((r: { exerciseSlug: string }) => r.exerciseSlug === "m-ex").scoringType).toBe("measurement");
    expect(storedResults.find((r: { exerciseSlug: string }) => r.exerciseSlug === "s-ex").notes).toBe("felt good");

    const xp = await prisma.xpEvent.findMany({ where: { athleteId } });
    expect(xp).toHaveLength(1);
    expect(xp[0]).toMatchObject({ amount: DAY_XP, reason: "workout_complete" });
  });

  const malformedCases: [string, unknown][] = [
    ["m-ex", { value: "fast" }], // measurement: value must be a number
    ["r-ex", { reps: 2.5 }], // reps: integer
    ["c-ex", { successCount: 13, attempts: 12 }], // count: success > attempts
    ["c-ex", { successCount: 5 }], // count: attempts required
    ["b-ex", { passed: "yes" }], // boolean: real boolean
    ["s-ex", { rating: 6 }], // scale: above max (config 1..5)
    ["s-ex", { rating: 0 }], // scale: below min
    ["m-ex", { reps: 5 }], // wrong shape entirely for the type
  ];

  for (const [slug, badValue] of malformedCases) {
    it(`rejects a malformed ${slug} value: ${JSON.stringify(badValue)}`, async () => {
      const payload = {
        exerciseResults: validResults.map((r) => (r.exerciseSlug === slug ? { exerciseSlug: slug, value: badValue } : r)),
      };
      const res = await app.inject({ method: "POST", url: `/api/workout-instances/${instanceId}/complete`, payload });
      expect(res.statusCode).toBe(400);
      expect(await prisma.workoutResult.count()).toBe(0); // nothing persisted
    });
  }

  it("rejects missing, extra, and duplicate exercise entries", async () => {
    const missing = await app.inject({
      method: "POST",
      url: `/api/workout-instances/${instanceId}/complete`,
      payload: { exerciseResults: validResults.slice(0, 4) },
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().error).toContain("s-ex");

    const extra = await app.inject({
      method: "POST",
      url: `/api/workout-instances/${instanceId}/complete`,
      payload: { exerciseResults: [...validResults, { exerciseSlug: "not-in-day", value: { reps: 1 } }] },
    });
    expect(extra.statusCode).toBe(400);

    const dup = await app.inject({
      method: "POST",
      url: `/api/workout-instances/${instanceId}/complete`,
      payload: { exerciseResults: [...validResults.slice(0, 4), validResults[0]] },
    });
    expect(dup.statusCode).toBe(400);
  });

  it("409s on double completion", async () => {
    await app.inject({ method: "POST", url: `/api/workout-instances/${instanceId}/complete`, payload: { exerciseResults: validResults } });
    const again = await app.inject({
      method: "POST",
      url: `/api/workout-instances/${instanceId}/complete`,
      payload: { exerciseResults: validResults },
    });
    expect(again.statusCode).toBe(409);
  });

  it("allows completing a missed (late) workout", async () => {
    await setDate(instanceId, YESTERDAY);
    await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/today` }); // sweep -> missed
    const res = await app.inject({
      method: "POST",
      url: `/api/workout-instances/${instanceId}/complete`,
      payload: { exerciseResults: validResults },
    });
    expect(res.statusCode).toBe(201);
  });
});

// --------------------------------------------------------------------- excuse

describe("POST /api/workout-instances/:id/excuse", () => {
  it("excuses a missed workout with a required reason", async () => {
    const alpha = await assign("alpha", NEXT_MONDAY);
    await setDate(alpha.instances[0].id, YESTERDAY);

    const noReason = await app.inject({
      method: "POST",
      url: `/api/workout-instances/${alpha.instances[0].id}/excuse`,
      payload: { reason: "  " },
    });
    expect(noReason.statusCode).toBe(400);

    const res = await app.inject({
      method: "POST",
      url: `/api/workout-instances/${alpha.instances[0].id}/excuse`,
      payload: { reason: "family trip" },
    });
    expect(res.statusCode).toBe(200);

    const row = await prisma.workoutInstance.findUniqueOrThrow({ where: { id: alpha.instances[0].id } });
    expect(row.status).toBe("excused");
    expect(row.excuseReason).toBe("family trip");
    expect(row.excusedAt).not.toBeNull();
  });

  it("rejects excusing pending-today, future, and completed workouts", async () => {
    const alpha = await assign("alpha", NEXT_MONDAY);
    await setDate(alpha.instances[0].id, TODAY);

    const pendingToday = await app.inject({
      method: "POST",
      url: `/api/workout-instances/${alpha.instances[0].id}/excuse`,
      payload: { reason: "nah" },
    });
    expect(pendingToday.statusCode).toBe(409);

    const future = await app.inject({
      method: "POST",
      url: `/api/workout-instances/${alpha.instances[1].id}/excuse`,
      payload: { reason: "nah" },
    });
    expect(future.statusCode).toBe(409);

    await app.inject({
      method: "POST",
      url: `/api/workout-instances/${alpha.instances[0].id}/complete`,
      payload: { exerciseResults: validResults },
    });
    const completed = await app.inject({
      method: "POST",
      url: `/api/workout-instances/${alpha.instances[0].id}/excuse`,
      payload: { reason: "nah" },
    });
    expect(completed.statusCode).toBe(409);
  });
});

// ----------------------------------------------------------------- reschedule

describe("POST /api/workout-instances/:id/reschedule", () => {
  it("moves a pending workout to tomorrow when tomorrow is a rest day in ITS program", async () => {
    const alpha = await assign("alpha", NEXT_MONDAY);
    await setDate(alpha.instances[0].id, TODAY);

    const res = await app.inject({ method: "POST", url: `/api/workout-instances/${alpha.instances[0].id}/reschedule` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: "pending", scheduledDate: TOMORROW, rescheduledFromDate: TODAY });

    const row = await prisma.workoutInstance.findUniqueOrThrow({ where: { id: alpha.instances[0].id } });
    expect(utcToDateString(row.scheduledDate)).toBe(TOMORROW);
    expect(utcToDateString(row.rescheduledFromDate!)).toBe(TODAY);
    expect(row.rescheduledAt).not.toBeNull();
  });

  it("succeeds even when ANOTHER active assignment has a workout on the target day (isolation)", async () => {
    const alpha = await assign("alpha", NEXT_MONDAY);
    const beta = await assign("beta", NEXT_MONDAY);
    await setDate(alpha.instances[0].id, TODAY);
    await setDate(beta.instances[0].id, TOMORROW); // beta trains tomorrow — must NOT block alpha

    const res = await app.inject({ method: "POST", url: `/api/workout-instances/${alpha.instances[0].id}/reschedule` });
    expect(res.statusCode).toBe(200);
    expect(res.json().scheduledDate).toBe(TOMORROW);

    // and beta's tomorrow instance is untouched
    const betaRow = await prisma.workoutInstance.findUniqueOrThrow({ where: { id: beta.instances[0].id } });
    expect(utcToDateString(betaRow.scheduledDate)).toBe(TOMORROW);
    expect(betaRow.rescheduledFromDate).toBeNull();
  });

  it("rejects when the target day already has a workout in the SAME assignment", async () => {
    const alpha = await assign("alpha", NEXT_MONDAY);
    await setDate(alpha.instances[0].id, TODAY);
    await setDate(alpha.instances[1].id, TOMORROW); // same program trains tomorrow

    const res = await app.inject({ method: "POST", url: `/api/workout-instances/${alpha.instances[0].id}/reschedule` });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain("isn't a rest day");
  });

  it("works retroactively on an already-missed instance (missed yesterday -> today)", async () => {
    const alpha = await assign("alpha", NEXT_MONDAY);
    await setDate(alpha.instances[0].id, YESTERDAY);
    await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/today` }); // sweep -> missed
    expect((await prisma.workoutInstance.findUniqueOrThrow({ where: { id: alpha.instances[0].id } })).status).toBe("missed");

    const res = await app.inject({ method: "POST", url: `/api/workout-instances/${alpha.instances[0].id}/reschedule` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: "pending", scheduledDate: TODAY, rescheduledFromDate: YESTERDAY });

    // it now shows up as due today
    const today = await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/today` });
    expect(today.json().workouts.map((w: { id: string }) => w.id)).toContain(alpha.instances[0].id);
  });

  it("rejects a retroactive reschedule whose target day has also already passed", async () => {
    const alpha = await assign("alpha", NEXT_MONDAY);
    await setDate(alpha.instances[0].id, addDays(TODAY, -3));

    const res = await app.inject({ method: "POST", url: `/api/workout-instances/${alpha.instances[0].id}/reschedule` });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain("already passed");
  });

  it("is one-time — a second reschedule of the same instance is rejected (no chaining)", async () => {
    const alpha = await assign("alpha", NEXT_MONDAY);
    await setDate(alpha.instances[0].id, YESTERDAY);
    const first = await app.inject({ method: "POST", url: `/api/workout-instances/${alpha.instances[0].id}/reschedule` });
    expect(first.statusCode).toBe(200); // yesterday -> today

    const second = await app.inject({ method: "POST", url: `/api/workout-instances/${alpha.instances[0].id}/reschedule` });
    expect(second.statusCode).toBe(409);
    expect(second.json().error).toContain("already moved once");
  });

  it("rejects rescheduling completed/excused workouts", async () => {
    const alpha = await assign("alpha", NEXT_MONDAY);
    await setDate(alpha.instances[0].id, TODAY);
    await app.inject({
      method: "POST",
      url: `/api/workout-instances/${alpha.instances[0].id}/complete`,
      payload: { exerciseResults: validResults },
    });
    const res = await app.inject({ method: "POST", url: `/api/workout-instances/${alpha.instances[0].id}/reschedule` });
    expect(res.statusCode).toBe(409);
  });
});

// ---------------------------------------------------------------- edit result

describe("PATCH /api/workout-results/:id", () => {
  let resultId: string;
  let instanceId: string;

  beforeEach(async () => {
    const alpha = await assign("alpha", NEXT_MONDAY);
    instanceId = alpha.instances[0].id;
    await setDate(instanceId, TODAY);
    const res = await app.inject({
      method: "POST",
      url: `/api/workout-instances/${instanceId}/complete`,
      payload: { exerciseResults: validResults },
    });
    resultId = res.json().resultId;
  });

  function edited(reps: number) {
    return validResults.map((r) => (r.exerciseSlug === "r-ex" ? { exerciseSlug: "r-ex", value: { reps } } : r));
  }

  it("edits values, sets editedAt, snapshots the prior value, and never touches xpEarned", async () => {
    const res = await app.inject({
      method: "PATCH",
      url: `/api/workout-results/${resultId}`,
      payload: { exerciseResults: edited(12) },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().xpEarned).toBe(DAY_XP); // unchanged

    const row = await prisma.workoutResult.findUniqueOrThrow({ where: { id: resultId }, include: { editLog: true } });
    expect(row.editedAt).not.toBeNull();
    expect(row.xpEarned).toBe(DAY_XP);
    const values = JSON.parse(row.exerciseResults);
    expect(values.find((v: { exerciseSlug: string }) => v.exerciseSlug === "r-ex").value).toEqual({ reps: 12 });

    expect(row.editLog).toHaveLength(1);
    const snapshot = JSON.parse(row.editLog[0].previousValue);
    expect(snapshot.find((v: { exerciseSlug: string }) => v.exerciseSlug === "r-ex").value).toEqual({ reps: 8 }); // the ORIGINAL
  });

  it("editing twice produces two log entries with correct chronological previous values", async () => {
    await app.inject({ method: "PATCH", url: `/api/workout-results/${resultId}`, payload: { exerciseResults: edited(12) } });
    await app.inject({ method: "PATCH", url: `/api/workout-results/${resultId}`, payload: { exerciseResults: edited(15) } });

    const logs = await prisma.resultEditLog.findMany({
      where: { workoutResultId: resultId },
      orderBy: { editedAt: "asc" },
    });
    expect(logs).toHaveLength(2);
    const firstPrev = JSON.parse(logs[0].previousValue).find((v: { exerciseSlug: string }) => v.exerciseSlug === "r-ex");
    const secondPrev = JSON.parse(logs[1].previousValue).find((v: { exerciseSlug: string }) => v.exerciseSlug === "r-ex");
    expect(firstPrev.value).toEqual({ reps: 8 }); // before first edit: the original
    expect(secondPrev.value).toEqual({ reps: 12 }); // before second edit: the first edit

    const current = JSON.parse(
      (await prisma.workoutResult.findUniqueOrThrow({ where: { id: resultId } })).exerciseResults,
    ).find((v: { exerciseSlug: string }) => v.exerciseSlug === "r-ex");
    expect(current.value).toEqual({ reps: 15 });
  });

  it("rejects malformed edits and writes no log entry", async () => {
    const res = await app.inject({
      method: "PATCH",
      url: `/api/workout-results/${resultId}`,
      payload: { exerciseResults: edited(2.5 as unknown as number) },
    });
    expect(res.statusCode).toBe(400);
    expect(await prisma.resultEditLog.count()).toBe(0);
  });
});

// -------------------------------------------------------------------- history

describe("GET /api/athletes/:id/history", () => {
  it("labels every status distinctly — including skipped, which nothing sets until M4", async () => {
    const alpha = await assign("alpha", NEXT_MONDAY);
    const [a, b, c, d, e] = alpha.instances;

    await setDate(a.id, addDays(TODAY, -5)); // will sweep to missed
    await setDate(b.id, addDays(TODAY, -4));
    await setDate(c.id, addDays(TODAY, -3));
    await setDate(d.id, TODAY);
    // e stays in the future

    // complete d, excuse b (after sweep), hand-set c to skipped as M4 will
    await app.inject({ method: "POST", url: `/api/workout-instances/${d.id}/complete`, payload: { exerciseResults: validResults } });
    await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/today` }); // sweep
    await app.inject({ method: "POST", url: `/api/workout-instances/${b.id}/excuse`, payload: { reason: "sick" } });
    await prisma.workoutInstance.update({
      where: { id: c.id },
      data: { status: "skipped", skipCheckInKey: "arm_soreness", skippedAt: new Date() },
    });

    const res = await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/history` });
    const entries = res.json().entries;
    const byId = new Map(entries.map((x: { id: string }) => [x.id, x])) as Map<string, Record<string, unknown>>;

    expect(byId.get(a.id)!.status).toBe("missed");
    expect(byId.get(a.id)!.canExcuse).toBe(true);
    expect(byId.get(b.id)!.status).toBe("excused");
    expect((byId.get(b.id)! as { excuseReason: string }).excuseReason).toBe("sick");
    expect(byId.get(c.id)!.status).toBe("skipped");
    expect((byId.get(c.id)! as { skipCheckInKey: string }).skipCheckInKey).toBe("arm_soreness");
    expect(byId.get(d.id)!.status).toBe("completed");
    expect((byId.get(d.id)! as { result: { xpEarned: number } }).result.xpEarned).toBe(DAY_XP);
    expect(byId.get(e.id)!.status).toBe("pending");

    // newest first
    const dates = entries.map((x: { scheduledDate: string }) => x.scheduledDate);
    expect([...dates].sort().reverse()).toEqual(dates);
  });

  it("reports editCount per completed workout", async () => {
    const alpha = await assign("alpha", NEXT_MONDAY);
    await setDate(alpha.instances[0].id, TODAY);
    const complete = await app.inject({
      method: "POST",
      url: `/api/workout-instances/${alpha.instances[0].id}/complete`,
      payload: { exerciseResults: validResults },
    });
    const resultId = complete.json().resultId;
    await app.inject({
      method: "PATCH",
      url: `/api/workout-results/${resultId}`,
      payload: { exerciseResults: validResults.map((r) => (r.exerciseSlug === "r-ex" ? { exerciseSlug: "r-ex", value: { reps: 9 } } : r)) },
    });

    const res = await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/history` });
    const entry = res.json().entries.find((x: { id: string }) => x.id === alpha.instances[0].id);
    expect(entry.editCount).toBe(1);
    expect(entry.result.editedAt).not.toBeNull();
  });
});

// ------------------------------------------------------------ instance detail

describe("GET /api/workout-instances/:id", () => {
  it("returns the resolved day with effective configs and overrides for the runner", async () => {
    const alpha = await assign("alpha", NEXT_MONDAY);
    const res = await app.inject({ method: "GET", url: `/api/workout-instances/${alpha.instances[0].id}` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.title).toContain("Training");
    expect(body.xpValue).toBe(DAY_XP);
    expect(body.exercises).toHaveLength(5);

    const cEx = body.exercises.find((e: { exerciseSlug: string }) => e.exerciseSlug === "c-ex");
    expect(cEx.scoringConfig.targetAttempts).toBe(12); // schedule override over library's 10
    const rEx = body.exercises.find((e: { exerciseSlug: string }) => e.exerciseSlug === "r-ex");
    expect(rEx.xpValue).toBe(20); // xpOverride applied
  });
});
