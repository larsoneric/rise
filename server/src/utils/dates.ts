/**
 * Date-only helpers (architecture.md M3 resolved decisions):
 * - Calendar dates are "YYYY-MM-DD" strings.
 * - scheduledDate is stored as UTC midnight of the household-local calendar date.
 * - "Today" is resolved from the TZ env var, never from raw timestamps.
 */

/** "YYYY-MM-DD" -> Date at UTC midnight (the canonical stored form). */
export function dateStringToUtc(date: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`not a YYYY-MM-DD date: "${date}"`);
  }
  const d = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) throw new Error(`invalid date: "${date}"`);
  return d;
}

/** Date at UTC midnight -> "YYYY-MM-DD". */
export function utcToDateString(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Add n calendar days to a "YYYY-MM-DD" string. */
export function addDays(date: string, n: number): string {
  const d = dateStringToUtc(date);
  d.setUTCDate(d.getUTCDate() + n);
  return utcToDateString(d);
}

/** ISO day-of-week for a date string: 0 = Monday ... 6 = Sunday. */
export function isoDayOfWeek(date: string): number {
  return (dateStringToUtc(date).getUTCDay() + 6) % 7;
}

/** The Monday of the week containing the given date. */
export function mondayOfWeek(date: string): string {
  return addDays(date, -isoDayOfWeek(date));
}

/** Today's calendar date in the household timezone (TZ env var, else system). */
export function todayLocalDate(now: Date = new Date()): string {
  const tz = process.env.TZ || undefined;
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, dateStyle: "short" }).format(now);
}
