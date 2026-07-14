/**
 * Content-pack validation suite (architecture.md §9): loads every file under the
 * real content-packs/ tree through the real Zod schemas plus reference-resolution
 * checks. CI coverage for content authoring, not just code.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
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
} from "../src/schemas/content.js";

const packsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "content-packs");

function readJson(file: string): unknown {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function listJson(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => path.join(dir, f));
}

function sportDirs(): string[] {
  return fs
    .readdirSync(packsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(packsRoot, d.name, "sport.json")))
    .map((d) => path.join(packsRoot, d.name));
}

interface LoadedSportPack {
  dir: string;
  sport: ReturnType<typeof sportSchema.parse>;
  metricKeys: Set<string>;
  exercises: ExerciseDefinition[];
  programs: ReturnType<typeof programSchema.parse>[];
}

function loadSportPack(dir: string): LoadedSportPack {
  const sport = sportSchema.parse(readJson(path.join(dir, "sport.json")));

  const metricsFile = path.join(dir, "metrics.json");
  const metricKeys = new Set<string>();
  if (fs.existsSync(metricsFile)) {
    const catalog = metricCatalogSchema.parse(readJson(metricsFile));
    expect(catalog.sport, `${metricsFile}: sport must match folder sport id`).toBe(sport.id);
    for (const m of catalog.metrics) metricKeys.add(m.key);
  }

  const exercises: ExerciseDefinition[] = [];
  for (const file of listJson(path.join(dir, "exercises"))) {
    const parsed = exerciseFileSchema.parse(readJson(file));
    exercises.push(...(Array.isArray(parsed) ? parsed : [parsed]));
  }

  const programs = listJson(path.join(dir, "programs")).map((file) => programSchema.parse(readJson(file)));

  return { dir, sport, metricKeys, exercises, programs };
}

describe("content-packs tree", () => {
  const packs = sportDirs().map(loadSportPack);

  it("has at least one sport pack (baseball)", () => {
    expect(packs.map((p) => p.sport.id)).toContain("baseball");
  });

  const themeSportFiles = listJson(path.join(packsRoot, "themes", "sport"));
  const themeColorFiles = listJson(path.join(packsRoot, "themes", "color"));
  const sportThemeIds = new Set<string>();
  const colorThemeIds = new Set<string>();

  it("validates every theme file, with id matching its filename", () => {
    for (const file of themeSportFiles) {
      const theme = sportThemeSchema.parse(readJson(file));
      expect(theme.id, file).toBe(path.basename(file, ".json"));
      sportThemeIds.add(theme.id);
    }
    for (const file of themeColorFiles) {
      const theme = colorThemeSchema.parse(readJson(file));
      expect(theme.id, file).toBe(path.basename(file, ".json"));
      colorThemeIds.add(theme.id);
    }
    expect(colorThemeIds).toEqual(new Set(["blue", "green", "red", "pink"]));
  });

  it("validates xp-curve.json and achievements.json when present (authored in M4)", () => {
    const xp = path.join(packsRoot, "xp-curve.json");
    if (fs.existsSync(xp)) xpCurveSchema.parse(readJson(xp));
    const ach = path.join(packsRoot, "achievements.json");
    if (fs.existsSync(ach)) achievementsFileSchema.parse(readJson(ach));
  });

  for (const pack of packs) {
    describe(`sport pack: ${pack.sport.id}`, () => {
      it("resolves sportThemeId and defaultColorThemeId against theme files", () => {
        expect(sportThemeIds.has(pack.sport.sportThemeId), `missing theme ${pack.sport.sportThemeId}`).toBe(true);
        expect(colorThemeIds.has(pack.sport.defaultColorThemeId)).toBe(true);
      });

      it("has unique exercise slugs across all exercise files", () => {
        const slugs = pack.exercises.map((e) => e.slug);
        expect(new Set(slugs).size).toBe(slugs.length);
      });

      it("only links exercises to metrics that exist in metrics.json", () => {
        for (const e of pack.exercises) {
          for (const key of e.metricKeys) {
            expect(pack.metricKeys.has(key), `${e.slug} links unknown metric "${key}"`).toBe(true);
          }
        }
      });

      it("exercises declaring a sport declare this sport", () => {
        for (const e of pack.exercises) {
          if (e.sport !== undefined) expect(e.sport, e.slug).toBe(pack.sport.id);
        }
      });

      for (const program of pack.programs) {
        describe(`program: ${program.slug}`, () => {
          const exerciseSlugs = new Set(pack.exercises.map((e) => e.slug));

          it("belongs to this sport", () => {
            expect(program.sport).toBe(pack.sport.id);
          });

          it("references only exercises that exist in the pack", () => {
            const missing = new Set<string>();
            for (const week of program.schedule) {
              for (const day of week.days) {
                for (const block of day.blocks) {
                  for (const e of block.exercises) {
                    if (!exerciseSlugs.has(e.exerciseSlug)) missing.add(e.exerciseSlug);
                  }
                }
              }
            }
            expect([...missing], "orphaned exerciseSlug references").toEqual([]);
          });

          it("links goals only to metrics that exist", () => {
            for (const g of program.goals) {
              if (g.metricKey) {
                expect(pack.metricKeys.has(g.metricKey), `goal ${g.key} -> unknown metric ${g.metricKey}`).toBe(true);
              }
            }
          });

          it("only uses on_<tag>_days frequencies whose tag exists on some exercise", () => {
            const allTags = new Set(pack.exercises.flatMap((e) => e.tags));
            for (const c of [...program.checkIns, ...pack.sport.checkIns]) {
              const m = /^on_([a-z0-9_]+)_days$/.exec(c.frequency);
              if (m) {
                expect(allTags.has(m[1]), `check-in ${c.key} frequency tag "${m[1]}" not on any exercise`).toBe(true);
              }
            }
          });

          it("check-in keys don't collide between sport and program scopes", () => {
            const sportKeys = new Set(pack.sport.checkIns.map((c) => c.key));
            for (const c of program.checkIns) {
              expect(sportKeys.has(c.key), `program check-in ${c.key} shadows a sport check-in`).toBe(false);
            }
          });
        });
      }
    });
  }

  describe("11u-pitcher-1b program content requirements", () => {
    const baseball = packs.find((p) => p.sport.id === "baseball")!;
    const program = baseball.programs.find((p) => p.slug === "11u-pitcher-1b")!;

    it("is a full 6-week, 5-day/week schedule", () => {
      expect(program.durationWeeks).toBe(6);
      expect(program.daysPerWeek).toBe(5);
      expect(program.schedule).toHaveLength(6);
      for (const week of program.schedule) expect(week.days).toHaveLength(5);
    });

    it("has velocity and command goals linked to metrics with targets", () => {
      const velocity = program.goals.find((g) => g.key === "velocity");
      const command = program.goals.find((g) => g.key === "command");
      expect(velocity?.metricKey).toBe("pitch_velocity");
      expect(velocity?.targetValue).toBe(55);
      expect(command?.metricKey).toBe("strike_percentage");
      expect(command?.targetValue).toBe(65);
      expect(program.goals.filter((g) => !g.metricKey)).toHaveLength(4); // qualitative goals
    });

    it("schedules catch-play as a normal exercise", () => {
      const slugs = program.schedule.flatMap((w) =>
        w.days.flatMap((d) => d.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseSlug))),
      );
      expect(slugs).toContain("catch-play");
    });

    it("defines the arm_soreness and pitching_rest_confirm gates", () => {
      const soreness = program.checkIns.find((c) => c.key === "arm_soreness");
      const restConfirm = program.checkIns.find((c) => c.key === "pitching_rest_confirm");
      expect(soreness?.gate).toEqual({ failWhen: { op: ">=", value: 4 }, onFail: "skip_workout" });
      expect(restConfirm?.gate).toEqual({ failWhen: { equals: false }, onFail: "skip_workout" });
      expect(restConfirm?.autoComputed).toBe("days_since_last_pitched");
      expect(restConfirm?.label).toContain("{days_since_last_pitched}");
    });

    it("covers all five scoring types across its scheduled exercises", () => {
      const bySlug = new Map(baseball.exercises.map((e) => [e.slug, e]));
      const used = new Set(
        program.schedule
          .flatMap((w) => w.days.flatMap((d) => d.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseSlug))))
          .map((slug) => bySlug.get(slug)!.scoringType),
      );
      expect(used).toEqual(new Set(["measurement", "reps", "count", "boolean", "scale"]));
    });

    it("every week has at least one pitching-tagged day (so on_pitching_days check-ins fire)", () => {
      const bySlug = new Map(baseball.exercises.map((e) => [e.slug, e]));
      for (const week of program.schedule) {
        const hasPitchingDay = week.days.some((d) =>
          d.blocks.some((b) => b.exercises.some((e) => bySlug.get(e.exerciseSlug)!.tags.includes("pitching"))),
        );
        expect(hasPitchingDay, `week ${week.week} has no pitching-tagged day`).toBe(true);
      }
    });
  });
});
