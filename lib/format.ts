const day = 86400000;
const timeOnly = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const longDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
/** "3:41 PM" today, "Yesterday", "Dec 12", or "Dec 12, 2025". */
export function when(iso: string) {
  const t = new Date(iso);
  if (isNaN(+t)) return "";
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (+t >= midnight) return timeOnly.format(t);
  if (+t >= midnight - day) return "Yesterday";
  return t.getFullYear() === now.getFullYear() ? shortDate.format(t) : longDate.format(t);
}
/** The same with the time: "3:41 PM" today, else "Dec 12, 3:41 PM". */
export function moment(iso: string) {
  const t = new Date(iso);
  if (isNaN(+t)) return "";
  const now = new Date();
  if (t.toDateString() === now.toDateString()) return timeOnly.format(t);
  return (t.getFullYear() === now.getFullYear() ? shortDate : longDate).format(t) + ", " + timeOnly.format(t);
}
const inFull = new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "short" });
export const wholeDate = (iso: string) => (isNaN(Date.parse(iso)) ? "" : inFull.format(new Date(iso)));
export const plural = (n: number, one: string, many = one + "s") =>
  n.toLocaleString() + " " + (n === 1 ? one : many);
const span = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
/** "today", "yesterday", "3 days ago", "2 months ago". */
export function ago(iso: string) {
  const then = new Date(iso);
  const midnight = (t: Date) => new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
  const days = Math.max(0, Math.round((midnight(new Date()) - midnight(then)) / day));
  return days < 14
    ? span.format(-days, "day")
    : days < 60
      ? span.format(-Math.round(days / 7), "week")
      : days < 700
        ? span.format(-Math.round(days / 30.4), "month")
        : span.format(-Math.round(days / 365), "year");
}
