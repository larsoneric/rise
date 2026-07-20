import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { StoredExerciseResult } from "./workoutService.js";
import {
  calculateCheckinStreakFromDays,
  calculateLevel,
  calculateStreakFromDays,
  criteriaMet,
  DEFAULT_XP_CURVE,
  detectPRs,
  extractPrValue,
  goalProgressFor,
  loadXpCurve,
  type AthleteStats,
  type PrMeta,
} from "./gamificationEngine.js";

// ------------------------------------------------------------- XP curve

describe("calculateLevel — real launch thresholds", () => {
  const cases: [number, number][] = [
    [0, 1],
    [149, 1],
    [150, 2], // boundary: exactly at threshold levels up
    [349, 2],
    [350, 3],
    [599, 3],
    [600, 4],
    [899, 4],
    [900, 5],
    [1249, 5],
    [1250, 6],
    [3149, 9],
    [3150, 10],
    [99999, 10], // beyond max level: stays at max
  ];
  for (const [xp, level] of cases) {
    it(`${xp} XP -> level ${level}`, () => {
      expect(calculateLevel(xp).level).toBe(level);
    });
  }

  it("reports xp into level and to next level", () => {
    const info = calculateLevel(400);
    expect(info).toMatchObject({ level: 3, levelFloor: 350, nextLevelXp: 600, xpIntoLevel: 50, xpToNextLevel: 200 });
  });

  it("caps at max level with null next-level fields", () => {
    const info = calculateLevel(5000);
    expect(info.level).toBe(10);
    expect(info.nextLevelXp).toBeNull();
    expect(info.xpToNextLevel).toBeNull();
  });

  it("clamps negative XP to level 1", () => {
    expect(calculateLevel(-50).level).toBe(1);
  });
});

describe("loadXpCurve", () => {
  it("reads the seeded /data copy and falls back to the launch curve when missing", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rise-curve-"));
    fs.writeFileSync(
      path.join(dir, "xp-curve.json"),
      JSON.stringify({ levels: [{ level: 1, xpRequired: 0 }, { level: 2, xpRequired: 10 }] }),
    );
    expect(calculateLevel(10, loadXpCurve(dir)).level).toBe(2);

    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "rise-curve-empty-"));
    expect(loadXpCurve(empty)).toEqual(DEFAULT_XP_CURVE);
  });
});

// --------------------------------------------------------------- streak

const T = "2026-07-14"; // "today" for streak tests

describe("calculateStreakFromDays — preserve vs break, side by side", () => {
  // The user-flagged pairing: excused-preserves and missed-breaks live in the SAME
  // suite so a fix to one path can't silently break the other.
  it("a streak SURVIVES an excused day", () => {
    const days = [
      { date: "2026-07-11", statuses: ["completed"] },
      { date: "2026-07-12", statuses: ["excused"] },
      { date: "2026-07-13", statuses: ["completed"] },
      { date: "2026-07-14", statuses: ["completed"] },
    ];
    expect(calculateStreakFromDays(days, T)).toBe(4);
  });

  it("a streak BREAKS on a missed day", () => {
    const days = [
      { date: "2026-07-11", statuses: ["completed"] },
      { date: "2026-07-12", statuses: ["missed"] },
      { date: "2026-07-13", statuses: ["completed"] },
      { date: "2026-07-14", statuses: ["completed"] },
    ];
    expect(calculateStreakFromDays(days, T)).toBe(2); // 13th + 14th only
  });

  it("a streak BREAKS on a skipped day (safety skip still interrupts the run)", () => {
    const days = [
      { date: "2026-07-12", statuses: ["completed"] },
      { date: "2026-07-13", statuses: ["skipped"] },
      { date: "2026-07-14", statuses: ["completed"] },
    ];
    expect(calculateStreakFromDays(days, T)).toBe(1);
  });

  it("rest days are neutral — they neither break nor extend", () => {
    const days = [
      { date: "2026-07-09", statuses: ["completed"] },
      { date: "2026-07-10", statuses: ["completed"] },
      // 11th/12th: weekend rest days, no instances
      { date: "2026-07-13", statuses: ["completed"] },
      { date: "2026-07-14", statuses: ["completed"] },
    ];
    expect(calculateStreakFromDays(days, T)).toBe(4);
  });

  it("today with pending instances is neutral (not broken by an unfinished day)", () => {
    const days = [
      { date: "2026-07-12", statuses: ["completed"] },
      { date: "2026-07-13", statuses: ["completed"] },
      { date: "2026-07-14", statuses: ["pending"] },
    ];
    expect(calculateStreakFromDays(days, T)).toBe(2);
  });

  it("today already missed/skipped breaks immediately", () => {
    const days = [
      { date: "2026-07-13", statuses: ["completed"] },
      { date: "2026-07-14", statuses: ["pending", "skipped"] },
    ];
    expect(calculateStreakFromDays(days, T)).toBe(0);
  });

  it("a day with one completed and one missed instance breaks (all instances must resolve well)", () => {
    const days = [
      { date: "2026-07-13", statuses: ["completed", "missed"] },
      { date: "2026-07-14", statuses: ["completed"] },
    ];
    expect(calculateStreakFromDays(days, T)).toBe(1);
  });

  it("empty history -> 0; future days ignored", () => {
    expect(calculateStreakFromDays([], T)).toBe(0);
    expect(calculateStreakFromDays([{ date: "2026-07-20", statuses: ["pending"] }], T)).toBe(0);
  });
});

// ------------------------------------------------------------------ PRs

function entry(slug: string, value: unknown): StoredExerciseResult {
  return { exerciseSlug: slug, scoringType: "measurement", value } as StoredExerciseResult;
}

describe("detectPRs — both directions, explicitly", () => {
  const meta = new Map<string, PrMeta>([
    ["sprint", { scoringType: "measurement", higherIsBetter: false }], // lower_is_better
    ["velocity", { scoringType: "measurement", higherIsBetter: true }],
    ["strikes", { scoringType: "count", higherIsBetter: true }],
    ["squats", { scoringType: "reps", higherIsBetter: true }],
  ]);

  it("a sprint-time PR is the LOWEST value logged", () => {
    const prior = new Map([["sprint", [8.5, 8.2, 8.7]]]);
    const faster = detectPRs([entry("sprint", { value: 8.0 })], prior, meta);
    expect(faster).toEqual([{ exerciseSlug: "sprint", value: 8.0, previousBest: 8.2 }]);

    const slower = detectPRs([entry("sprint", { value: 8.3 })], prior, meta);
    expect(slower).toEqual([]); // 8.3 is HIGHER than best 8.2 — a sign error would call this a PR
  });

  it("a velocity PR is the HIGHEST value logged", () => {
    const prior = new Map([["velocity", [48, 50, 49]]]);
    const harder = detectPRs([entry("velocity", { value: 52 })], prior, meta);
    expect(harder).toEqual([{ exerciseSlug: "velocity", value: 52, previousBest: 50 }]);

    const softer = detectPRs([entry("velocity", { value: 49.5 })], prior, meta);
    expect(softer).toEqual([]);
  });

  it("count PRs use the success ratio, higher is better", () => {
    const prior = new Map([["strikes", [0.75]]]); // 15 of 20
    const better = detectPRs(
      [{ exerciseSlug: "strikes", scoringType: "count", value: { successCount: 18, attempts: 20 } }],
      prior,
      meta,
    );
    expect(better).toHaveLength(1);
    expect(better[0].value).toBeCloseTo(0.9);

    const worse = detectPRs(
      [{ exerciseSlug: "strikes", scoringType: "count", value: { successCount: 14, attempts: 20 } }],
      prior,
      meta,
    );
    expect(worse).toEqual([]);
  });

  it("the first-ever result is a baseline, not a PR", () => {
    expect(detectPRs([entry("sprint", { value: 7.0 })], new Map(), meta)).toEqual([]);
  });

  it("equalling the record is not a PR (strictly better required)", () => {
    const prior = new Map([["velocity", [50]]]);
    expect(detectPRs([entry("velocity", { value: 50 })], prior, meta)).toEqual([]);
  });

  it("reps/boolean/scale types never produce PRs", () => {
    const prior = new Map([["squats", [10]]]);
    const result = detectPRs(
      [{ exerciseSlug: "squats", scoringType: "reps", value: { reps: 20 } }],
      prior,
      meta,
    );
    expect(result).toEqual([]);
  });

  it("extractPrValue handles shapes defensively", () => {
    expect(extractPrValue("measurement", { value: 4.8 })).toBe(4.8);
    expect(extractPrValue("count", { successCount: 9, attempts: 10 })).toBeCloseTo(0.9);
    expect(extractPrValue("count", { successCount: 9, attempts: 0 })).toBeNull();
    expect(extractPrValue("measurement", { reps: 5 })).toBeNull();
    expect(extractPrValue("reps", { reps: 5 })).toBeNull();
  });
});

// --------------------------------------------------------- achievements

const baseStats: AthleteStats = {
  streak: 0,
  totalCompleted: 0,
  prCount: 0,
  level: 1,
  totalXp: 0,
  checkinStreak: 0,
  scoringTypesLogged: [],
  programCompleted: false,
  completedAfterMissed: false,
};

describe("criteriaMet — all 14 criteria shapes", () => {
  it("numeric comparisons: streak / total_completed / pr_count / level / checkin_streak", () => {
    expect(criteriaMet({ type: "streak", op: ">=", value: 3 }, { ...baseStats, streak: 3 })).toBe(true);
    expect(criteriaMet({ type: "streak", op: ">=", value: 3 }, { ...baseStats, streak: 2 })).toBe(false);
    expect(criteriaMet({ type: "total_completed", op: ">=", value: 1 }, { ...baseStats, totalCompleted: 1 })).toBe(true);
    expect(criteriaMet({ type: "pr_count", op: ">=", value: 5 }, { ...baseStats, prCount: 5 })).toBe(true);
    expect(criteriaMet({ type: "level", op: ">=", value: 3 }, { ...baseStats, level: 2 })).toBe(false);
    expect(criteriaMet({ type: "checkin_streak", op: ">=", value: 7 }, { ...baseStats, checkinStreak: 7 })).toBe(true);
  });

  it("well_rounded requires ALL five scoring types — four is not enough", () => {
    const criteria = { type: "scoring_type_variety" as const, value: ["measurement", "reps", "count", "boolean", "scale"] };
    expect(criteriaMet(criteria, { ...baseStats, scoringTypesLogged: ["measurement", "reps", "count", "boolean"] })).toBe(false);
    expect(
      criteriaMet(criteria, { ...baseStats, scoringTypesLogged: ["measurement", "reps", "count", "boolean", "scale"] }),
    ).toBe(true);
  });

  it("program_completed and completed_after_missed pass through the cross-referenced stats", () => {
    expect(criteriaMet({ type: "program_completed" }, { ...baseStats, programCompleted: true })).toBe(true);
    expect(criteriaMet({ type: "program_completed" }, baseStats)).toBe(false);
    expect(criteriaMet({ type: "completed_after_missed" }, { ...baseStats, completedAfterMissed: true })).toBe(true);
    expect(criteriaMet({ type: "completed_after_missed" }, baseStats)).toBe(false);
  });
});

describe("calculateCheckinStreakFromDays", () => {
  const scheduled = ["2026-07-10", "2026-07-11", "2026-07-13", "2026-07-14"];

  it("counts consecutive answered scheduled days, rest days neutral", () => {
    const answered = new Set(["2026-07-10", "2026-07-11", "2026-07-13", "2026-07-14"]);
    expect(calculateCheckinStreakFromDays(scheduled, answered, T)).toBe(4);
  });

  it("an unanswered past scheduled day breaks it", () => {
    const answered = new Set(["2026-07-10", "2026-07-13", "2026-07-14"]);
    expect(calculateCheckinStreakFromDays(scheduled, answered, T)).toBe(2);
  });

  it("today unanswered is neutral, not a break", () => {
    const answered = new Set(["2026-07-11", "2026-07-13"]);
    expect(calculateCheckinStreakFromDays(scheduled, answered, T)).toBe(2);
  });
});

// -------------------------------------------------------- goal progress

describe("goalProgressFor — three-way branching per §4", () => {
  const velocity = { key: "pitch_velocity", label: "Pitch Velocity", unit: "mph", direction: "higher_is_better" };
  const sprint = { key: "sixty_yard_dash", label: "60-Yard Dash", unit: "seconds", direction: "lower_is_better" };
  const weight = { key: "weight", label: "Weight", unit: "lb", direction: "neutral" };
  const at = (value: number, day: number) => ({ value, recordedAt: new Date(Date.UTC(2026, 6, day)) });

  it("metricKey + targetValue -> target kind with progress percent (higher is better)", () => {
    const g = goalProgressFor(
      { key: "velocity", label: "Increased velocity", metricKey: "pitch_velocity", targetValue: 55 },
      velocity,
      [at(48, 1), at(50, 8)],
    );
    expect(g.kind).toBe("target");
    expect(g.latestValue).toBe(50);
    expect(g.progressPercent).toBe(91); // 50/55
  });

  it("lower-is-better target math: sprint progress = target/latest, 100 when met", () => {
    const partway = goalProgressFor(
      { key: "speed", label: "Faster 60", metricKey: "sixty_yard_dash", targetValue: 8.5 },
      sprint,
      [at(9.0, 5)],
    );
    expect(partway.progressPercent).toBe(94); // 8.5/9.0

    const met = goalProgressFor(
      { key: "speed", label: "Faster 60", metricKey: "sixty_yard_dash", targetValue: 8.5 },
      sprint,
      [at(8.3, 6)],
    );
    expect(met.progressPercent).toBe(100); // clamped
  });

  it("neutral target math: closeness from EITHER side, 100 exactly at target", () => {
    const below = goalProgressFor({ key: "w", label: "Game weight", metricKey: "weight", targetValue: 100 }, weight, [at(90, 5)]);
    expect(below.progressPercent).toBe(90); // 90/100

    const above = goalProgressFor({ key: "w", label: "Game weight", metricKey: "weight", targetValue: 100 }, weight, [at(110, 5)]);
    expect(above.progressPercent).toBe(91); // 100/110 — overshooting isn't "more than done"

    const exact = goalProgressFor({ key: "w", label: "Game weight", metricKey: "weight", targetValue: 100 }, weight, [at(100, 5)]);
    expect(exact.progressPercent).toBe(100);
  });

  it("metricKey only -> trend kind with the full history series, chronological", () => {
    const g = goalProgressFor(
      { key: "velo_trend", label: "Velocity trend", metricKey: "pitch_velocity" },
      velocity,
      [at(50, 8), at(48, 1)],
    );
    expect(g.kind).toBe("trend");
    expect(g.history!.map((h) => h.value)).toEqual([48, 50]); // sorted by recordedAt
    expect(g.progressPercent).toBeUndefined();
  });

  it("no metricKey -> qualitative label only", () => {
    const g = goalProgressFor({ key: "mechanics", label: "Better mechanics" }, null, []);
    expect(g).toEqual({ key: "mechanics", label: "Better mechanics", kind: "qualitative" });
  });

  it("target goal with no entries yet -> null latest and progress", () => {
    const g = goalProgressFor(
      { key: "velocity", label: "Increased velocity", metricKey: "pitch_velocity", targetValue: 55 },
      velocity,
      [],
    );
    expect(g.latestValue).toBeNull();
    expect(g.progressPercent).toBeNull();
  });
});
