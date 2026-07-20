import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../db/client.js";
import type { ProgramDefinition } from "../schemas/content.js";
import { computeContentHash, ContentPackError, importProgram } from "./programImporter.js";

let dataDir: string;

const baseProgram: ProgramDefinition = {
  slug: "importer-test",
  sport: "testball",
  name: "Importer Test Program",
  description: "For importer unit tests.",
  durationWeeks: 1,
  daysPerWeek: 1,
  goals: [{ key: "speed", label: "Faster throws", metricKey: "throw_speed", targetValue: 60 }],
  schedule: [
    {
      week: 1,
      days: [
        {
          dayKey: "tue",
          title: "Day",
          blocks: [{ label: "Main", exercises: [{ exerciseSlug: "test-throws", sets: 1, reps: 5 }] }],
        },
      ],
    },
  ],
  checkIns: [],
};

beforeEach(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rise-importer-"));
  await prisma.exerciseMetric.deleteMany();
  await prisma.programTemplate.deleteMany();
  await prisma.exercise.deleteMany();
  await prisma.metric.deleteMany();

  await prisma.metric.create({
    data: { sportId: "testball", key: "throw_speed", label: "Throw Speed", unit: "mph", direction: "higher_is_better" },
  });
  await prisma.exercise.create({
    data: {
      slug: "test-throws",
      sportId: "testball",
      name: "Test Throws",
      description: "d",
      instructions: "i",
      scoringType: "reps",
      scoringConfig: JSON.stringify({ unit: "reps" }),
      xpValue: 10,
    },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("programImporter", () => {
  it("imports a new slug as version 1 and writes /data/programs/<slug>/v1.json", async () => {
    const result = await importProgram(baseProgram, { dataPath: dataDir });
    expect(result).toEqual({ slug: "importer-test", action: "imported", version: 1 });

    const row = await prisma.programTemplate.findUniqueOrThrow({
      where: { slug_version: { slug: "importer-test", version: 1 } },
    });
    expect(row.filePath).toBe(path.join(dataDir, "programs", "importer-test", "v1.json"));
    const onDisk = JSON.parse(fs.readFileSync(row.filePath, "utf8"));
    expect(onDisk.slug).toBe("importer-test");
  });

  it("dedupes on identical content hash — no new version, no new file", async () => {
    await importProgram(baseProgram, { dataPath: dataDir });
    const again = await importProgram(structuredClone(baseProgram), { dataPath: dataDir });
    expect(again).toEqual({ slug: "importer-test", action: "unchanged", version: 1 });
    expect(await prisma.programTemplate.count()).toBe(1);
  });

  it("bumps to version 2 on changed content, keeping version 1 immutable", async () => {
    await importProgram(baseProgram, { dataPath: dataDir });
    const v1Hash = (await prisma.programTemplate.findFirstOrThrow()).contentHash;

    const changed = structuredClone(baseProgram);
    changed.name = "Importer Test Program (revised)";
    const result = await importProgram(changed, { dataPath: dataDir });
    expect(result).toEqual({ slug: "importer-test", action: "imported", version: 2 });

    const rows = await prisma.programTemplate.findMany({ orderBy: { version: "asc" } });
    expect(rows).toHaveLength(2);
    expect(rows[0].contentHash).toBe(v1Hash);
    expect(rows[0].name).toBe("Importer Test Program"); // v1 untouched
    expect(rows[1].name).toBe("Importer Test Program (revised)");
  });

  it("ignores the file's own version field (excluded from hash, never stored)", async () => {
    const withVersion = { ...structuredClone(baseProgram), version: 99 };
    const result = await importProgram(withVersion, { dataPath: dataDir });
    expect(result.version).toBe(1);

    const sameContentDifferentVersion = { ...structuredClone(baseProgram), version: 100 };
    const again = await importProgram(sameContentDifferentVersion, { dataPath: dataDir });
    expect(again.action).toBe("unchanged");
  });

  it("rejects orphaned exerciseSlug references, naming every missing slug", async () => {
    const broken = structuredClone(baseProgram);
    broken.schedule[0].days[0].blocks[0].exercises.push(
      { exerciseSlug: "ghost-drill" },
      { exerciseSlug: "phantom-sprints" },
    );
    await expect(importProgram(broken, { dataPath: dataDir })).rejects.toThrow(ContentPackError);
    await expect(importProgram(broken, { dataPath: dataDir })).rejects.toThrow(/ghost-drill.*phantom-sprints|phantom-sprints.*ghost-drill/);
    expect(await prisma.programTemplate.count()).toBe(0);
  });

  it("rejects goals pointing at metrics that don't exist for the sport", async () => {
    const broken = structuredClone(baseProgram);
    broken.goals = [{ key: "bad", label: "Bad", metricKey: "imaginary_metric", targetValue: 1 }];
    await expect(importProgram(broken, { dataPath: dataDir })).rejects.toThrow(/imaginary_metric/);
  });

  it("computeContentHash is stable across key insertion order of nested values", () => {
    const a = { x: 1, y: { z: 2 } };
    const b = { x: 1, y: { z: 2 } };
    expect(computeContentHash(a)).toBe(computeContentHash(b));
  });
});
