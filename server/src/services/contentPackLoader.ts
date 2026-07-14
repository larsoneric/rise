/**
 * contentPackLoader — walks CONTENT_PACKS_PATH on startup, validates every file
 * against its Zod schema, then reconciles into the DB and /data (architecture.md §10).
 *
 * Failure semantics (resolved decision 2026-07-14): validate everything first; if any
 * file is invalid, throw with aggregated per-file errors and apply NOTHING. The caller
 * (server startup) logs the failure and keeps serving previously-imported content.
 *
 * Seeding semantics: sports/themes/xp-curve are copied to /data only when the
 * destination file doesn't exist (admin edits in /data win). Programs always write a
 * new immutable /data/programs/<slug>/v<n>.json per imported version.
 */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { prisma } from "../db/client.js";
import {
  achievementsFileSchema,
  colorThemeSchema,
  exerciseFileSchema,
  metricCatalogSchema,
  programSchema,
  sportSchema,
  sportThemeSchema,
  xpCurveSchema,
  type ExerciseDefinition,
  type MetricCatalog,
  type ProgramDefinition,
  type SportDefinition,
} from "../schemas/content.js";
import { collectExerciseSlugs, ContentPackError, importProgram } from "./programImporter.js";

export class ContentPackSyncError extends Error {
  constructor(public readonly problems: string[]) {
    super(`content-pack sync rejected — nothing was applied:\n  - ${problems.join("\n  - ")}`);
  }
}

interface MinimalLog {
  info: (obj: unknown, msg?: string) => void;
}

export interface SyncOptions {
  contentPacksPath: string;
  dataPath: string;
  log?: MinimalLog;
}

export interface SyncSummary {
  programs: { imported: { slug: string; version: number }[]; unchanged: string[] };
  exercises: { created: string[]; updated: string[]; unchanged: string[] };
  metrics: { created: string[]; updated: string[]; unchanged: string[] };
  achievementsUpserted: number;
  seededFiles: string[];
}

interface LoadedPack {
  dir: string;
  sportFile: string;
  sport: SportDefinition;
  metrics: MetricCatalog | null;
  exercises: { file: string; exercise: ExerciseDefinition }[];
  programs: { file: string; program: ProgramDefinition }[];
}

function listJsonFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => path.join(dir, f))
    .sort();
}

function parseFile<T>(file: string, schema: z.ZodType<T>, problems: string[]): T | null {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    problems.push(`${file}: invalid JSON — ${(err as Error).message}`);
    return null;
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    for (const issue of result.error.issues) {
      const at = issue.path.length > 0 ? ` at ${issue.path.join(".")}` : "";
      problems.push(`${file}${at}: ${issue.message}`);
    }
    return null;
  }
  return result.data;
}

export async function syncContentPacks(opts: SyncOptions): Promise<SyncSummary> {
  const { contentPacksPath, dataPath, log } = opts;
  const problems: string[] = [];

  if (!fs.existsSync(contentPacksPath)) {
    throw new ContentPackSyncError([`content-packs path does not exist: ${contentPacksPath}`]);
  }

  // ---------- Phase 1: read + validate everything ----------

  const packs: LoadedPack[] = [];
  for (const entry of fs.readdirSync(contentPacksPath, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(contentPacksPath, entry.name);
    const sportFile = path.join(dir, "sport.json");
    if (!fs.existsSync(sportFile)) continue; // not a sport pack (e.g. themes/)

    const sport = parseFile(sportFile, sportSchema, problems);
    if (!sport) continue;

    const metricsFile = path.join(dir, "metrics.json");
    let metrics: MetricCatalog | null = null;
    if (fs.existsSync(metricsFile)) {
      metrics = parseFile(metricsFile, metricCatalogSchema, problems);
      if (metrics && metrics.sport !== sport.id) {
        problems.push(`${metricsFile}: sport "${metrics.sport}" doesn't match pack sport "${sport.id}"`);
      }
    }

    const exercises: LoadedPack["exercises"] = [];
    for (const file of listJsonFiles(path.join(dir, "exercises"))) {
      const parsed = parseFile(file, exerciseFileSchema, problems);
      if (!parsed) continue;
      for (const exercise of Array.isArray(parsed) ? parsed : [parsed]) {
        if (exercise.sport !== undefined && exercise.sport !== sport.id) {
          problems.push(`${file}: exercise "${exercise.slug}" declares sport "${exercise.sport}", expected "${sport.id}"`);
        }
        exercises.push({ file, exercise });
      }
    }

    const programs: LoadedPack["programs"] = [];
    for (const file of listJsonFiles(path.join(dir, "programs"))) {
      const program = parseFile(file, programSchema, problems);
      if (!program) continue;
      if (program.sport !== sport.id) {
        problems.push(`${file}: program sport "${program.sport}" doesn't match pack sport "${sport.id}"`);
      }
      programs.push({ file, program });
    }

    packs.push({ dir, sportFile, sport, metrics, exercises, programs });
  }

  const themeFiles: { file: string; kind: "sport" | "color"; id: string }[] = [];
  for (const file of listJsonFiles(path.join(contentPacksPath, "themes", "sport"))) {
    const theme = parseFile(file, sportThemeSchema, problems);
    if (theme) themeFiles.push({ file, kind: "sport", id: theme.id });
  }
  for (const file of listJsonFiles(path.join(contentPacksPath, "themes", "color"))) {
    const theme = parseFile(file, colorThemeSchema, problems);
    if (theme) themeFiles.push({ file, kind: "color", id: theme.id });
  }

  const xpCurveFile = path.join(contentPacksPath, "xp-curve.json");
  const hasXpCurve = fs.existsSync(xpCurveFile) && parseFile(xpCurveFile, xpCurveSchema, problems) !== null;

  const achievementsFile = path.join(contentPacksPath, "achievements.json");
  const achievements = fs.existsSync(achievementsFile)
    ? parseFile(achievementsFile, achievementsFileSchema, problems)
    : null;

  // Cross-reference checks against pack content + already-imported DB rows, so the
  // apply phase can't fail halfway through on an orphaned reference.
  for (const pack of packs) {
    const packMetricKeys = new Set(pack.metrics?.metrics.map((m) => m.key) ?? []);
    const dbMetrics = await prisma.metric.findMany({ where: { sportId: pack.sport.id }, select: { key: true } });
    for (const m of dbMetrics) packMetricKeys.add(m.key);

    for (const { file, exercise } of pack.exercises) {
      for (const key of exercise.metricKeys) {
        if (!packMetricKeys.has(key)) {
          problems.push(`${file}: exercise "${exercise.slug}" links unknown metric "${key}"`);
        }
      }
    }

    const knownSlugs = new Set(pack.exercises.map((e) => e.exercise.slug));
    const dbExercises = await prisma.exercise.findMany({ select: { slug: true } });
    for (const e of dbExercises) knownSlugs.add(e.slug);
    for (const { file, program } of pack.programs) {
      const missing = collectExerciseSlugs(program).filter((s) => !knownSlugs.has(s));
      if (missing.length > 0) {
        problems.push(`${file}: program "${program.slug}" references unknown exercises: ${missing.join(", ")}`);
      }
      for (const goal of program.goals) {
        if (goal.metricKey && !packMetricKeys.has(goal.metricKey)) {
          problems.push(`${file}: goal "${goal.key}" references unknown metric "${goal.metricKey}"`);
        }
      }
    }
  }

  if (problems.length > 0) {
    throw new ContentPackSyncError(problems);
  }

  // ---------- Phase 2: apply ----------

  const summary: SyncSummary = {
    programs: { imported: [], unchanged: [] },
    exercises: { created: [], updated: [], unchanged: [] },
    metrics: { created: [], updated: [], unchanged: [] },
    achievementsUpserted: 0,
    seededFiles: [],
  };

  for (const pack of packs) {
    // Metrics before exercises (links resolve against them), exercises before programs.
    if (pack.metrics) {
      for (const m of pack.metrics.metrics) {
        const data = {
          label: m.label,
          unit: m.unit,
          higherIsBetter: m.higherIsBetter,
          description: m.description ?? null,
        };
        const existing = await prisma.metric.findUnique({
          where: { sportId_key: { sportId: pack.sport.id, key: m.key } },
        });
        if (!existing) {
          await prisma.metric.create({ data: { sportId: pack.sport.id, key: m.key, ...data } });
          summary.metrics.created.push(m.key);
        } else if (
          existing.label !== data.label ||
          existing.unit !== data.unit ||
          existing.higherIsBetter !== data.higherIsBetter ||
          existing.description !== data.description
        ) {
          await prisma.metric.update({ where: { id: existing.id }, data });
          summary.metrics.updated.push(m.key);
        } else {
          summary.metrics.unchanged.push(m.key);
        }
      }
    }

    for (const { exercise } of pack.exercises) {
      const data = {
        sportId: exercise.sport ?? null,
        name: exercise.name,
        description: exercise.description,
        instructions: exercise.instructions,
        scoringType: exercise.scoringType,
        scoringConfig: JSON.stringify(exercise.scoringConfig),
        xpValue: exercise.xpValue,
        tags: exercise.tags.length > 0 ? JSON.stringify(exercise.tags) : null,
        mediaUrl: exercise.mediaUrl ?? null,
      };
      const wantedMetrics =
        exercise.metricKeys.length > 0
          ? await prisma.metric.findMany({
              where: { sportId: exercise.sport, key: { in: exercise.metricKeys } },
              select: { id: true },
            })
          : [];
      const wantedMetricIds = new Set(wantedMetrics.map((m) => m.id));

      const existing = await prisma.exercise.findUnique({
        where: { slug: exercise.slug },
        include: { metricLinks: true },
      });

      if (!existing) {
        await prisma.exercise.create({
          data: {
            slug: exercise.slug,
            ...data,
            metricLinks: { create: [...wantedMetricIds].map((metricId) => ({ metricId })) },
          },
        });
        summary.exercises.created.push(exercise.slug);
        continue;
      }

      const existingMetricIds = new Set(existing.metricLinks.map((l) => l.metricId));
      const fieldsEqual = (Object.keys(data) as (keyof typeof data)[]).every((k) => existing[k] === data[k]);
      const linksEqual =
        existingMetricIds.size === wantedMetricIds.size && [...wantedMetricIds].every((id) => existingMetricIds.has(id));

      if (fieldsEqual && linksEqual) {
        summary.exercises.unchanged.push(exercise.slug);
        continue;
      }

      await prisma.exercise.update({ where: { id: existing.id }, data });
      if (!linksEqual) {
        await prisma.exerciseMetric.deleteMany({ where: { exerciseId: existing.id } });
        await prisma.exerciseMetric.createMany({
          data: [...wantedMetricIds].map((metricId) => ({ exerciseId: existing.id, metricId })),
        });
      }
      summary.exercises.updated.push(exercise.slug);
    }

    for (const { file, program } of pack.programs) {
      const result = await importProgram(program, { dataPath, sourceFile: file });
      if (result.action === "imported") {
        summary.programs.imported.push({ slug: result.slug, version: result.version });
        log?.info({ slug: result.slug, version: result.version }, "program imported");
      } else {
        summary.programs.unchanged.push(result.slug);
      }
    }

    // Seed-if-missing: /data/sports/<id>.json
    const sportDest = path.join(dataPath, "sports", `${pack.sport.id}.json`);
    if (!fs.existsSync(sportDest)) {
      fs.mkdirSync(path.dirname(sportDest), { recursive: true });
      fs.copyFileSync(pack.sportFile, sportDest);
      summary.seededFiles.push(sportDest);
    }
  }

  for (const { file, kind, id } of themeFiles) {
    const dest = path.join(dataPath, "themes", kind, `${id}.json`);
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(file, dest);
      summary.seededFiles.push(dest);
    }
  }

  if (hasXpCurve) {
    const dest = path.join(dataPath, "xp-curve.json");
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(xpCurveFile, dest);
      summary.seededFiles.push(dest);
    }
  }

  if (achievements) {
    for (const a of achievements.achievements) {
      const data = {
        name: a.name,
        description: a.description,
        iconKey: a.iconKey,
        criteria: JSON.stringify(a.criteria),
      };
      await prisma.achievement.upsert({
        where: { id: a.id },
        create: { id: a.id, ...data },
        update: data,
      });
    }
    summary.achievementsUpserted = achievements.achievements.length;
  }

  log?.info(
    {
      programsImported: summary.programs.imported,
      programsUnchanged: summary.programs.unchanged.length,
      exercises: {
        created: summary.exercises.created.length,
        updated: summary.exercises.updated.length,
        unchanged: summary.exercises.unchanged.length,
      },
      metrics: {
        created: summary.metrics.created.length,
        updated: summary.metrics.updated.length,
        unchanged: summary.metrics.unchanged.length,
      },
      seededFiles: summary.seededFiles.length,
      achievementsUpserted: summary.achievementsUpserted,
    },
    "content-pack sync complete",
  );

  return summary;
}

export { ContentPackError };
