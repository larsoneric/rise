/**
 * programImporter — internal machinery called by contentPackLoader (architecture.md §10).
 * No public or admin-facing endpoint exists for import/export, by design.
 *
 * Versioning: the DB assigns versions from content-hash history. A program file's own
 * `version` field is ignored and excluded from the hash (resolved decision 2026-07-14).
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "../db/client.js";
import type { ProgramDefinition } from "../schemas/content.js";

export class ContentPackError extends Error {}

/** SHA-256 of the canonical JSON — formatting/whitespace changes don't bump versions. */
export function computeContentHash(content: unknown): string {
  return createHash("sha256").update(JSON.stringify(content)).digest("hex");
}

export interface ImportProgramResult {
  slug: string;
  action: "imported" | "unchanged";
  version: number;
}

export function collectExerciseSlugs(program: ProgramDefinition): string[] {
  const slugs = new Set<string>();
  for (const week of program.schedule) {
    for (const day of week.days) {
      for (const block of day.blocks) {
        for (const e of block.exercises) slugs.add(e.exerciseSlug);
      }
    }
  }
  return [...slugs];
}

export async function importProgram(
  program: ProgramDefinition,
  opts: { dataPath: string; sourceFile?: string },
): Promise<ImportProgramResult> {
  const source = opts.sourceFile ?? `program "${program.slug}"`;
  const { version: _ignoredFileVersion, ...content } = program;
  const hash = computeContentHash(content);

  const latest = await prisma.programTemplate.findFirst({
    where: { slug: program.slug },
    orderBy: { version: "desc" },
  });
  if (latest && latest.contentHash === hash) {
    return { slug: program.slug, action: "unchanged", version: latest.version };
  }

  // Orphan checks — reject with a clear, complete message rather than importing broken content.
  const slugs = collectExerciseSlugs(program);
  const foundExercises = await prisma.exercise.findMany({
    where: { slug: { in: slugs } },
    select: { slug: true },
  });
  const foundSlugs = new Set(foundExercises.map((e) => e.slug));
  const missingSlugs = slugs.filter((s) => !foundSlugs.has(s));
  if (missingSlugs.length > 0) {
    throw new ContentPackError(
      `${source}: references exercises that don't exist in the library: ${missingSlugs.join(", ")}`,
    );
  }

  const goalMetricKeys = program.goals.flatMap((g) => (g.metricKey ? [g.metricKey] : []));
  if (goalMetricKeys.length > 0) {
    const foundMetrics = await prisma.metric.findMany({
      where: { sportId: program.sport, key: { in: goalMetricKeys } },
      select: { key: true },
    });
    const foundKeys = new Set(foundMetrics.map((m) => m.key));
    const missingKeys = goalMetricKeys.filter((k) => !foundKeys.has(k));
    if (missingKeys.length > 0) {
      throw new ContentPackError(
        `${source}: goals reference metrics that don't exist for sport "${program.sport}": ${missingKeys.join(", ")}`,
      );
    }
  }

  const version = (latest?.version ?? 0) + 1;
  const dir = path.join(opts.dataPath, "programs", program.slug);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, `v${version}.json`);
  fs.writeFileSync(filePath, JSON.stringify(content, null, 2) + "\n");

  await prisma.programTemplate.create({
    data: {
      slug: program.slug,
      version,
      sportId: program.sport,
      filePath,
      contentHash: hash,
      name: program.name,
    },
  });

  return { slug: program.slug, action: "imported", version };
}
