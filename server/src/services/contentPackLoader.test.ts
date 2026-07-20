import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../db/client.js";
import { ContentPackSyncError, syncContentPacks } from "./contentPackLoader.js";

// ---------- synthetic pack fixtures ----------

const sport = {
  id: "testball",
  name: "Testball",
  sportThemeId: "testball-theme",
  defaultColorThemeId: "blue",
  checkIns: [],
};

const metrics = {
  sport: "testball",
  metrics: [
    { key: "throw_speed", label: "Throw Speed", unit: "mph", direction: "higher_is_better" },
    { key: "lap_time", label: "Lap Time", unit: "seconds", direction: "lower_is_better" },
  ],
};

const exercises = [
  {
    slug: "test-throws",
    sport: "testball",
    name: "Test Throws",
    description: "Throw the ball.",
    instructions: "Throw it hard.",
    scoringType: "reps",
    scoringConfig: { unit: "reps", targetValue: 10 },
    xpValue: 10,
    tags: ["throwing"],
    metricKeys: ["throw_speed"],
  },
  {
    slug: "test-laps",
    name: "Test Laps",
    description: "Run laps.",
    instructions: "Run around the thing.",
    scoringType: "measurement",
    scoringConfig: { unit: "seconds", direction: "lower_is_better" },
    xpValue: 5,
  },
];

const program = {
  slug: "test-program",
  sport: "testball",
  name: "Test Program",
  description: "Two exercises, one week.",
  durationWeeks: 1,
  daysPerWeek: 1,
  schedule: [
    {
      week: 1,
      days: [
        {
          dayKey: "mon",
          title: "Day 1",
          blocks: [
            {
              label: "Main",
              exercises: [{ exerciseSlug: "test-throws", sets: 2, reps: 10 }, { exerciseSlug: "test-laps" }],
            },
          ],
        },
      ],
    },
  ],
};

const sportTheme = { id: "testball-theme", displayName: "Testball", terminology: {}, iconSetKey: "testball" };
const colorTheme = { id: "blue", displayName: "Blue", baseColor: "#1d4ed8" };

interface PackOverrides {
  program?: typeof program | Record<string, unknown>;
  exercises?: unknown[];
}

let packDir: string;
let dataDir: string;

function writePack(overrides: PackOverrides = {}): void {
  const p = overrides.program ?? program;
  const ex = overrides.exercises ?? exercises;
  fs.rmSync(packDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(packDir, "testball", "exercises"), { recursive: true });
  fs.mkdirSync(path.join(packDir, "testball", "programs"), { recursive: true });
  fs.mkdirSync(path.join(packDir, "themes", "sport"), { recursive: true });
  fs.mkdirSync(path.join(packDir, "themes", "color"), { recursive: true });
  fs.writeFileSync(path.join(packDir, "testball", "sport.json"), JSON.stringify(sport, null, 2));
  fs.writeFileSync(path.join(packDir, "testball", "metrics.json"), JSON.stringify(metrics, null, 2));
  fs.writeFileSync(path.join(packDir, "testball", "exercises", "all.json"), JSON.stringify(ex, null, 2));
  fs.writeFileSync(path.join(packDir, "testball", "programs", "test-program.json"), JSON.stringify(p, null, 2));
  fs.writeFileSync(path.join(packDir, "themes", "sport", "testball-theme.json"), JSON.stringify(sportTheme, null, 2));
  fs.writeFileSync(path.join(packDir, "themes", "color", "blue.json"), JSON.stringify(colorTheme, null, 2));
}

async function sync() {
  return syncContentPacks({ contentPacksPath: packDir, dataPath: dataDir });
}

async function resetDb(): Promise<void> {
  await prisma.exerciseMetric.deleteMany();
  await prisma.programTemplate.deleteMany();
  await prisma.exercise.deleteMany();
  await prisma.metric.deleteMany();
  await prisma.achievement.deleteMany();
}

beforeEach(async () => {
  packDir = fs.mkdtempSync(path.join(os.tmpdir(), "rise-pack-"));
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rise-data-"));
  await resetDb();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("contentPackLoader — first sync", () => {
  it("imports the whole pack: metrics, exercises (+links), program v1, seeded files", async () => {
    writePack();
    const summary = await sync();

    expect(summary.metrics.created.sort()).toEqual(["lap_time", "throw_speed"]);
    expect(summary.exercises.created.sort()).toEqual(["test-laps", "test-throws"]);
    expect(summary.programs.imported).toEqual([{ slug: "test-program", version: 1 }]);

    const template = await prisma.programTemplate.findUniqueOrThrow({
      where: { slug_version: { slug: "test-program", version: 1 } },
    });
    expect(template.sportId).toBe("testball");
    expect(fs.existsSync(template.filePath)).toBe(true);

    const throws = await prisma.exercise.findUniqueOrThrow({
      where: { slug: "test-throws" },
      include: { metricLinks: { include: { metric: true } } },
    });
    expect(JSON.parse(throws.tags!)).toEqual(["throwing"]);
    expect(throws.metricLinks.map((l) => l.metric.key)).toEqual(["throw_speed"]);

    expect(fs.existsSync(path.join(dataDir, "sports", "testball.json"))).toBe(true);
    expect(fs.existsSync(path.join(dataDir, "themes", "sport", "testball-theme.json"))).toBe(true);
    expect(fs.existsSync(path.join(dataDir, "themes", "color", "blue.json"))).toBe(true);
  });
});

describe("contentPackLoader — second run (hash sync correctness)", () => {
  it("is a complete no-op when nothing changed: no version bumps, no updates, no double-imports", async () => {
    writePack();
    await sync();
    const summary = await sync();

    expect(summary.programs.imported).toEqual([]);
    expect(summary.programs.unchanged).toEqual(["test-program"]);
    expect(summary.exercises.created).toEqual([]);
    expect(summary.exercises.updated).toEqual([]);
    expect(summary.exercises.unchanged.sort()).toEqual(["test-laps", "test-throws"]);
    expect(summary.metrics.created).toEqual([]);
    expect(summary.metrics.updated).toEqual([]);
    expect(summary.seededFiles).toEqual([]);

    expect(await prisma.programTemplate.count()).toBe(1);
    expect(await prisma.exercise.count()).toBe(2);
    expect(await prisma.metric.count()).toBe(2);
    expect(fs.existsSync(path.join(dataDir, "programs", "test-program", "v2.json"))).toBe(false);
  });

  it("reformatting a program file (whitespace only) does NOT version-bump", async () => {
    writePack();
    await sync();
    // rewrite with different formatting but identical content
    fs.writeFileSync(
      path.join(packDir, "testball", "programs", "test-program.json"),
      JSON.stringify(program), // no pretty-print
    );
    const summary = await sync();
    expect(summary.programs.imported).toEqual([]);
    expect(await prisma.programTemplate.count()).toBe(1);
  });

  it("a real program change imports version 2 and keeps version 1 intact", async () => {
    writePack();
    await sync();
    const changed = structuredClone(program);
    changed.schedule[0].days[0].blocks[0].exercises[0].reps = 12;
    writePack({ program: changed });

    const summary = await sync();
    expect(summary.programs.imported).toEqual([{ slug: "test-program", version: 2 }]);

    const versions = await prisma.programTemplate.findMany({
      where: { slug: "test-program" },
      orderBy: { version: "asc" },
    });
    expect(versions.map((v) => v.version)).toEqual([1, 2]);
    expect(versions[0].contentHash).not.toBe(versions[1].contentHash);
    expect(fs.existsSync(path.join(dataDir, "programs", "test-program", "v1.json"))).toBe(true);
    expect(fs.existsSync(path.join(dataDir, "programs", "test-program", "v2.json"))).toBe(true);

    // and a third run after the bump is a no-op again
    const third = await sync();
    expect(third.programs.imported).toEqual([]);
    expect(await prisma.programTemplate.count()).toBe(2);
  });

  it("a changed exercise is updated in place (no duplicate), unchanged ones untouched", async () => {
    writePack();
    await sync();
    const changed = structuredClone(exercises);
    changed[0].xpValue = 25;
    writePack({ exercises: changed });

    const summary = await sync();
    expect(summary.exercises.updated).toEqual(["test-throws"]);
    expect(summary.exercises.unchanged).toEqual(["test-laps"]);
    expect(await prisma.exercise.count()).toBe(2);
    const throws = await prisma.exercise.findUniqueOrThrow({ where: { slug: "test-throws" } });
    expect(throws.xpValue).toBe(25);
  });

  it("does not overwrite an admin-edited /data sport file (seed-if-missing)", async () => {
    writePack();
    await sync();
    const seeded = path.join(dataDir, "sports", "testball.json");
    fs.writeFileSync(seeded, JSON.stringify({ ...sport, name: "Admin Edited" }, null, 2));

    await sync();
    const after = JSON.parse(fs.readFileSync(seeded, "utf8"));
    expect(after.name).toBe("Admin Edited");
  });
});

describe("contentPackLoader — rejection (validate-first, apply-nothing)", () => {
  it("rejects an orphaned exerciseSlug in a program and applies nothing at all", async () => {
    const broken = structuredClone(program);
    broken.schedule[0].days[0].blocks[0].exercises.push({ exerciseSlug: "does-not-exist" });
    writePack({ program: broken });

    await expect(sync()).rejects.toThrow(ContentPackSyncError);
    await expect(sync()).rejects.toThrow(/does-not-exist/);

    expect(await prisma.programTemplate.count()).toBe(0);
    expect(await prisma.exercise.count()).toBe(0);
    expect(await prisma.metric.count()).toBe(0);
    expect(fs.existsSync(path.join(dataDir, "sports", "testball.json"))).toBe(false);
  });

  it("rejects an orphaned metricKey on an exercise with a clear message", async () => {
    const broken = structuredClone(exercises);
    (broken[0] as { metricKeys: string[] }).metricKeys = ["no_such_metric"];
    writePack({ exercises: broken });

    await expect(sync()).rejects.toThrow(/no_such_metric/);
    expect(await prisma.exercise.count()).toBe(0);
  });

  it("rejects invalid JSON with the file path in the error", async () => {
    writePack();
    fs.writeFileSync(path.join(packDir, "testball", "sport.json"), "{ not json");
    await expect(sync()).rejects.toThrow(/sport\.json/);
  });

  it("a failed sync doesn't disturb previously imported content", async () => {
    writePack();
    await sync();

    const broken = structuredClone(program);
    broken.schedule[0].days[0].blocks[0].exercises.push({ exerciseSlug: "ghost" });
    writePack({ program: broken });
    await expect(sync()).rejects.toThrow(/ghost/);

    // v1 still there, still the latest
    const versions = await prisma.programTemplate.findMany({ where: { slug: "test-program" } });
    expect(versions.map((v) => v.version)).toEqual([1]);
  });
});

describe("contentPackLoader — achievements + xp-curve", () => {
  it("upserts achievements and seeds xp-curve when present", async () => {
    writePack();
    fs.writeFileSync(
      path.join(packDir, "xp-curve.json"),
      JSON.stringify({ levels: [{ level: 1, xpRequired: 0 }, { level: 2, xpRequired: 150 }] }),
    );
    fs.writeFileSync(
      path.join(packDir, "achievements.json"),
      JSON.stringify({
        achievements: [
          { id: "first-workout", name: "Rookie", description: "First one", iconKey: "star", criteria: { type: "total_completed", op: ">=", value: 1 } },
        ],
      }),
    );

    const summary = await sync();
    expect(summary.achievementsUpserted).toBe(1);
    expect(fs.existsSync(path.join(dataDir, "xp-curve.json"))).toBe(true);

    const rookie = await prisma.achievement.findUniqueOrThrow({ where: { id: "first-workout" } });
    expect(JSON.parse(rookie.criteria)).toEqual({ type: "total_completed", op: ">=", value: 1 });

    // second run: upsert is idempotent
    const second = await sync();
    expect(second.achievementsUpserted).toBe(1);
    expect(await prisma.achievement.count()).toBe(1);
  });
});
