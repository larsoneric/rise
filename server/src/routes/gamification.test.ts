/**
 * M4 integration: the full gamification loop through the real API — completion
 * awards PRs/bonuses, achievements evaluate against the REAL 14-achievement
 * content file, and the stats/achievements/goals/check-in endpoints serve it all.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { prisma } from "../db/client.js";
import type { ProgramDefinition } from "../schemas/content.js";
import { importProgram } from "../services/programImporter.js";
import { clearProgramCache } from "../services/workoutService.js";
import { addDays, dateStringToUtc, todayLocalDate } from "../utils/dates.js";

let app: FastifyInstance;
let dataDir: string;
let athleteId: string;

const TODAY = todayLocalDate();
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

// one day containing all five scoring types
const exercises = [
  { slug: "g-sprint", scoringType: "measurement", scoringConfig: { unit: "seconds", direction: "lower_is_better" }, xpValue: 15 },
  { slug: "g-strikes", scoringType: "count", scoringConfig: { targetAttempts: 20 }, xpValue: 10 },
  { slug: "g-reps", scoringType: "reps", scoringConfig: { unit: "reps" }, xpValue: 10 },
  { slug: "g-check", scoringType: "boolean", scoringConfig: {}, xpValue: 5 },
  { slug: "g-rate", scoringType: "scale", scoringConfig: { min: 1, max: 5 }, xpValue: 5 },
];
const DAY_XP = 45;

const program: ProgramDefinition = {
  slug: "gam-test",
  sport: "testball",
  name: "Gamification Test Program",
  description: "d",
  durationWeeks: 6,
  daysPerWeek: 7,
  goals: [
    { key: "speed", label: "Faster sprints", metricKey: "lap_time", targetValue: 8.5 },
    { key: "trend", label: "Sprint trend", metricKey: "lap_time" },
    { key: "grit", label: "More grit" },
  ],
  schedule: Array.from({ length: 6 }, (_, i) => ({
    week: i + 1,
    days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((dayKey) => ({
      dayKey: dayKey as "mon",
      title: "All Five",
      blocks: [{ label: "Main", exercises: exercises.map((e) => ({ exerciseSlug: e.slug })) }],
    })),
  })),
  checkIns: [
    {
      key: "focus_gate",
      label: "Focused today?",
      scoringType: "boolean",
      scoringConfig: {},
      frequency: "every_workout",
      gate: { failWhen: { equals: false }, onFail: "skip_workout" },
    },
  ],
} as ProgramDefinition;

const baselineResults = [
  { exerciseSlug: "g-sprint", value: { value: 9.0 } },
  { exerciseSlug: "g-strikes", value: { successCount: 10, attempts: 20 } },
  { exerciseSlug: "g-reps", value: { reps: 8 } },
  { exerciseSlug: "g-check", value: { passed: true } },
  { exerciseSlug: "g-rate", value: { rating: 3 } },
];
const betterResults = [
  { exerciseSlug: "g-sprint", value: { value: 8.4 } }, // lower -> PR
  { exerciseSlug: "g-strikes", value: { successCount: 15, attempts: 20 } }, // better ratio -> PR
  { exerciseSlug: "g-reps", value: { reps: 20 } }, // never a PR
  { exerciseSlug: "g-check", value: { passed: true } },
  { exerciseSlug: "g-rate", value: { rating: 5 } },
];

async function assign(): Promise<string> {
  const template = await prisma.programTemplate.findFirstOrThrow({ where: { slug: "gam-test" } });
  return (
    await prisma.programAssignment.create({
      data: { athleteId, templateId: template.id, startDate: dateStringToUtc(TODAY) },
    })
  ).id;
}

async function addInstance(assignmentId: string, date: string, status = "pending"): Promise<string> {
  return (
    await prisma.workoutInstance.create({
      data: { assignmentId, scheduledDate: dateStringToUtc(date), weekNumber: 1, dayKey: "mon", status },
    })
  ).id;
}

async function complete(instanceId: string, results: unknown) {
  return app.inject({
    method: "POST",
    url: `/api/workout-instances/${instanceId}/complete`,
    payload: { exerciseResults: results },
  });
}

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rise-gam-"));
  process.env.DATA_PATH = dataDir;
  fs.mkdirSync(path.join(dataDir, "sports"), { recursive: true });
  fs.writeFileSync(
    path.join(dataDir, "sports", "testball.json"),
    JSON.stringify({ id: "testball", name: "Testball", sportThemeId: "t", defaultColorThemeId: "blue", checkIns: [] }),
  );
  // the real launch curve, seeded the way contentPackLoader would
  fs.copyFileSync(path.join(repoRoot, "content-packs", "xp-curve.json"), path.join(dataDir, "xp-curve.json"));

  // seed the REAL 14 achievements from the content file
  const achievements = JSON.parse(fs.readFileSync(path.join(repoRoot, "content-packs", "achievements.json"), "utf8"));
  for (const a of achievements.achievements) {
    await prisma.achievement.upsert({
      where: { id: a.id },
      create: { id: a.id, name: a.name, description: a.description, iconKey: a.iconKey, criteria: JSON.stringify(a.criteria) },
      update: {},
    });
  }

  await prisma.exercise.createMany({
    data: exercises.map((e) => ({
      slug: e.slug,
      sportId: "testball",
      name: e.slug,
      description: "d",
      instructions: "i",
      scoringType: e.scoringType,
      scoringConfig: JSON.stringify(e.scoringConfig),
      xpValue: e.xpValue,
    })),
  });
  await prisma.metric.create({
    data: { sportId: "testball", key: "lap_time", label: "Lap Time", unit: "seconds", direction: "lower_is_better" },
  });
  clearProgramCache();
  await importProgram(program, { dataPath: dataDir });

  delete process.env.ADMIN_PASSWORD;
  app = await buildApp({ logger: false });
});

beforeEach(async () => {
  await prisma.athleteAchievement.deleteMany();
  await prisma.checkInResponse.deleteMany();
  await prisma.metricEntry.deleteMany();
  await prisma.resultEditLog.deleteMany();
  await prisma.workoutResult.deleteMany();
  await prisma.xpEvent.deleteMany();
  await prisma.workoutInstance.deleteMany();
  await prisma.programAssignment.deleteMany();
  await prisma.athlete.deleteMany();
  athleteId = (await prisma.athlete.create({ data: { name: "Gam Kid" } })).id;
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("completion gamification", () => {
  it("first completion: no PRs (baseline), Rookie + Well-Rounded earned, XP evented", async () => {
    const a = await assign();
    await addInstance(a, addDays(TODAY, 7)); // future instance: program NOT fully complete
    const w1 = await addInstance(a, TODAY);
    const res = await complete(w1, baselineResults);
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.prs).toEqual([]); // baselines are not PRs
    const earnedIds = body.newAchievements.map((x: { id: string }) => x.id).sort();
    expect(earnedIds).toEqual(["first-workout", "well-rounded"]); // all 5 types in one workout

    const xp = await prisma.xpEvent.findMany({ where: { athleteId } });
    expect(xp).toHaveLength(1);
    expect(xp[0]).toMatchObject({ amount: DAY_XP, reason: "workout_complete" });
  });

  it("second, better completion: sprint (lower) + strikes (ratio) PRs, +15 XP each, first-pr earned", async () => {
    const a = await assign();
    const w1 = await addInstance(a, addDays(TODAY, -1));
    const w2 = await addInstance(a, TODAY);
    await complete(w1, baselineResults);

    const res = await complete(w2, betterResults);
    const body = res.json();
    const prSlugs = body.prs.map((p: { exerciseSlug: string }) => p.exerciseSlug).sort();
    expect(prSlugs).toEqual(["g-sprint", "g-strikes"]); // reps improved too but never PRs
    expect(body.prs.find((p: { exerciseSlug: string }) => p.exerciseSlug === "g-sprint")).toMatchObject({
      value: 8.4,
      previousBest: 9.0,
    });
    expect(body.bonusXp).toEqual([
      { reason: "pr:g-sprint", amount: 15 },
      { reason: "pr:g-strikes", amount: 15 },
    ]);
    expect(body.newAchievements.map((x: { id: string }) => x.id)).toContain("first-pr");

    expect(await prisma.xpEvent.count({ where: { athleteId, reason: "pr" } })).toBe(2);
  });

  it("a WORSE second result awards no PR (direction respected end to end)", async () => {
    const a = await assign();
    const w1 = await addInstance(a, addDays(TODAY, -1));
    const w2 = await addInstance(a, TODAY);
    await complete(w1, baselineResults);
    const res = await complete(w2, [
      { exerciseSlug: "g-sprint", value: { value: 9.5 } }, // slower
      { exerciseSlug: "g-strikes", value: { successCount: 8, attempts: 20 } }, // worse ratio
      { exerciseSlug: "g-reps", value: { reps: 30 } },
      { exerciseSlug: "g-check", value: { passed: true } },
      { exerciseSlug: "g-rate", value: { rating: 4 } },
    ]);
    expect(res.json().prs).toEqual([]);
  });

  it("completing the 7th consecutive training day awards the +25 streak bonus once", async () => {
    const a = await assign();
    for (let i = 6; i >= 1; i--) {
      await addInstance(a, addDays(TODAY, -i), "completed"); // 6 prior days done
    }
    const todayInstance = await addInstance(a, TODAY);
    const res = await complete(todayInstance, baselineResults);
    const body = res.json();
    expect(body.streak).toBe(7);
    expect(body.bonusXp).toContainEqual({ reason: "streak_bonus", amount: 25 });
    // streak-7 achievement comes along for the ride
    expect(body.newAchievements.map((x: { id: string }) => x.id)).toContain("streak-7");

    // a second same-day completion at streak 7 must not double-award
    const another = await addInstance(a, TODAY);
    const res2 = await complete(another, baselineResults);
    expect(res2.json().bonusXp.filter((b: { reason: string }) => b.reason === "streak_bonus")).toEqual([]);
    expect(await prisma.xpEvent.count({ where: { athleteId, reason: "streak_bonus" } })).toBe(1);
  });
});

describe("GET /api/athletes/:id/stats", () => {
  it("derives level/XP/streak from the ledger and instances", async () => {
    const a = await assign();
    await addInstance(a, addDays(TODAY, -2), "completed");
    await addInstance(a, addDays(TODAY, -1), "excused"); // excused preserves
    const w = await addInstance(a, TODAY);
    await complete(w, baselineResults);
    // manual extra XP to cross the level-2 threshold (150)
    await prisma.xpEvent.create({ data: { athleteId, amount: 120, reason: "workout_complete" } });

    const res = await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/stats` });
    const body = res.json();
    expect(body.totalXp).toBe(DAY_XP + 120); // 165
    expect(body.levelInfo).toMatchObject({ level: 2, levelFloor: 150, nextLevelXp: 350 });
    expect(body.streak).toBe(3); // completed, excused, completed-today
    expect(body.totalCompleted).toBe(1);
  });
});

describe("GET /api/athletes/:id/achievements", () => {
  it("lists all 14 real achievements with earned status, evaluating lazily", async () => {
    const a = await assign();
    // bounce-back setup: missed two days ago, completed (directly) the day after
    await addInstance(a, addDays(TODAY, -2), "missed");
    await addInstance(a, addDays(TODAY, -1), "completed");

    const res = await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/achievements` });
    const body = res.json();
    expect(body).toHaveLength(14);
    const byId = new Map(body.map((x: { id: string }) => [x.id, x])) as Map<string, { earned: boolean }>;
    expect(byId.get("bounce-back")!.earned).toBe(true); // completed the day after a miss
    expect(byId.get("first-workout")!.earned).toBe(false); // no WorkoutResult rows yet
    expect(byId.get("streak-30")!.earned).toBe(false);
  });

  it("program_completed (Finisher) requires EVERY instance completed — excused doesn't count", async () => {
    const a = await assign();
    await addInstance(a, addDays(TODAY, -2), "completed");
    await addInstance(a, addDays(TODAY, -1), "excused");
    let res = await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/achievements` });
    let finisher = res.json().find((x: { id: string }) => x.id === "program-complete");
    expect(finisher.earned).toBe(false);

    await prisma.workoutInstance.updateMany({ where: { assignment: { athleteId } }, data: { status: "completed" } });
    res = await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/achievements` });
    finisher = res.json().find((x: { id: string }) => x.id === "program-complete");
    expect(finisher.earned).toBe(true);
  });
});

describe("check-in routes", () => {
  it("GET due + POST with a failing gate skips today's workout via the API", async () => {
    const a = await assign();
    const instanceId = await addInstance(a, TODAY);

    const due = await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/check-ins/due` });
    expect(due.statusCode).toBe(200);
    const dueBody = due.json();
    expect(dueBody.map((d: { key: string }) => d.key)).toContain("focus_gate");
    expect(dueBody[0]).toMatchObject({ scope: "program", scopeId: a, hasGate: true });

    const post = await app.inject({
      method: "POST",
      url: `/api/athletes/${athleteId}/check-ins`,
      payload: { checkInKey: "focus_gate", scope: "program", scopeId: a, value: { passed: false } },
    });
    expect(post.statusCode).toBe(201);
    expect(post.json().gate).toMatchObject({ evaluated: true, failed: true, skippedInstanceId: instanceId });

    const instance = await prisma.workoutInstance.findUniqueOrThrow({ where: { id: instanceId } });
    expect(instance.status).toBe("skipped");
    expect(instance.skipCheckInKey).toBe("focus_gate");

    // and it's visible in history exactly like M3 promised
    const history = await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/history` });
    const entry = history.json().entries.find((e: { id: string }) => e.id === instanceId);
    expect(entry.status).toBe("skipped");
    expect(entry.skipCheckInKey).toBe("focus_gate");
  });

  it("rejects malformed answers with 400 and unknown athletes with 404", async () => {
    const a = await assign();
    await addInstance(a, TODAY);
    const bad = await app.inject({
      method: "POST",
      url: `/api/athletes/${athleteId}/check-ins`,
      payload: { checkInKey: "focus_gate", scope: "program", scopeId: a, value: { rating: 3 } },
    });
    expect(bad.statusCode).toBe(400);

    const missing = await app.inject({ method: "GET", url: "/api/athletes/nope/check-ins/due" });
    expect(missing.statusCode).toBe(404);
  });
});

describe("GET /api/athletes/:id/goals", () => {
  it("returns the three-way goal branching with real metric entries", async () => {
    await assign();
    const metric = await prisma.metric.findFirstOrThrow({ where: { key: "lap_time" } });
    await prisma.metricEntry.create({ data: { athleteId, metricId: metric.id, value: 9.0, source: "manual" } });
    await prisma.metricEntry.create({ data: { athleteId, metricId: metric.id, value: 8.8, source: "manual" } });

    const res = await app.inject({ method: "GET", url: `/api/athletes/${athleteId}/goals` });
    const [assignment] = res.json();
    expect(assignment.program.slug).toBe("gam-test");
    const goals = new Map(assignment.goals.map((g: { key: string }) => [g.key, g])) as Map<string, Record<string, unknown>>;

    expect(goals.get("speed")).toMatchObject({ kind: "target", targetValue: 8.5, latestValue: 8.8, progressPercent: 97 }); // 8.5/8.8, lower-is-better
    const trend = goals.get("trend")! as { kind: string; history: { value: number }[] };
    expect(trend.kind).toBe("trend");
    expect(trend.history.map((h) => h.value)).toEqual([9.0, 8.8]);
    expect(goals.get("grit")).toEqual({ key: "grit", label: "More grit", kind: "qualitative" });
  });
});
