/**
 * checkInService tests: frequency resolution (every_workout vs on_<tag>_days),
 * per-day dedup, autoComputed derivation from REAL WorkoutResult history,
 * gate pass/fail (incl. boolean equals), single-assignment skip scoping, and
 * the program-scope-only gate rule.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../db/client.js";
import type { ProgramDefinition } from "../schemas/content.js";
import { importProgram } from "../services/programImporter.js";
import { daysSinceLastTagged, getDueCheckIns, submitCheckIn } from "./checkInService.js";
import { clearProgramCache } from "./workoutService.js";
import { addDays, dateStringToUtc, todayLocalDate } from "../utils/dates.js";

let dataDir: string;
let athleteId: string;

const TODAY = todayLocalDate();

const sportDef = {
  id: "testball",
  name: "Testball",
  sportThemeId: "testball-theme",
  defaultColorThemeId: "blue",
  checkIns: [
    {
      key: "body_feel",
      label: "How's your body feeling today?",
      scoringType: "scale",
      scoringConfig: { min: 1, max: 5 },
      frequency: "every_workout",
    },
    {
      // sport-scoped gate — must NOT be honored (gates are program-scope only)
      key: "sport_gate",
      label: "Sport-wide gate?",
      scoringType: "scale",
      scoringConfig: { min: 0, max: 5 },
      frequency: "every_workout",
      gate: { failWhen: { op: ">=", value: 4 }, onFail: "skip_workout" },
    },
  ],
};

function day(dayKey: string, exerciseSlug: string) {
  return {
    dayKey: dayKey as "mon",
    title: `Day ${dayKey}`,
    blocks: [{ label: "Main", exercises: [{ exerciseSlug }] }],
  };
}

// mon = pitching-tagged day, tue = untagged day
const gatedProgram: ProgramDefinition = {
  slug: "gated",
  sport: "testball",
  name: "Gated Program",
  description: "d",
  durationWeeks: 6,
  daysPerWeek: 2,
  goals: [],
  schedule: Array.from({ length: 6 }, (_, i) => ({
    week: i + 1,
    days: [day("mon", "t-throws"), day("tue", "t-laps")],
  })),
  checkIns: [
    {
      key: "arm_soreness",
      label: "Any arm soreness today?",
      scoringType: "scale",
      scoringConfig: { min: 0, max: 5 },
      frequency: "on_pitching_days",
      gate: { failWhen: { op: ">=", value: 4 }, onFail: "skip_workout" },
    },
    {
      key: "pitching_rest_confirm",
      label: "You haven't pitched in the last {days_since_last_pitched} days, right?",
      scoringType: "boolean",
      scoringConfig: { passLabel: "Right", failLabel: "Actually, I did" },
      frequency: "on_pitching_days",
      autoComputed: "days_since_last_pitched",
      gate: { failWhen: { equals: false }, onFail: "skip_workout" },
    },
    {
      key: "plain_note",
      label: "How focused were you?",
      scoringType: "scale",
      scoringConfig: { min: 1, max: 5 },
      frequency: "every_workout",
    },
  ],
} as ProgramDefinition;

const plainProgram: ProgramDefinition = {
  ...gatedProgram,
  slug: "plain",
  name: "Plain Program",
  checkIns: [],
} as ProgramDefinition;

async function assign(slug: string): Promise<string> {
  const template = await prisma.programTemplate.findFirstOrThrow({ where: { slug }, orderBy: { version: "desc" } });
  const assignment = await prisma.programAssignment.create({
    data: { athleteId, templateId: template.id, startDate: dateStringToUtc(TODAY) },
  });
  return assignment.id;
}

async function addInstance(assignmentId: string, date: string, dayKey: "mon" | "tue", week = 1, status = "pending"): Promise<string> {
  const w = await prisma.workoutInstance.create({
    data: { assignmentId, scheduledDate: dateStringToUtc(date), weekNumber: week, dayKey, status },
  });
  return w.id;
}

/** A completed tagged workout N days ago — real history for autoComputed derivation. */
async function completeTaggedWorkout(assignmentId: string, daysAgo: number): Promise<void> {
  const date = addDays(TODAY, -daysAgo);
  const id = await addInstance(assignmentId, date, "mon", 1, "completed");
  await prisma.workoutResult.create({
    data: {
      workoutInstanceId: id,
      athleteId,
      exerciseResults: JSON.stringify([{ exerciseSlug: "t-throws", scoringType: "reps", value: { reps: 10 } }]),
      xpEarned: 10,
    },
  });
}

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rise-checkin-"));
  fs.mkdirSync(path.join(dataDir, "sports"), { recursive: true });
  fs.writeFileSync(path.join(dataDir, "sports", "testball.json"), JSON.stringify(sportDef, null, 2));

  await prisma.exercise.createMany({
    data: [
      {
        slug: "t-throws",
        sportId: "testball",
        name: "Throws",
        description: "d",
        instructions: "i",
        scoringType: "reps",
        scoringConfig: JSON.stringify({ unit: "reps" }),
        xpValue: 10,
        tags: JSON.stringify(["pitching"]),
      },
      {
        slug: "t-laps",
        sportId: "testball",
        name: "Laps",
        description: "d",
        instructions: "i",
        scoringType: "reps",
        scoringConfig: JSON.stringify({ unit: "reps" }),
        xpValue: 5,
      },
    ],
  });
  clearProgramCache();
  await importProgram(gatedProgram, { dataPath: dataDir });
  await importProgram(plainProgram, { dataPath: dataDir });
});

beforeEach(async () => {
  await prisma.checkInResponse.deleteMany();
  await prisma.resultEditLog.deleteMany();
  await prisma.workoutResult.deleteMany();
  await prisma.xpEvent.deleteMany();
  await prisma.workoutInstance.deleteMany();
  await prisma.programAssignment.deleteMany();
  await prisma.athlete.deleteMany();
  athleteId = (await prisma.athlete.create({ data: { name: "Check Kid" } })).id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("frequency resolution", () => {
  it("every_workout check-ins (sport + program) are due on a pending workout day", async () => {
    const a = await assign("gated");
    await addInstance(a, TODAY, "tue"); // untagged day
    const due = await getDueCheckIns(athleteId, dataDir);
    const keys = due.map((d) => d.key).sort();
    expect(keys).toEqual(["body_feel", "plain_note", "sport_gate"]); // no pitching check-ins on an untagged day
    const bodyFeel = due.find((d) => d.key === "body_feel")!;
    expect(bodyFeel).toMatchObject({ scope: "sport", scopeId: "testball", hasGate: false });
    const plainNote = due.find((d) => d.key === "plain_note")!;
    expect(plainNote).toMatchObject({ scope: "program", scopeId: a });
  });

  it("nothing is due on a rest day", async () => {
    await assign("gated"); // no instance today
    expect(await getDueCheckIns(athleteId, dataDir)).toEqual([]);
  });

  it("on_pitching_days check-ins appear only when today's day contains a pitching-tagged exercise", async () => {
    const a = await assign("gated");
    await addInstance(a, TODAY, "mon"); // tagged day
    const due = await getDueCheckIns(athleteId, dataDir);
    const keys = due.map((d) => d.key);
    expect(keys).toContain("arm_soreness");
    expect(keys).toContain("pitching_rest_confirm");
  });

  it("check-ins stop being due once the day's workout is no longer pending", async () => {
    const a = await assign("gated");
    await addInstance(a, TODAY, "mon", 1, "completed");
    expect(await getDueCheckIns(athleteId, dataDir)).toEqual([]);
  });

  it("answering a check-in removes it from the due list for the rest of the day", async () => {
    const a = await assign("gated");
    await addInstance(a, TODAY, "tue");
    await submitCheckIn(athleteId, { checkInKey: "plain_note", scope: "program", scopeId: a, value: { rating: 4 } }, dataDir);
    const due = await getDueCheckIns(athleteId, dataDir);
    expect(due.map((d) => d.key)).not.toContain("plain_note");
    expect(due.map((d) => d.key)).toContain("body_feel"); // others unaffected
  });
});

describe("autoComputed derivation from real history", () => {
  it("substitutes the actual day gap — completed a pitching day 3 days ago -> '3'", async () => {
    const a = await assign("gated");
    await completeTaggedWorkout(a, 3);
    await addInstance(a, TODAY, "mon");

    expect(await daysSinceLastTagged(athleteId, "pitching")).toBe(3);

    const due = await getDueCheckIns(athleteId, dataDir);
    const confirm = due.find((d) => d.key === "pitching_rest_confirm")!;
    expect(confirm.label).toBe("You haven't pitched in the last 3 days, right?");
    expect(confirm.autoComputed).toEqual({ key: "days_since_last_pitched", value: 3, display: "3" });
  });

  it("an untagged completion does NOT count as pitching history", async () => {
    const a = await assign("gated");
    // completed laps yesterday — no pitching tag
    const id = await addInstance(a, addDays(TODAY, -1), "tue", 1, "completed");
    await prisma.workoutResult.create({
      data: {
        workoutInstanceId: id,
        athleteId,
        exerciseResults: JSON.stringify([{ exerciseSlug: "t-laps", scoringType: "reps", value: { reps: 5 } }]),
        xpEarned: 5,
      },
    });
    expect(await daysSinceLastTagged(athleteId, "pitching")).toBeNull();
  });

  it("with no pitching history at all, substitutes '7+'", async () => {
    const a = await assign("gated");
    await addInstance(a, TODAY, "mon");
    const due = await getDueCheckIns(athleteId, dataDir);
    const confirm = due.find((d) => d.key === "pitching_rest_confirm")!;
    expect(confirm.label).toBe("You haven't pitched in the last 7+ days, right?");
    expect(confirm.autoComputed!.value).toBeNull();
  });
});

describe("gate evaluation", () => {
  it("PASS path: a low soreness rating saves the response and the workout stays pending", async () => {
    const a = await assign("gated");
    const instanceId = await addInstance(a, TODAY, "mon");

    const result = await submitCheckIn(
      athleteId,
      { checkInKey: "arm_soreness", scope: "program", scopeId: a, value: { rating: 1 } },
      dataDir,
    );
    expect(result.gate).toEqual({ evaluated: true, failed: false, skippedInstanceId: null });

    expect(await prisma.checkInResponse.count()).toBe(1); // response saved
    const instance = await prisma.workoutInstance.findUniqueOrThrow({ where: { id: instanceId } });
    expect(instance.status).toBe("pending"); // workout proceeds normally
  });

  it("FAIL path: soreness >= 4 skips the workout AND still saves the response", async () => {
    const a = await assign("gated");
    const instanceId = await addInstance(a, TODAY, "mon");

    const result = await submitCheckIn(
      athleteId,
      { checkInKey: "arm_soreness", scope: "program", scopeId: a, value: { rating: 4 } },
      dataDir,
    );
    expect(result.gate.failed).toBe(true);
    expect(result.gate.skippedInstanceId).toBe(instanceId);

    const instance = await prisma.workoutInstance.findUniqueOrThrow({ where: { id: instanceId } });
    expect(instance.status).toBe("skipped");
    expect(instance.skipCheckInKey).toBe("arm_soreness");
    expect(instance.skippedAt).not.toBeNull();

    expect(await prisma.checkInResponse.count()).toBe(1); // saved either way
  });

  it("the skip is scoped to that ONE assignment — another assignment's same-day workout is untouched", async () => {
    const gated = await assign("gated");
    const plain = await assign("plain");
    const gatedInstance = await addInstance(gated, TODAY, "mon");
    const plainInstance = await addInstance(plain, TODAY, "mon");

    await submitCheckIn(athleteId, { checkInKey: "arm_soreness", scope: "program", scopeId: gated, value: { rating: 5 } }, dataDir);

    expect((await prisma.workoutInstance.findUniqueOrThrow({ where: { id: gatedInstance } })).status).toBe("skipped");
    expect((await prisma.workoutInstance.findUniqueOrThrow({ where: { id: plainInstance } })).status).toBe("pending");
  });

  it("boolean equals gate: 'Actually, I did' (passed=false) trips; 'Right' (passed=true) doesn't", async () => {
    const a = await assign("gated");
    const first = await addInstance(a, TODAY, "mon");

    const ok = await submitCheckIn(
      athleteId,
      { checkInKey: "pitching_rest_confirm", scope: "program", scopeId: a, value: { passed: true } },
      dataDir,
    );
    expect(ok.gate).toMatchObject({ evaluated: true, failed: false });
    expect((await prisma.workoutInstance.findUniqueOrThrow({ where: { id: first } })).status).toBe("pending");

    const trip = await submitCheckIn(
      athleteId,
      { checkInKey: "pitching_rest_confirm", scope: "program", scopeId: a, value: { passed: false } },
      dataDir,
    );
    expect(trip.gate.failed).toBe(true);
    expect((await prisma.workoutInstance.findUniqueOrThrow({ where: { id: first } })).status).toBe("skipped");
    expect((await prisma.workoutInstance.findUniqueOrThrow({ where: { id: first } })).skipCheckInKey).toBe("pitching_rest_confirm");
  });

  it("a failed gate never overwrites a completed workout", async () => {
    const a = await assign("gated");
    const done = await addInstance(a, TODAY, "mon", 1, "completed");

    const result = await submitCheckIn(
      athleteId,
      { checkInKey: "arm_soreness", scope: "program", scopeId: a, value: { rating: 5 } },
      dataDir,
    );
    expect(result.gate.failed).toBe(true);
    expect(result.gate.skippedInstanceId).toBeNull(); // nothing pending to skip
    expect((await prisma.workoutInstance.findUniqueOrThrow({ where: { id: done } })).status).toBe("completed");
  });

  it("sport-scoped gates are NOT honored (program scope only)", async () => {
    const a = await assign("gated");
    const instanceId = await addInstance(a, TODAY, "mon");

    const result = await submitCheckIn(
      athleteId,
      { checkInKey: "sport_gate", scope: "sport", scopeId: "testball", value: { rating: 5 } },
      dataDir,
    );
    expect(result.gate.evaluated).toBe(false);
    expect((await prisma.workoutInstance.findUniqueOrThrow({ where: { id: instanceId } })).status).toBe("pending");
  });
});

describe("submission validation", () => {
  it("rejects an answer that doesn't match the check-in's scoring shape", async () => {
    const a = await assign("gated");
    await addInstance(a, TODAY, "mon");
    await expect(
      submitCheckIn(athleteId, { checkInKey: "arm_soreness", scope: "program", scopeId: a, value: { rating: 9 } }, dataDir),
    ).rejects.toThrow(/invalid scale answer/);
    await expect(
      submitCheckIn(athleteId, { checkInKey: "pitching_rest_confirm", scope: "program", scopeId: a, value: { rating: 1 } }, dataDir),
    ).rejects.toThrow(/invalid boolean answer/);
  });

  it("404s an unknown check-in key or foreign assignment", async () => {
    const a = await assign("gated");
    await expect(
      submitCheckIn(athleteId, { checkInKey: "nope", scope: "program", scopeId: a, value: { rating: 1 } }, dataDir),
    ).rejects.toThrow(/no check-in "nope"/);

    const other = await prisma.athlete.create({ data: { name: "Other" } });
    await expect(
      submitCheckIn(other.id, { checkInKey: "arm_soreness", scope: "program", scopeId: a, value: { rating: 1 } }, dataDir),
    ).rejects.toThrow(/assignment not found/);
  });
});
