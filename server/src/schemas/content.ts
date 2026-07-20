/**
 * Zod schemas for all content-pack JSON (architecture.md §4).
 * These validate files on import (contentPackLoader) and admin CRUD payloads,
 * and double as the TypeScript types for content throughout the server.
 */
import { z } from "zod";

export const slugSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/, "must be kebab-case (lowercase letters, digits, hyphens)");

export const keySchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]*$/, "must be snake_case (lowercase letters, digits, underscores)");

// ---------- Scoring configs (§4 Scoring Types) ----------

export const measurementConfigSchema = z
  .strictObject({
    unit: z.enum(["seconds", "feet", "meters", "mph", "lb", "days"]),
    direction: z.enum(["lower_is_better", "higher_is_better"]),
    targetValue: z.number().optional(),
  });

export const repsConfigSchema = z.strictObject({
  unit: z.literal("reps"),
  targetValue: z.number().int().positive().optional(),
});

export const countConfigSchema = z.strictObject({
  targetAttempts: z.number().int().positive(),
  label: z.string().min(1).optional(),
});

export const booleanConfigSchema = z.strictObject({
  passLabel: z.string().min(1).optional(),
  failLabel: z.string().min(1).optional(),
});

export const scaleConfigSchema = z
  .strictObject({
    min: z.number().int(),
    max: z.number().int(),
    labels: z.array(z.string()).optional(),
  })
  .refine((c) => c.max > c.min, { message: "scale max must be greater than min" })
  .refine((c) => !c.labels || c.labels.length === c.max - c.min + 1, {
    message: "labels array must have exactly (max - min + 1) entries",
  });

export const SCORING_TYPES = ["measurement", "reps", "count", "boolean", "scale"] as const;
export type ScoringType = (typeof SCORING_TYPES)[number];

// ---------- Check-ins (§3/§4 — file-defined, sport- or program-scoped) ----------

const gateSchema = z.strictObject({
  failWhen: z.union([
    z.strictObject({
      op: z.enum([">=", "<=", ">", "<", "=="]),
      value: z.number(),
    }),
    z.strictObject({ equals: z.boolean() }),
  ]),
  onFail: z.literal("skip_workout"),
});

// frequency: "every_workout" or "on_<tag>_days" (e.g. "on_pitching_days" — days whose
// workout contains an exercise tagged "pitching"). See resolved decision 2026-07-14.
export const checkInFrequencySchema = z.union([
  z.literal("every_workout"),
  z.string().regex(/^on_[a-z0-9_]+_days$/, 'must be "every_workout" or "on_<tag>_days"'),
]);

const checkInBase = {
  key: keySchema,
  label: z.string().min(1),
  frequency: checkInFrequencySchema,
  autoComputed: keySchema.optional(),
  gate: gateSchema.optional(),
};

// Check-ins support scale / boolean / measurement (§3 CheckInResponse comment).
export const checkInSchema = z.discriminatedUnion("scoringType", [
  z.strictObject({ ...checkInBase, scoringType: z.literal("scale"), scoringConfig: scaleConfigSchema }),
  z.strictObject({ ...checkInBase, scoringType: z.literal("boolean"), scoringConfig: booleanConfigSchema }),
  z.strictObject({ ...checkInBase, scoringType: z.literal("measurement"), scoringConfig: measurementConfigSchema }),
]);
export type CheckInDefinition = z.infer<typeof checkInSchema>;

// ---------- Sport definition ----------

export const sportSchema = z.strictObject({
  id: slugSchema,
  name: z.string().min(1),
  sportThemeId: slugSchema,
  defaultColorThemeId: slugSchema,
  checkIns: z.array(checkInSchema).default([]),
});
export type SportDefinition = z.infer<typeof sportSchema>;

// ---------- Exercise (library entry) ----------

const exerciseBase = {
  slug: slugSchema,
  // absent = generic/cross-sport (DB sportId null)
  sport: slugSchema.optional(),
  name: z.string().min(1),
  description: z.string().min(1),
  instructions: z.string().min(1),
  xpValue: z.number().int().min(0),
  tags: z.array(keySchema).default([]),
  metricKeys: z.array(keySchema).default([]),
  mediaUrl: z.string().optional(),
};

export const exerciseSchema = z
  .discriminatedUnion("scoringType", [
    z.strictObject({ ...exerciseBase, scoringType: z.literal("measurement"), scoringConfig: measurementConfigSchema }),
    z.strictObject({ ...exerciseBase, scoringType: z.literal("reps"), scoringConfig: repsConfigSchema }),
    z.strictObject({ ...exerciseBase, scoringType: z.literal("count"), scoringConfig: countConfigSchema }),
    z.strictObject({ ...exerciseBase, scoringType: z.literal("boolean"), scoringConfig: booleanConfigSchema }),
    z.strictObject({ ...exerciseBase, scoringType: z.literal("scale"), scoringConfig: scaleConfigSchema }),
  ])
  .refine((e) => e.metricKeys.length === 0 || e.sport !== undefined, {
    message: "metricKeys require a sport (metrics are per-sport; generic exercises can't link them)",
  });
export type ExerciseDefinition = z.infer<typeof exerciseSchema>;

/** An exercise file may hold a single exercise or an array (importable in bulk). */
export const exerciseFileSchema = z.union([exerciseSchema, z.array(exerciseSchema).min(1)]);

// ---------- Program template ----------

export const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

export const scoringOverrideSchema = z.strictObject({
  targetValue: z.number().optional(),
  targetAttempts: z.number().int().positive().optional(),
});

export const scheduleExerciseSchema = z.strictObject({
  exerciseSlug: slugSchema,
  sets: z.number().int().positive().optional(),
  reps: z.number().int().positive().optional(),
  xpOverride: z.number().int().min(0).nullable().optional(),
  scoringOverride: scoringOverrideSchema.optional(),
});

export const scheduleDaySchema = z.strictObject({
  dayKey: z.enum(DAY_KEYS),
  title: z.string().min(1),
  estimatedMinutes: z.number().int().positive().optional(),
  blocks: z
    .array(
      z.strictObject({
        label: z.string().min(1),
        exercises: z.array(scheduleExerciseSchema).min(1),
      }),
    )
    .min(1),
});

export const scheduleWeekSchema = z
  .strictObject({
    week: z.number().int().positive(),
    days: z.array(scheduleDaySchema).min(1),
  })
  .refine((w) => new Set(w.days.map((d) => d.dayKey)).size === w.days.length, {
    message: "duplicate dayKey within a week",
  });

export const goalSchema = z
  .strictObject({
    key: keySchema,
    label: z.string().min(1),
    metricKey: keySchema.optional(),
    targetValue: z.number().optional(),
  })
  .refine((g) => g.targetValue === undefined || g.metricKey !== undefined, {
    message: "targetValue requires metricKey",
  });

export const programSchema = z
  .strictObject({
    slug: slugSchema,
    // Ignored by the importer — the DB assigns versions from content-hash history
    // (resolved decision 2026-07-14). Accepted so hand-authored files may carry it.
    version: z.number().int().positive().optional(),
    sport: slugSchema,
    name: z.string().min(1),
    description: z.string().min(1),
    durationWeeks: z.number().int().positive(),
    daysPerWeek: z.number().int().min(1).max(7),
    goals: z.array(goalSchema).default([]),
    schedule: z.array(scheduleWeekSchema).min(1),
    checkIns: z.array(checkInSchema).default([]),
    scoringNotes: z.string().optional(),
  })
  .superRefine((p, ctx) => {
    const weeks = p.schedule.map((w) => w.week);
    if (new Set(weeks).size !== weeks.length) {
      ctx.addIssue({ code: "custom", message: "duplicate week numbers in schedule" });
    }
    for (const w of weeks) {
      if (w > p.durationWeeks) {
        ctx.addIssue({ code: "custom", message: `schedule week ${w} exceeds durationWeeks ${p.durationWeeks}` });
      }
    }
    const goalKeys = p.goals.map((g) => g.key);
    if (new Set(goalKeys).size !== goalKeys.length) {
      ctx.addIssue({ code: "custom", message: "duplicate goal keys" });
    }
    const checkInKeys = p.checkIns.map((c) => c.key);
    if (new Set(checkInKeys).size !== checkInKeys.length) {
      ctx.addIssue({ code: "custom", message: "duplicate check-in keys" });
    }
  });
export type ProgramDefinition = z.infer<typeof programSchema>;

// ---------- Metric catalog ----------

export const METRIC_DIRECTIONS = ["higher_is_better", "lower_is_better", "neutral"] as const;
export type MetricDirection = (typeof METRIC_DIRECTIONS)[number];

export const metricSchema = z.strictObject({
  key: keySchema,
  label: z.string().min(1),
  unit: z.string().min(1),
  // "neutral" = tracked without a better/worse (height, weight) — resolved decision 2026-07-14
  direction: z.enum(METRIC_DIRECTIONS),
  description: z.string().optional(),
});

export const metricCatalogSchema = z
  .strictObject({
    sport: slugSchema,
    metrics: z.array(metricSchema).min(1),
  })
  .refine((c) => new Set(c.metrics.map((m) => m.key)).size === c.metrics.length, {
    message: "duplicate metric keys",
  });
export type MetricCatalog = z.infer<typeof metricCatalogSchema>;

// ---------- XP curve ----------

export const xpCurveSchema = z
  .strictObject({
    levels: z
      .array(
        z.strictObject({
          level: z.number().int().positive(),
          xpRequired: z.number().int().min(0),
        }),
      )
      .min(2),
  })
  .superRefine((c, ctx) => {
    c.levels.forEach((entry, i) => {
      if (entry.level !== i + 1) {
        ctx.addIssue({ code: "custom", message: `levels must be consecutive from 1 (index ${i} has level ${entry.level})` });
      }
      if (i > 0 && entry.xpRequired <= c.levels[i - 1].xpRequired) {
        ctx.addIssue({ code: "custom", message: `xpRequired must strictly increase (level ${entry.level})` });
      }
    });
    if (c.levels[0] && c.levels[0].xpRequired !== 0) {
      ctx.addIssue({ code: "custom", message: "level 1 must require 0 XP" });
    }
  });
export type XpCurve = z.infer<typeof xpCurveSchema>;

// ---------- Achievements ----------

const comparisonOpSchema = z.enum([">=", "<=", ">", "<", "=="]);

export const achievementCriteriaSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.enum(["streak", "total_completed", "pr_count", "level", "checkin_streak"]),
    op: comparisonOpSchema,
    value: z.number().int().positive(),
  }),
  z.strictObject({ type: z.literal("program_completed") }),
  z.strictObject({ type: z.literal("completed_after_missed") }),
  z.strictObject({
    type: z.literal("scoring_type_variety"),
    value: z.array(z.enum(SCORING_TYPES)).min(1),
  }),
]);

export const achievementSchema = z.strictObject({
  id: slugSchema,
  name: z.string().min(1),
  description: z.string().min(1),
  iconKey: keySchema.or(slugSchema),
  criteria: achievementCriteriaSchema,
});

export const achievementsFileSchema = z
  .strictObject({
    achievements: z.array(achievementSchema).min(1),
  })
  .refine((f) => new Set(f.achievements.map((a) => a.id)).size === f.achievements.length, {
    message: "duplicate achievement ids",
  });
export type AchievementsFile = z.infer<typeof achievementsFileSchema>;

// ---------- Themes ----------

export const sportThemeSchema = z.strictObject({
  id: slugSchema,
  displayName: z.string().min(1),
  terminology: z.record(z.string(), z.string()),
  iconSetKey: slugSchema,
});
export type SportTheme = z.infer<typeof sportThemeSchema>;

const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, "must be a 6-digit hex color like #1d4ed8");

// A color theme is a single base color; the web app expands it into a 10-shade
// Mantine palette with @mantine/colors-generator (resolved decision 2026-07-14).
export const colorThemeSchema = z.strictObject({
  id: slugSchema,
  displayName: z.string().min(1),
  baseColor: hexColorSchema,
  accentColor: hexColorSchema.optional(),
});
export type ColorTheme = z.infer<typeof colorThemeSchema>;
