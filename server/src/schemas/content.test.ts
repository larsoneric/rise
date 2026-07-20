import { describe, expect, it } from "vitest";
import {
  achievementsFileSchema,
  checkInSchema,
  colorThemeSchema,
  exerciseSchema,
  metricCatalogSchema,
  programSchema,
  sportSchema,
  sportThemeSchema,
  xpCurveSchema,
} from "./content.js";

const validExercise = {
  slug: "wall-scoops",
  sport: "baseball",
  name: "Wall Scoops",
  description: "Rotational arm-path drill.",
  instructions: "Stand 2 feet from a wall...",
  scoringType: "reps",
  scoringConfig: { unit: "reps", targetValue: 8 },
  xpValue: 10,
  metricKeys: ["pitch_velocity"],
};

describe("exerciseSchema", () => {
  it("accepts a valid reps exercise", () => {
    expect(exerciseSchema.safeParse(validExercise).success).toBe(true);
  });

  it("rejects a scoringConfig that doesn't match the scoringType", () => {
    const r = exerciseSchema.safeParse({
      ...validExercise,
      scoringType: "count",
      scoringConfig: { unit: "reps" },
    });
    expect(r.success).toBe(false);
  });

  it("rejects metricKeys on a generic (sport-less) exercise", () => {
    const { sport: _sport, ...generic } = validExercise;
    const r = exerciseSchema.safeParse(generic);
    expect(r.success).toBe(false);
  });

  it("accepts a generic exercise without metricKeys and defaults tags to []", () => {
    const { sport: _sport, metricKeys: _mk, ...generic } = validExercise;
    const r = exerciseSchema.safeParse(generic);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.tags).toEqual([]);
  });

  it("validates measurement config direction/unit", () => {
    const r = exerciseSchema.safeParse({
      ...validExercise,
      scoringType: "measurement",
      scoringConfig: { unit: "furlongs", direction: "lower_is_better" },
    });
    expect(r.success).toBe(false);
  });
});

describe("checkInSchema", () => {
  const armSoreness = {
    key: "arm_soreness",
    label: "Any arm soreness today?",
    scoringType: "scale",
    scoringConfig: { min: 0, max: 5, labels: ["None", "", "Mild", "", "Sore", "Painful"] },
    frequency: "on_pitching_days",
    gate: { failWhen: { op: ">=", value: 4 }, onFail: "skip_workout" },
  };

  it("accepts the arm_soreness example from architecture.md", () => {
    expect(checkInSchema.safeParse(armSoreness).success).toBe(true);
  });

  it("accepts a boolean gate (equals) with autoComputed", () => {
    const r = checkInSchema.safeParse({
      key: "pitching_rest_confirm",
      label: "You haven't pitched in the last {days_since_last_pitched} days, right?",
      scoringType: "boolean",
      scoringConfig: { passLabel: "Right", failLabel: "Actually, I did" },
      frequency: "on_pitching_days",
      autoComputed: "days_since_last_pitched",
      gate: { failWhen: { equals: false }, onFail: "skip_workout" },
    });
    expect(r.success).toBe(true);
  });

  it("rejects a malformed frequency", () => {
    expect(checkInSchema.safeParse({ ...armSoreness, frequency: "sometimes" }).success).toBe(false);
  });

  it("rejects a labels array whose length doesn't span min..max", () => {
    const r = checkInSchema.safeParse({
      ...armSoreness,
      scoringConfig: { min: 0, max: 5, labels: ["None", "Painful"] },
    });
    expect(r.success).toBe(false);
  });
});

describe("programSchema", () => {
  const validProgram = {
    slug: "test-program",
    sport: "baseball",
    name: "Test Program",
    description: "A test.",
    durationWeeks: 2,
    daysPerWeek: 2,
    goals: [
      { key: "velocity", label: "Increased velocity", metricKey: "pitch_velocity", targetValue: 55 },
      { key: "mechanics", label: "Better mechanics" },
    ],
    schedule: [
      {
        week: 1,
        days: [
          {
            dayKey: "mon",
            title: "Day 1",
            blocks: [{ label: "Main", exercises: [{ exerciseSlug: "wall-scoops", sets: 3, reps: 8 }] }],
          },
        ],
      },
    ],
  };

  it("accepts a valid program and defaults checkIns to []", () => {
    const r = programSchema.safeParse(validProgram);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.checkIns).toEqual([]);
  });

  it("rejects a goal with targetValue but no metricKey", () => {
    const r = programSchema.safeParse({
      ...validProgram,
      goals: [{ key: "bad", label: "Bad goal", targetValue: 10 }],
    });
    expect(r.success).toBe(false);
  });

  it("rejects schedule weeks beyond durationWeeks", () => {
    const r = programSchema.safeParse({
      ...validProgram,
      schedule: [{ ...validProgram.schedule[0], week: 3 }],
    });
    expect(r.success).toBe(false);
  });

  it("rejects duplicate dayKeys within a week", () => {
    const day = validProgram.schedule[0].days[0];
    const r = programSchema.safeParse({
      ...validProgram,
      schedule: [{ week: 1, days: [day, { ...day, title: "Dup" }] }],
    });
    expect(r.success).toBe(false);
  });

  it("rejects an invalid dayKey", () => {
    const day = { ...validProgram.schedule[0].days[0], dayKey: "monday" };
    const r = programSchema.safeParse({
      ...validProgram,
      schedule: [{ week: 1, days: [day] }],
    });
    expect(r.success).toBe(false);
  });
});

describe("sportSchema", () => {
  it("accepts the baseball example", () => {
    const r = sportSchema.safeParse({
      id: "baseball",
      name: "Baseball",
      sportThemeId: "baseball-theme",
      defaultColorThemeId: "blue",
      checkIns: [
        {
          key: "body_feel",
          label: "How's your body feeling today?",
          scoringType: "scale",
          scoringConfig: { min: 1, max: 5 },
          frequency: "every_workout",
        },
      ],
    });
    expect(r.success).toBe(true);
  });
});

describe("metricCatalogSchema", () => {
  it("accepts all three directions, incl. neutral for height/weight-style metrics", () => {
    const r = metricCatalogSchema.safeParse({
      sport: "baseball",
      metrics: [
        { key: "pitch_velocity", label: "Pitch Velocity", unit: "mph", direction: "higher_is_better" },
        { key: "sixty_yard_dash", label: "60-Yard Dash", unit: "seconds", direction: "lower_is_better" },
        { key: "weight", label: "Weight", unit: "lb", direction: "neutral" },
      ],
    });
    expect(r.success).toBe(true);
  });

  it("rejects a missing or unknown direction (and the retired higherIsBetter field)", () => {
    expect(
      metricCatalogSchema.safeParse({
        sport: "baseball",
        metrics: [{ key: "weight", label: "Weight", unit: "lb" }],
      }).success,
    ).toBe(false);
    expect(
      metricCatalogSchema.safeParse({
        sport: "baseball",
        metrics: [{ key: "weight", label: "Weight", unit: "lb", direction: "sideways" }],
      }).success,
    ).toBe(false);
    expect(
      metricCatalogSchema.safeParse({
        sport: "baseball",
        metrics: [{ key: "weight", label: "Weight", unit: "lb", higherIsBetter: true }],
      }).success,
    ).toBe(false);
  });

  it("rejects duplicate metric keys", () => {
    const m = { key: "weight", label: "Weight", unit: "lb", direction: "neutral" };
    expect(metricCatalogSchema.safeParse({ sport: "baseball", metrics: [m, m] }).success).toBe(false);
  });
});

describe("xpCurveSchema", () => {
  it("accepts the launch curve", () => {
    const r = xpCurveSchema.safeParse({
      levels: [
        { level: 1, xpRequired: 0 },
        { level: 2, xpRequired: 150 },
        { level: 3, xpRequired: 350 },
      ],
    });
    expect(r.success).toBe(true);
  });

  it("rejects non-consecutive levels and non-increasing thresholds", () => {
    expect(
      xpCurveSchema.safeParse({ levels: [{ level: 1, xpRequired: 0 }, { level: 3, xpRequired: 100 }] }).success,
    ).toBe(false);
    expect(
      xpCurveSchema.safeParse({ levels: [{ level: 1, xpRequired: 0 }, { level: 2, xpRequired: 0 }] }).success,
    ).toBe(false);
    expect(
      xpCurveSchema.safeParse({ levels: [{ level: 1, xpRequired: 50 }, { level: 2, xpRequired: 100 }] }).success,
    ).toBe(false);
  });
});

describe("achievementsFileSchema", () => {
  it("accepts each criteria shape from architecture.md", () => {
    const r = achievementsFileSchema.safeParse({
      achievements: [
        { id: "streak-7", name: "On Fire", description: "7-day streak", iconKey: "flame", criteria: { type: "streak", op: ">=", value: 7 } },
        { id: "program-complete", name: "Finisher", description: "Complete a program", iconKey: "checkered-flag", criteria: { type: "program_completed" } },
        { id: "well-rounded", name: "Well-Rounded", description: "Every scoring type", iconKey: "compass", criteria: { type: "scoring_type_variety", value: ["measurement", "reps", "count", "boolean", "scale"] } },
        { id: "bounce-back", name: "Bounce Back", description: "Recover from a miss", iconKey: "shield", criteria: { type: "completed_after_missed" } },
      ],
    });
    expect(r.success).toBe(true);
  });

  it("rejects an unknown criteria type", () => {
    const r = achievementsFileSchema.safeParse({
      achievements: [
        { id: "x", name: "X", description: "X", iconKey: "star", criteria: { type: "made_up" } },
      ],
    });
    expect(r.success).toBe(false);
  });
});

describe("theme schemas", () => {
  it("accepts the sport theme example", () => {
    const r = sportThemeSchema.safeParse({
      id: "baseball-theme",
      displayName: "Baseball",
      terminology: { workout: "Training Session", exercise: "Drill" },
      iconSetKey: "baseball",
    });
    expect(r.success).toBe(true);
  });

  it("accepts a base-color theme, with optional accent", () => {
    expect(colorThemeSchema.safeParse({ id: "blue", displayName: "Blue", baseColor: "#1d4ed8" }).success).toBe(true);
    expect(
      colorThemeSchema.safeParse({ id: "blue", displayName: "Blue", baseColor: "#1d4ed8", accentColor: "#f59e0b" })
        .success,
    ).toBe(true);
  });

  it("rejects a missing or malformed baseColor", () => {
    expect(colorThemeSchema.safeParse({ id: "blue", displayName: "Blue" }).success).toBe(false);
    expect(colorThemeSchema.safeParse({ id: "blue", displayName: "Blue", baseColor: "blue" }).success).toBe(false);
    expect(colorThemeSchema.safeParse({ id: "blue", displayName: "Blue", baseColor: "#12f" }).success).toBe(false);
  });
});
