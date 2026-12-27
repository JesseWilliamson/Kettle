// The year of days above the practice page. Answers come as points in time, and
// a day is a day where the person is now.

export type Day = { /** YYYY-MM-DD */ date: string; count: number };

/** How many answers make a square darker: a short session, a middle one, a long one. */
export const steps = [1, 5, 10, 20] as const;
export const levelOf = (count: number) => steps.filter((s) => count >= s).length;

const WEEKS = 53;
/** The day a point in time falls on, in a time zone; the browser's own without one. */
export function dayIn(zone?: string) {
  const format = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
  return (at: number) => format.format(at);
}
// Days are counted on the calendar alone, where none is 23 or 25 hours long.
const numbered = (date: string) => Date.parse(date + "T00:00Z") / 86_400_000;
const dated = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => numbered(to) - numbered(from);
/** 0 is Sunday. */
const weekday = (n: number) => (((n + 4) % 7) + 7) % 7;

/** The first day of the week where the person is: 1 is Monday, 7 Sunday. */
export function firstWeekday(locale?: string) {
  try {
    const here = new Intl.Locale(locale ?? new Intl.DateTimeFormat().resolvedOptions().locale) as Intl.Locale & { getWeekInfo?(): { firstDay: number }; weekInfo?: { firstDay: number } };
    return (here.getWeekInfo?.() ?? here.weekInfo)?.firstDay ?? 1;
  } catch {
    return 1;
  }
}

/** The last 53 weeks as columns of days, up to today. */
export function calendar(answers: number[], { now, zone, first = 1 }: { now: number; zone?: string; first?: number }) {
  const day = dayIn(zone);
  const counts = new Map<string, number>();
  for (const at of answers) counts.set(day(at), (counts.get(day(at)) ?? 0) + 1);
  const today = numbered(day(now));
  const start = today - ((weekday(today) - (first % 7) + 7) % 7) - (WEEKS - 1) * 7;
  const weeks: Day[][] = [];
  for (let n = start; n <= today; n++) {
    if (!((n - start) % 7)) weeks.push([]);
    const date = dated(n);
    weeks.at(-1)!.push({ date, count: counts.get(date) ?? 0 });
  }
  const days = weeks.flat();
  /** A month is named over its first whole week. */
  const months = weeks.flatMap((week, i) => (i && week[0].date.slice(5, 7) !== weeks[i - 1][0].date.slice(5, 7) ? [{ week: i, month: week[0].date.slice(0, 7) }] : []));
  // The first of them has no name when the next one follows at once.
  if (!months.length || months[0].week > 2) months.unshift({ week: 0, month: weeks[0][0].date.slice(0, 7) });
  return {
    weeks,
    months,
    total: days.reduce((n, d) => n + d.count, 0),
    active: days.filter((d) => d.count).length,
    most: days.reduce((a, b) => (b.count > a.count ? b : a)),
  };
}

/** How many of these points in time fall on each day from today on, days without any left out. */
export function byDay(times: number[], { now, zone }: { now: number; zone?: string }) {
  const day = dayIn(zone);
  const today = day(now);
  const counts = new Map<string, number>();
  for (const at of times) {
    const date = at <= now ? today : day(at);
    counts.set(date, (counts.get(date) ?? 0) + 1);
  }
  return [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({ date, count, away: daysBetween(today, date) }));
}
