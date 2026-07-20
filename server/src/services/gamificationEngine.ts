/**
 * gamificationEngine — XP/level math from xp-curve.json, streak calculation,
 * PR detection, and achievement criteria evaluation (architecture.md §4 + the
 * "Gamification details pinned during M4" resolved decisions).
 *
 * Pure functions (exported for unit tests) do the math; the DB-facing functions
 * below them glue Prisma data into those functions.
 */
import fs from "node:fs";
import path from "node:path";
import { prisma } from "../db/client.js";
import { xpCurveSchema, type XpCurve, type ScoringType } from "../schemas/content.js";
import { sweepMissed, type StoredExerciseResult } from "./workoutService.js";
import { addDays, todayLocalDate, utcToDateString } from "../utils/dates.js";

// ---------------------------------------------------------------- XP curve

/** Launch curve (architecture.md §4, extended to level 10) — fallback if /data has no file. */
export const DEFAULT_XP_CURVE: XpCurve = {
  levels: [
    { level: 1, xpRequired: 0 },
    { level: 2, xpRequired: 150 },
    { level: 3, xpRequired: 350 },
    { level: 4, xpRequired: 600 },
    { level: 5, xpRequired: 900 },
    { level: 6, xpRequired: 1250 },
    { level: 7, xpRequired: 1650 },
    { level: 8, xpRequired: 2100 },
    { level: 9, xpRequired: 2600 },
    { level: 10, xpRequired: 3150 },
  ],
};

/** Reads the seeded, admin-editable copy under DATA_PATH (falls back to the launch curve). */
export function loadXpCurve(dataPath: string): XpCurve {
  const file = path.join(dataPath, "xp-curve.json");
  try {
    return xpCurveSchema.parse(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch {
    return DEFAULT_XP_CURVE;
  }
}

export interface LevelInfo {
  level: number;
  totalXp: number;
  levelFloor: number; // xp where the current level starts
  nextLevelXp: number | null; // xp where the next level starts (null at max level)
  xpIntoLevel: number;
  xpToNextLevel: number | null;
}

export function calculateLevel(totalXp: number, curve: XpCurve = DEFAULT_XP_CURVE): LevelInfo {
  const xp = Math.max(0, totalXp);
  let current = curve.levels[0];
  for (const entry of curve.levels) {
    if (xp >= entry.xpRequired) current = entry;
    else break;
  }
  const next = curve.levels.find((l) => l.level === current.level + 1) ?? null;
  return {
    level: current.level,
    totalXp: xp,
    levelFloor: current.xpRequired,
    nextLevelXp: next?.xpRequired ?? null,
    xpIntoLevel: xp - current.xpRequired,
    xpToNextLevel: next ? next.xpRequired - xp : null,
  };
}

// ------------------------------------------------------------------ streak

export interface DayInstances {
  date: string; // YYYY-MM-DD
  statuses: string[]; // all instance statuses scheduled that day
}

/**
 * Streak = consecutive training days walking back from today.
 * A day counts iff every instance is completed/excused; any missed or skipped
 * breaks it. Rest days (absent from the list) are neutral. Today is neutral
 * while it still has pending instances. (Resolved decision, M4.)
 */
export function calculateStreakFromDays(days: DayInstances[], today: string): number {
  const past = days
    .filter((d) => d.date <= today && d.statuses.length > 0)
    .sort((a, b) => (a.date > b.date ? -1 : 1));

  let streak = 0;
  for (const day of past) {
    const good = day.statuses.every((s) => s === "completed" || s === "excused");
    if (good) {
      streak += 1;
      continue;
    }
    if (day.date === today && day.statuses.some((s) => s === "pending") && !day.statuses.some((s) => s === "missed" || s === "skipped")) {
      continue; // today isn't over — neutral, keep looking back
    }
    break; // missed/skipped (or defensive: stale pending on a past day)
  }
  return streak;
}

export async function calculateStreak(athleteId: string, today: string = todayLocalDate()): Promise<number> {
  await sweepMissed(athleteId, today);
  const instances = await prisma.workoutInstance.findMany({
    where: { assignment: { athleteId } },
    select: { scheduledDate: true, status: true },
  });
  const byDate = new Map<string, string[]>();
  for (const w of instances) {
    const date = utcToDateString(w.scheduledDate);
    byDate.set(date, [...(byDate.get(date) ?? []), w.status]);
  }
  const days = [...byDate.entries()].map(([date, statuses]) => ({ date, statuses }));
  return calculateStreakFromDays(days, today);
}

// -------------------------------------------------------------------- PRs

/** PR-comparable value: measurement -> value, count -> success ratio; others have no record. */
export function extractPrValue(scoringType: ScoringType, value: unknown): number | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (scoringType === "measurement" && typeof v.value === "number") return v.value;
  if (scoringType === "count" && typeof v.successCount === "number" && typeof v.attempts === "number" && v.attempts > 0) {
    return v.successCount / v.attempts;
  }
  return null;
}

export interface PrMeta {
  scoringType: ScoringType;
  higherIsBetter: boolean; // measurement: direction === "higher_is_better"; count: always true
}

export interface PrHit {
  exerciseSlug: string;
  value: number;
  previousBest: number;
}

/**
 * PRs require strictly beating every prior value — the first-ever result is a
 * baseline, not a PR. Only measurement/count participate. (Resolved decision, M4.)
 */
export function detectPRs(
  newEntries: StoredExerciseResult[],
  priorValuesBySlug: Map<string, number[]>,
  metaBySlug: Map<string, PrMeta>,
): PrHit[] {
  const hits: PrHit[] = [];
  for (const entry of newEntries) {
    const meta = metaBySlug.get(entry.exerciseSlug);
    if (!meta || (meta.scoringType !== "measurement" && meta.scoringType !== "count")) continue;
    const value = extractPrValue(meta.scoringType, entry.value);
    if (value === null) continue;
    const prior = priorValuesBySlug.get(entry.exerciseSlug) ?? [];
    if (prior.length === 0) continue; // baseline, not a PR
    const previousBest = meta.higherIsBetter ? Math.max(...prior) : Math.min(...prior);
    const better = meta.higherIsBetter ? value > previousBest : value < previousBest;
    if (better) hits.push({ exerciseSlug: entry.exerciseSlug, value, previousBest });
  }
  return hits;
}

// ------------------------------------------------------------ achievements

export type AchievementCriteria =
  | { type: "streak" | "total_completed" | "pr_count" | "level" | "checkin_streak"; op: string; value: number }
  | { type: "program_completed" }
  | { type: "completed_after_missed" }
  | { type: "scoring_type_variety"; value: string[] };

export interface AthleteStats {
  streak: number;
  totalCompleted: number;
  prCount: number;
  level: number;
  totalXp: number;
  checkinStreak: number;
  scoringTypesLogged: string[];
  programCompleted: boolean;
  completedAfterMissed: boolean;
}

function compare(actual: number, op: string, expected: number): boolean {
  switch (op) {
    case ">=": return actual >= expected;
    case ">": return actual > expected;
    case "==": return actual === expected;
    case "<=": return actual <= expected;
    case "<": return actual < expected;
    default: return false;
  }
}

export function criteriaMet(criteria: AchievementCriteria, stats: AthleteStats): boolean {
  switch (criteria.type) {
    case "streak": return compare(stats.streak, criteria.op, criteria.value);
    case "total_completed": return compare(stats.totalCompleted, criteria.op, criteria.value);
    case "pr_count": return compare(stats.prCount, criteria.op, criteria.value);
    case "level": return compare(stats.level, criteria.op, criteria.value);
    case "checkin_streak": return compare(stats.checkinStreak, criteria.op, criteria.value);
    case "program_completed": return stats.programCompleted;
    case "completed_after_missed": return stats.completedAfterMissed;
    case "scoring_type_variety": return criteria.value.every((t) => stats.scoringTypesLogged.includes(t));
  }
}

/** Consecutive scheduled-workout days (walking back) with ≥1 check-in answered that day. */
export function calculateCheckinStreakFromDays(
  scheduledDays: string[], // dates that had ≥1 instance, any statuses
  answeredDays: Set<string>,
  today: string,
): number {
  const past = [...new Set(scheduledDays.filter((d) => d <= today))].sort().reverse();
  let streak = 0;
  for (const day of past) {
    if (answeredDays.has(day)) {
      streak += 1;
    } else if (day === today) {
      continue; // today isn't over — neutral
    } else {
      break;
    }
  }
  return streak;
}

export async function computeAthleteStats(athleteId: string, dataPath: string, today: string = todayLocalDate()): Promise<AthleteStats> {
  const [results, xpSum, prCount, instances, checkIns] = await Promise.all([
    prisma.workoutResult.findMany({ where: { athleteId }, select: { exerciseResults: true } }),
    prisma.xpEvent.aggregate({ where: { athleteId }, _sum: { amount: true } }),
    prisma.xpEvent.count({ where: { athleteId, reason: "pr" } }),
    prisma.workoutInstance.findMany({
      where: { assignment: { athleteId } },
      select: { scheduledDate: true, status: true, assignmentId: true },
    }),
    prisma.checkInResponse.findMany({ where: { athleteId }, select: { recordedAt: true } }),
  ]);

  const scoringTypes = new Set<string>();
  for (const r of results) {
    for (const entry of JSON.parse(r.exerciseResults) as StoredExerciseResult[]) {
      scoringTypes.add(entry.scoringType);
    }
  }

  const byDate = new Map<string, string[]>();
  const byAssignment = new Map<string, string[]>();
  const completedDates = new Set<string>();
  const missedDates = new Set<string>();
  for (const w of instances) {
    const date = utcToDateString(w.scheduledDate);
    byDate.set(date, [...(byDate.get(date) ?? []), w.status]);
    byAssignment.set(w.assignmentId, [...(byAssignment.get(w.assignmentId) ?? []), w.status]);
    if (w.status === "completed") completedDates.add(date);
    if (w.status === "missed") missedDates.add(date);
  }

  const streak = calculateStreakFromDays(
    [...byDate.entries()].map(([date, statuses]) => ({ date, statuses })),
    today,
  );

  const programCompleted = [...byAssignment.values()].some(
    (statuses) => statuses.length > 0 && statuses.every((s) => s === "completed"),
  );

  const completedAfterMissed = [...missedDates].some((d) => completedDates.has(addDays(d, 1)));

  const answeredDays = new Set([...checkIns].map((c) => todayLocalDate(c.recordedAt)));
  const checkinStreak = calculateCheckinStreakFromDays([...byDate.keys()], answeredDays, today);

  const totalXp = xpSum._sum.amount ?? 0;
  const levelInfo = calculateLevel(totalXp, loadXpCurve(dataPath));

  return {
    streak,
    totalCompleted: results.length,
    prCount,
    level: levelInfo.level,
    totalXp,
    checkinStreak,
    scoringTypesLogged: [...scoringTypes],
    programCompleted,
    completedAfterMissed,
  };
}

export interface EarnedAchievement {
  id: string;
  name: string;
  description: string;
  iconKey: string;
}

/** Idempotent: awards any newly-met achievements, never revokes. Returns the new ones. */
export async function evaluateAchievements(athleteId: string, dataPath: string, today: string = todayLocalDate()): Promise<EarnedAchievement[]> {
  const [definitions, earned] = await Promise.all([
    prisma.achievement.findMany(),
    prisma.athleteAchievement.findMany({ where: { athleteId }, select: { achievementId: true } }),
  ]);
  const earnedIds = new Set(earned.map((e) => e.achievementId));
  const candidates = definitions.filter((d) => !earnedIds.has(d.id));
  if (candidates.length === 0) return [];

  const stats = await computeAthleteStats(athleteId, dataPath, today);
  const newlyEarned: EarnedAchievement[] = [];
  for (const def of candidates) {
    const criteria = JSON.parse(def.criteria) as AchievementCriteria;
    if (criteriaMet(criteria, stats)) {
      await prisma.athleteAchievement.create({ data: { athleteId, achievementId: def.id } });
      newlyEarned.push({ id: def.id, name: def.name, description: def.description, iconKey: def.iconKey });
    }
  }
  return newlyEarned;
}

// ------------------------------------------- completion-time hook (PR + bonus XP)

export const PR_BONUS_XP = 15;
export const STREAK_BONUS_XP = 25;

export interface CompletionGamification {
  prs: PrHit[];
  bonusXp: { reason: string; amount: number }[];
  streak: number;
  newAchievements: EarnedAchievement[];
}

/**
 * Runs after a workout completion is persisted: PR detection vs prior history
 * (this result excluded), streak bonus on multiples of 7, achievement sweep.
 */
export async function applyCompletionGamification(args: {
  athleteId: string;
  resultId: string;
  entries: StoredExerciseResult[];
  dataPath: string;
  today?: string;
}): Promise<CompletionGamification> {
  const { athleteId, resultId, entries, dataPath } = args;
  const today = args.today ?? todayLocalDate();

  // PRs: prior values per slug from every earlier result of this athlete
  const slugs = entries.map((e) => e.exerciseSlug);
  const [priorResults, exercises] = await Promise.all([
    prisma.workoutResult.findMany({
      where: { athleteId, id: { not: resultId } },
      select: { exerciseResults: true },
    }),
    prisma.exercise.findMany({ where: { slug: { in: slugs } } }),
  ]);

  const metaBySlug = new Map<string, PrMeta>();
  for (const e of exercises) {
    const config = JSON.parse(e.scoringConfig) as Record<string, unknown>;
    metaBySlug.set(e.slug, {
      scoringType: e.scoringType as ScoringType,
      higherIsBetter: e.scoringType === "count" ? true : config.direction !== "lower_is_better",
    });
  }

  const priorValuesBySlug = new Map<string, number[]>();
  for (const r of priorResults) {
    for (const entry of JSON.parse(r.exerciseResults) as StoredExerciseResult[]) {
      if (!slugs.includes(entry.exerciseSlug)) continue;
      const meta = metaBySlug.get(entry.exerciseSlug);
      if (!meta) continue;
      const value = extractPrValue(meta.scoringType, entry.value);
      if (value === null) continue;
      priorValuesBySlug.set(entry.exerciseSlug, [...(priorValuesBySlug.get(entry.exerciseSlug) ?? []), value]);
    }
  }

  const prs = detectPRs(entries, priorValuesBySlug, metaBySlug);
  const bonusXp: { reason: string; amount: number }[] = [];
  for (const pr of prs) {
    await prisma.xpEvent.create({ data: { athleteId, amount: PR_BONUS_XP, reason: "pr" } });
    bonusXp.push({ reason: `pr:${pr.exerciseSlug}`, amount: PR_BONUS_XP });
  }

  const streak = await calculateStreak(athleteId, today);
  if (streak > 0 && streak % 7 === 0) {
    // one streak bonus per local calendar day, even with multiple same-day completions
    const recent = await prisma.xpEvent.findMany({
      where: { athleteId, reason: "streak_bonus" },
      orderBy: { createdAt: "desc" },
      take: 1,
    });
    const alreadyToday = recent.length > 0 && todayLocalDate(recent[0].createdAt) === today;
    if (!alreadyToday) {
      await prisma.xpEvent.create({ data: { athleteId, amount: STREAK_BONUS_XP, reason: "streak_bonus" } });
      bonusXp.push({ reason: "streak_bonus", amount: STREAK_BONUS_XP });
    }
  }

  const newAchievements = await evaluateAchievements(athleteId, dataPath, today);
  return { prs, bonusXp, streak, newAchievements };
}

// -------------------------------------------------------------- goal progress

export type MetricInfo = { key: string; label: string; unit: string; direction: string };

export interface GoalProgress {
  key: string;
  label: string;
  kind: "target" | "trend" | "qualitative";
  metric?: MetricInfo;
  targetValue?: number;
  latestValue?: number | null;
  progressPercent?: number | null;
  history?: { value: number; recordedAt: Date }[];
}

/** Three-way goal branching per §4: target -> progress bar data, trend -> history series, qualitative -> label only. */
export function goalProgressFor(
  goal: { key: string; label: string; metricKey?: string; targetValue?: number },
  metric: MetricInfo | null,
  entries: { value: number; recordedAt: Date }[],
): GoalProgress {
  if (!goal.metricKey) {
    return { key: goal.key, label: goal.label, kind: "qualitative" };
  }
  const metricInfo = metric ?? { key: goal.metricKey, label: goal.metricKey, unit: "", direction: "neutral" };
  const sorted = [...entries].sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());
  const latest = sorted.length > 0 ? sorted[sorted.length - 1].value : null;

  if (goal.targetValue === undefined) {
    return { key: goal.key, label: goal.label, kind: "trend", metric: metricInfo, latestValue: latest, history: sorted };
  }

  let progressPercent: number | null = null;
  if (latest !== null) {
    // higher_is_better: latest/target; lower_is_better: target/latest;
    // neutral: closeness from either side (100 exactly at target) — resolved decision 2026-07-14
    const ratio =
      metricInfo.direction === "higher_is_better"
        ? latest / goal.targetValue
        : metricInfo.direction === "lower_is_better"
          ? goal.targetValue / latest
          : Math.min(latest, goal.targetValue) / Math.max(latest, goal.targetValue);
    progressPercent = Math.max(0, Math.min(100, Math.round(ratio * 100)));
  }
  return {
    key: goal.key,
    label: goal.label,
    kind: "target",
    metric: metricInfo,
    targetValue: goal.targetValue,
    latestValue: latest,
    progressPercent,
  };
}

export interface AssignmentGoals {
  assignmentId: string;
  program: { slug: string; version: number; name: string; sportId: string };
  goals: GoalProgress[];
}

export async function goalProgressForAthlete(athleteId: string): Promise<AssignmentGoals[]> {
  const { loadProgramFile } = await import("./workoutService.js");
  const assignments = await prisma.programAssignment.findMany({
    where: { athleteId, status: "active" },
    include: { template: true },
    orderBy: { startDate: "desc" },
  });

  const out: AssignmentGoals[] = [];
  for (const a of assignments) {
    const program = loadProgramFile(a.template.filePath);
    const metricKeys = program.goals.flatMap((g) => (g.metricKey ? [g.metricKey] : []));
    const metrics = metricKeys.length
      ? await prisma.metric.findMany({ where: { sportId: a.template.sportId, key: { in: metricKeys } } })
      : [];
    const metricByKey = new Map(metrics.map((m) => [m.key, m]));
    const entries = metrics.length
      ? await prisma.metricEntry.findMany({
          where: { athleteId, metricId: { in: metrics.map((m) => m.id) } },
          orderBy: { recordedAt: "asc" },
        })
      : [];
    const entriesByMetricId = new Map<string, { value: number; recordedAt: Date }[]>();
    for (const e of entries) {
      entriesByMetricId.set(e.metricId, [...(entriesByMetricId.get(e.metricId) ?? []), { value: e.value, recordedAt: e.recordedAt }]);
    }

    out.push({
      assignmentId: a.id,
      program: { slug: a.template.slug, version: a.template.version, name: a.template.name, sportId: a.template.sportId },
      goals: program.goals.map((g) => {
        const metric = g.metricKey ? (metricByKey.get(g.metricKey) ?? null) : null;
        return goalProgressFor(
          g,
          metric ? { key: metric.key, label: metric.label, unit: metric.unit, direction: metric.direction } : null,
          metric ? (entriesByMetricId.get(metric.id) ?? []) : [],
        );
      }),
    });
  }
  return out;
}
