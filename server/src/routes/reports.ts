/**
 * Admin reports (architecture.md §6): read/aggregate over the real models.
 * Transparency is the point — excused days, edited results, and skipped
 * workouts are surfaced DISTINCTLY, never lumped into one "incomplete" number.
 * Streaks come from gamificationEngine (single source of truth, no inline
 * reimplementation of streak rules here).
 */
import type { FastifyInstance } from "fastify";
import { prisma } from "../db/client.js";
import { calculateStreak } from "../services/gamificationEngine.js";
import { resolveInstanceDay, sweepMissed } from "../services/workoutService.js";
import { dateStringToUtc, todayLocalDate, utcToDateString } from "../utils/dates.js";

export default async function reportRoutes(app: FastifyInstance): Promise<void> {
  // ---- per athlete, per program: status counts + excused/edit transparency ----
  app.get("/api/reports/completion", async () => {
    const athletes = await prisma.athlete.findMany({ orderBy: { createdAt: "asc" } });
    const report = [];

    for (const athlete of athletes) {
      await sweepMissed(athlete.id);
      const streak = await calculateStreak(athlete.id); // engine, not a re-derivation

      const assignments = await prisma.programAssignment.findMany({
        where: { athleteId: athlete.id },
        include: {
          template: true,
          workoutInstances: {
            include: { result: { include: { _count: { select: { editLog: true } } } } },
          },
        },
        orderBy: { startDate: "desc" },
      });

      report.push({
        athlete: { id: athlete.id, name: athlete.name },
        streak,
        assignments: assignments.map((a) => {
          const counts: Record<string, number> = { pending: 0, completed: 0, missed: 0, excused: 0, skipped: 0 };
          let editedResults = 0;
          let totalEdits = 0;
          for (const w of a.workoutInstances) {
            counts[w.status] = (counts[w.status] ?? 0) + 1;
            const edits = w.result?._count.editLog ?? 0;
            if (edits > 0) editedResults += 1;
            totalEdits += edits;
          }
          const total = a.workoutInstances.length;
          return {
            assignmentId: a.id,
            status: a.status,
            startDate: utcToDateString(a.startDate),
            program: { slug: a.template.slug, version: a.template.version, name: a.template.name, sportId: a.template.sportId },
            counts: { ...counts, total },
            completionPercent: total > 0 ? Math.round((counts.completed / total) * 100) : 0,
            excusedDays: counts.excused, // explicit, parent-facing (honor-system visibility)
            skippedDays: counts.skipped, // system-initiated safety skips, distinct from excused
            editedResults, // results the kid corrected at least once
            totalEdits,
          };
        }),
      });
    }
    return report;
  });

  // ---- per athlete, per subscribed metric: history summary ----
  app.get("/api/reports/metrics-summary", async () => {
    const athletes = await prisma.athlete.findMany({ orderBy: { createdAt: "asc" } });
    const report = [];

    for (const athlete of athletes) {
      const subs = await prisma.athleteMetricSubscription.findMany({
        where: { athleteId: athlete.id },
        include: {
          metric: {
            include: { entries: { where: { athleteId: athlete.id }, orderBy: { recordedAt: "asc" } } },
          },
        },
      });

      report.push({
        athlete: { id: athlete.id, name: athlete.name },
        metrics: subs.map((s) => {
          const entries = s.metric.entries;
          const values = entries.map((e) => e.value);
          const latest = entries.length > 0 ? entries[entries.length - 1] : null;
          const first = entries.length > 0 ? entries[0] : null;
          // neutral metrics (height/weight) have no "best" — tracked, not scored
          const best =
            values.length === 0 || s.metric.direction === "neutral"
              ? null
              : s.metric.direction === "higher_is_better"
                ? Math.max(...values)
                : Math.min(...values);
          return {
            key: s.metric.key,
            label: s.metric.label,
            unit: s.metric.unit,
            direction: s.metric.direction,
            entryCount: entries.length,
            latest: latest ? { value: latest.value, recordedAt: latest.recordedAt } : null,
            best,
            change: latest && first ? Number((latest.value - first.value).toFixed(2)) : null,
          };
        }),
      });
    }
    return report;
  });

  // ---- today's completion status for the dashboard (multi-assignment, like child /today) ----
  app.get("/api/reports/today", async () => {
    const today = todayLocalDate();
    const athletes = await prisma.athlete.findMany({ orderBy: { createdAt: "asc" } });
    const report = [];

    for (const athlete of athletes) {
      await sweepMissed(athlete.id, today);
      const instances = await prisma.workoutInstance.findMany({
        where: { scheduledDate: dateStringToUtc(today), assignment: { athleteId: athlete.id, status: "active" } },
        include: { assignment: { include: { template: true } } },
        orderBy: { id: "asc" },
      });

      const workouts = [];
      for (const w of instances) {
        const day = await resolveInstanceDay(w);
        workouts.push({
          instanceId: w.id,
          program: { slug: w.assignment.template.slug, name: w.assignment.template.name },
          title: day.title,
          status: w.status,
          skipCheckInKey: w.skipCheckInKey,
        });
      }

      report.push({
        athlete: { id: athlete.id, name: athlete.name },
        restDay: workouts.length === 0,
        completed: workouts.filter((w) => w.status === "completed").length,
        total: workouts.length,
        workouts, // one entry PER active assignment scheduled today — never collapsed to one
      });
    }
    return { date: today, athletes: report };
  });
}
