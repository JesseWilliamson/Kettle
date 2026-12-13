export function dateString(pattern: string, date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  const month = date.getMonth() + 1,
    day = date.getDate(),
    hours = date.getHours();
  const parts: Record<string, string> = {
    YYYY: String(date.getFullYear()),
    YY: String(date.getFullYear()).slice(2),
    MMMM: date.toLocaleDateString("en", { month: "long" }),
    MMM: date.toLocaleDateString("en", { month: "short" }),
    MM: pad(month),
    M: String(month),
    DD: pad(day),
    D: String(day),
    ddd: date.toLocaleDateString("en", { weekday: "short" }),
    dddd: date.toLocaleDateString("en", { weekday: "long" }),
    HH: pad(hours),
    hh: pad(hours % 12 || 12),
    mm: pad(date.getMinutes()),
    ss: pad(date.getSeconds()),
    A: hours >= 12 ? "PM" : "AM",
  };
  return pattern.replace(
    /\[[^\]]*\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|hh|mm|ss|A/g,
    (t) => parts[t] || t.slice(1, -1),
  );
}
export function renderTemplate(text: string, name: string, date = new Date()) {
  return text.replace(
    /\{\{(date|time|title)(?::([^}]*))?\}\}/gi,
    (_, kind, pattern) =>
      kind.toLowerCase() === "title"
        ? name
        : dateString(
            pattern || (kind.toLowerCase() === "date" ? "YYYY-MM-DD" : "HH:mm"),
            date,
          ),
  );
}
export function fuzzy(query: string, value: string) {
  const normalize = (t: string) =>
    t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const q = normalize(query.trim()),
    v = normalize(value);
  if (!q) return 0;
  if (v === q) return 10000;
  const exact = v.indexOf(q);
  if (exact !== -1) return 5000 - exact;
  let i = -1,
    score = 0;
  for (const c of q) {
    if (c === " ") continue;
    const j = v.indexOf(c, i + 1);
    if (j < 0) return -Infinity;
    score += j === i + 1 ? 8 : /[\s._/-]/.test(v[j - 1] || "") ? 6 : 0;
    score -= Math.min(20, j - i - 1);
    i = j;
  }
  return score;
}
