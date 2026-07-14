/**
 * scheduleGenerator — turns a program's schedule + an assignment startDate into
 * concrete dated workout entries (architecture.md §3 + M3 resolved decisions).
 *
 * Week/date mapping: dayKeys are literal weekdays; week N = the Nth Monday-start
 * calendar week counting from the week containing startDate. Week-1 days that fall
 * before startDate are not materialized.
 *
 * Pure date math — no DB, no clock — so it's directly unit-testable.
 */
import { DAY_KEYS, type ProgramDefinition } from "../schemas/content.js";
import { addDays, isoDayOfWeek, mondayOfWeek } from "../utils/dates.js";

export interface GeneratedWorkout {
  scheduledDate: string; // YYYY-MM-DD
  weekNumber: number;
  dayKey: string;
}

export function generateSchedule(program: ProgramDefinition, startDate: string): GeneratedWorkout[] {
  const week1Monday = mondayOfWeek(startDate);
  const workouts: GeneratedWorkout[] = [];

  for (const week of program.schedule) {
    const weekMonday = addDays(week1Monday, (week.week - 1) * 7);
    for (const day of week.days) {
      const offset = DAY_KEYS.indexOf(day.dayKey);
      const scheduledDate = addDays(weekMonday, offset);
      if (scheduledDate < startDate) continue; // mid-week start: skip already-past week-1 days
      workouts.push({ scheduledDate, weekNumber: week.week, dayKey: day.dayKey });
    }
  }

  workouts.sort((a, b) => (a.scheduledDate < b.scheduledDate ? -1 : a.scheduledDate > b.scheduledDate ? 1 : 0));
  return workouts;
}

/** ISO weekday index helper re-exported for callers that need it. */
export { isoDayOfWeek };
