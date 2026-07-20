/**
 * M6 reports: completion (with DISTINCT excused/edited/skipped visibility),
 * metrics summary (direction-aware, neutral has no "best"), and the dashboard's
 * multi-assignment today view. Streak must come from gamificationEngine.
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
import { calculateStreak } from "../services/gamificationEngine.js";
import { clearProgramCache } from "../services/workoutService.js";
import { addDays, dateStringToUtc, todayLocalDate } from "../utils/dates.js";

let app: FastifyInstance;
let athleteId: string;

const TODAY = todayLocalDate();

const program: ProgramDefinition = {
  slug: "report-prog",
  sport: "testball",
  name: "Report Program",
  description: "d",
  durationWeeks: 6,
  daysPerWeek: 7,
  goals: [],
  checkIns: [],
  schedule: Array.from({ length: 6 }, (_, i) => ({
    week: i + 1,
    days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((dayKey) => ({
      dayKey: dayKey as "mon",
      title: `Report Day (${dayKey})`,
      blocks: [{ label: "Main", exercises: [{ exerciseSlug: "rep-ex" }] }],
    })),
  })),
} as ProgramDefinition;

const otherProgram: ProgramDefinition = { ...program, slug: "report-other", name: "Other Program" } as ProgramDefinition;

function dayKeyFor(date: string): string {
  const dow = (dateStringToUtc(date).getUTCDay() + 6) % 7;
  return ["mon", "tue", "wed", "thu", "fri", "sat", "sun"][dow];
}

async function addInstance(assignmentId: string, date: string, status = "pending", extra: Record<string, unknown> = {}): Promise<string> {
  return (
    await prisma.workoutInstance.create({
      data: {
        assignmentId,
        scheduledDate: dateStringToUtc(date),
        weekNumber: 1,
        dayKey: dayKeyFor(date),
        status,
        ...extra,
      },
    })
  ).id;
}

beforeAll(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rise-reports-"));
  process.env.DATA_PATH = dataDir;
  await prisma.exercise.create({
    data: {
      slug: "rep-ex",
      sportId: "testball",
      name: "Report Exercise",
      description: "d",
      instructions: "i",
      scoringType: "reps",
      scoringConfig: JSON.stringify({ unit: "reps" }),
      xpValue: 10,
    },
  });
  clearProgramCache();
  await importProgram(program, { dataPath: dataDir });
  await importProgram(otherProgram, { dataPath: dataDir });
  app = await buildApp({ logger: false });
});

beforeEach(async () => {
  await prisma.resultEditLog.deleteMany();
  await prisma.workoutResult.deleteMany();
  await prisma.xpEvent.deleteMany();
  await prisma.workoutInstance.deleteMany();
  await prisma.programAssignment.deleteMany();
  await prisma.metricEntry.deleteMany();
  await prisma.athleteMetricSubscription.deleteMany();
  await prisma.metric.deleteMany();
  await prisma.athlete.deleteMany();
  athleteId = (await prisma.athlete.create({ data: { name: "Fixture Kid" } })).id;
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

async function assignTemplate(slug: string): Promise<string> {
  const template = await prisma.programTemplate.findFirstOrThrow({ where: { slug }, orderBy: { version: "desc" } });
  return (
    await prisma.programAssignment.create({
      data: { athleteId, templateId: template.id, startDate: dateStringToUtc(addDays(TODAY, -6)) },
    })
  ).id;
}

/** The transparency fixture: completed(+edited), completed, excused, skipped, missed, pending. */
async function buildTransparencyFixture(): Promise<string> {
  const a = await assignTemplate("report-prog");

  // completed yesterday, then edited twice
  const editedInstance = await addInstance(a, addDays(TODAY, -1), "completed");
  const result = await prisma.workoutResult.create({
    data: {
      workoutInstanceId: editedInstance,
      athleteId,
      exerciseResults: JSON.stringify([{ exerciseSlug: "rep-ex", scoringType: "reps", value: { reps: 8 } }]),
      xpEarned: 10,
      editedAt: new Date(),
    },
  });
  await prisma.resultEditLog.createMany({
    data: [
      { workoutResultId: result.id, previousValue: "[]" },
      { workoutResultId: result.id, previousValue: "[]" },
    ],
  });

  // plain completed 2 days ago
  const plain = await addInstance(a, addDays(TODAY, -2), "completed");
  await prisma.workoutResult.create({
    data: {
      workoutInstanceId: plain,
      athleteId,
      exerciseResults: JSON.stringify([{ exerciseSlug: "rep-ex", scoringType: "reps", value: { reps: 8 } }]),
      xpEarned: 10,
    },
  });

  await addInstance(a, addDays(TODAY, -3), "excused", { excuseReason: "family trip", excusedAt: new Date() });
  await addInstance(a, addDays(TODAY, -4), "skipped", { skipCheckInKey: "arm_soreness", skippedAt: new Date() });
  await addInstance(a, addDays(TODAY, -5), "missed");
  await addInstance(a, addDays(TODAY, 3), "pending"); // future
  return a;
}

describe("GET /api/reports/completion", () => {
  it("shows excused, edited, and skipped DISTINCTLY — never one lumped number", async () => {
    await buildTransparencyFixture();

    const res = await app.inject({ method: "GET", url: "/api/reports/completion" });
    expect(res.statusCode).toBe(200);
    const [row] = res.json();
    expect(row.athlete.name).toBe("Fixture Kid");
    const [assignment] = row.assignments;

    // each state individually countable
    expect(assignment.counts).toEqual({
      pending: 1,
      completed: 2,
      missed: 1,
      excused: 1,
      skipped: 1,
      total: 6,
    });
    // and the transparency fields are explicit, not derived-only
    expect(assignment.excusedDays).toBe(1);
    expect(assignment.skippedDays).toBe(1);
    expect(assignment.editedResults).toBe(1); // one result was corrected...
    expect(assignment.totalEdits).toBe(2); // ...twice
    expect(assignment.completionPercent).toBe(33); // 2/6
  });

  it("streak comes from gamificationEngine — identical value, excused day preserving it", async () => {
    const a = await assignTemplate("report-prog");
    // yesterday excused, day before completed -> streak should be 2 by engine rules
    await addInstance(a, addDays(TODAY, -1), "excused", { excuseReason: "sick", excusedAt: new Date() });
    await addInstance(a, addDays(TODAY, -2), "completed");

    const engineStreak = await calculateStreak(athleteId);
    const res = await app.inject({ method: "GET", url: "/api/reports/completion" });
    const [row] = res.json();
    expect(row.streak).toBe(engineStreak);
    expect(row.streak).toBe(2); // excused preserved the run
  });

  it("sweeps stale pending instances before counting (lazy missed sweep)", async () => {
    const a = await assignTemplate("report-prog");
    await addInstance(a, addDays(TODAY, -1), "pending"); // should count as missed
    const res = await app.inject({ method: "GET", url: "/api/reports/completion" });
    const [row] = res.json();
    expect(row.assignments[0].counts.missed).toBe(1);
    expect(row.assignments[0].counts.pending).toBe(0);
  });
});

describe("GET /api/reports/metrics-summary", () => {
  it("summarizes per subscribed metric with direction-aware best (neutral has none)", async () => {
    const velocity = await prisma.metric.create({
      data: { sportId: "testball", key: "velo", label: "Velocity", unit: "mph", direction: "higher_is_better" },
    });
    const lap = await prisma.metric.create({
      data: { sportId: "testball", key: "lap", label: "Lap", unit: "seconds", direction: "lower_is_better" },
    });
    const weight = await prisma.metric.create({
      data: { sportId: "testball", key: "wt", label: "Weight", unit: "lb", direction: "neutral" },
    });
    for (const m of [velocity, lap, weight]) {
      await prisma.athleteMetricSubscription.create({ data: { athleteId, metricId: m.id } });
    }
    const entry = (metricId: string, value: number, daysAgo: number) =>
      prisma.metricEntry.create({
        data: { athleteId, metricId, value, source: "manual", recordedAt: dateStringToUtc(addDays(TODAY, -daysAgo)) },
      });
    await entry(velocity.id, 47, 5);
    await entry(velocity.id, 51, 1);
    await entry(lap.id, 9.2, 5);
    await entry(lap.id, 8.8, 1);
    await entry(weight.id, 97, 5);
    await entry(weight.id, 99, 1);

    const res = await app.inject({ method: "GET", url: "/api/reports/metrics-summary" });
    const [row] = res.json();
    const byKey = new Map(row.metrics.map((m: { key: string }) => [m.key, m])) as Map<string, Record<string, unknown>>;

    expect(byKey.get("velo")).toMatchObject({ entryCount: 2, best: 51, change: 4 }); // higher best
    expect(byKey.get("lap")).toMatchObject({ entryCount: 2, best: 8.8, change: -0.4 }); // LOWER best
    expect(byKey.get("wt")).toMatchObject({ entryCount: 2, best: null, change: 2 }); // neutral: no best
  });

  it("unsubscribed metrics don't appear", async () => {
    await prisma.metric.create({
      data: { sportId: "testball", key: "hidden", label: "Hidden", unit: "x", direction: "neutral" },
    });
    const res = await app.inject({ method: "GET", url: "/api/reports/metrics-summary" });
    expect(res.json()[0].metrics).toEqual([]);
  });
});

describe("GET /api/reports/today", () => {
  it("reflects BOTH active assignments when two programs schedule today", async () => {
    const a = await assignTemplate("report-prog");
    const b = await assignTemplate("report-other");
    const done = await addInstance(a, TODAY, "completed");
    await prisma.workoutResult.create({
      data: {
        workoutInstanceId: done,
        athleteId,
        exerciseResults: JSON.stringify([{ exerciseSlug: "rep-ex", scoringType: "reps", value: { reps: 8 } }]),
        xpEarned: 10,
      },
    });
    await addInstance(b, TODAY, "pending");

    const res = await app.inject({ method: "GET", url: "/api/reports/today" });
    const body = res.json();
    expect(body.date).toBe(TODAY);
    const [row] = body.athletes;
    expect(row.total).toBe(2); // both programs, never silently one
    expect(row.completed).toBe(1);
    expect(row.restDay).toBe(false);
    const programs = row.workouts.map((w: { program: { slug: string } }) => w.program.slug).sort();
    expect(programs).toEqual(["report-other", "report-prog"]);
  });

  it("marks a rest day when nothing is scheduled today", async () => {
    await assignTemplate("report-prog"); // no instance today
    const res = await app.inject({ method: "GET", url: "/api/reports/today" });
    const [row] = res.json().athletes;
    expect(row).toMatchObject({ restDay: true, total: 0, completed: 0 });
  });
});
