import neighbours from "../../neighbours.mjs";
import { termsOf } from "./ranking.mjs";
let vectors;
function lexicon() {
  if (!vectors) {
    vectors = new Map();
    for (const line of neighbours.split("\n")) {
      const [word, ...near] = line.split(" ");
      vectors.set(word, near);
    }
  }
  return vectors;
}
const equivalents = [
  "automobile auto car vehicle",
  "vacation holiday getaway",
  "physician doctor gp",
  "bike bicycle",
  "hike hiking trekking",
  "salary pay wages",
  "workout exercise fitness",
  "travel trip journey",
  "film movie cinema",
  "residence home house",
  "employer workplace company",
  "colour color",
  "purchase buy bought",
  "laptop notebook computer",
  "concert gig",
  "programming coding software",
  "vet veterinarian",
  "flight flying airfare",
  "food cuisine meal",
  "uni university college",
  "deadline due",
  "dog puppy canine",
  "cat kitten feline",
];
function expansions(terms) {
  const near = new Map();
  for (const w of terms) {
    if (
      /^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december)$/.test(
        w,
      )
    )
      continue;
    if (!/^[a-z]{3,}$/.test(w)) continue;
    for (const t of lexicon().get(w) || [])
      if (!terms.includes(t)) near.set(t, Math.max(near.get(t) || 0, 0.45));
    for (const group of equivalents) {
      const parts = group.split(" ");
      if (parts.includes(w))
        for (const t of parts) if (!terms.includes(t)) near.set(t, 1);
    }
  }
  return near;
}
const datePart = /\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?=\b|[Tt]\d)/;
export function day(text) {
  const m = datePart.exec(text);
  if (!m) return "";
  const date = [m[1], m[2].padStart(2, "0"), m[3].padStart(2, "0")].join("-");
  const d = new Date(date + "T00:00:00Z");
  return Number.isFinite(+d) && d.toISOString().startsWith(date) ? date : "";
}
export function timeQuery(query, now = new Date()) {
  const q = query.toLowerCase();
  const date = day(q);
  const asOf =
    date && /\bas (?:of|at)\s+\d/.test(q) ? date + "T23:59:59.999Z" : undefined;
  const order = /\b(earliest|oldest|first ever|chronological|timeline)\b/.test(
    q,
  )
    ? 1
    : /\b(latest|newest|most recent|recently)\b/.test(q)
      ? -1
      : 0;
  let since = "",
    until = "";
  if (date) {
    if (/\b(before|until|as of|as at)\s+\d/.test(q)) until = date;
    else if (/\b(after|since|from)\s+\d/.test(q)) since = date;
    else since = until = date;
  } else if (
    /\b(yesterday|today|last week|this week|last month|this month)\b/.test(q)
  ) {
    const d = new Date(now),
      shift = /\blast\b/.test(q) ? 1 : 0;
    d.setUTCHours(0, 0, 0, 0);
    if (/\bmonth\b/.test(q)) d.setUTCMonth(d.getUTCMonth() - shift, 1);
    else if (/\bweek\b/.test(q))
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - shift * 7);
    else if (q.includes("yesterday")) d.setUTCDate(d.getUTCDate() - 1);
    since = d.toISOString().slice(0, 10);
    if (/\bmonth\b/.test(q)) d.setUTCMonth(d.getUTCMonth() + 1, 0);
    else if (/\bweek\b/.test(q)) d.setUTCDate(d.getUTCDate() + 6);
    until = d.toISOString().slice(0, 10);
  }
  if (date && /\bbefore\s+\d/.test(q))
    until = new Date(Date.parse(date) - 86400000).toISOString().slice(0, 10);
  if (date && /\bafter\s+\d/.test(q))
    since = new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10);
  return {
    asOf,
    since,
    until,
    order,
    timeline: /\b(timeline|chronological)\b/.test(q),
    relative: !date && !!since,
  };
}
export function plan(query, now) {
  const q = query.toLowerCase();
  const personal =
    /\b(recommend\w*|suggest\w*|prefer\w*|for me|my tastes?|my favou?rite|should i)\b/.test(
      q,
    );
  const time = timeQuery(q, now);
  const topic = q
    .replace(
      /\b(?:as of |as at |before |after |until |since |on |from )?\d{4}[-/]\d{1,2}[-/]\d{1,2}\b|\b(?:yesterday|today|last week|this week|last month|this month|timeline|earliest|oldest|latest|newest|most recent|current|chronological)\b/g,
      " ",
    )
    .trim();
  const terms = termsOf(topic || q);
  const near = expansions(terms);
  const pattern = near.size
    ? new RegExp("\\b(?:" + [...near.keys()].join("|") + ")\\b", "g")
    : null;
  return {
    personal,
    time,
    dateOnly: !topic && !!(time.order || time.since || time.until),
    topic: topic || q,
    terms,
    near,
    pattern,
  };
}
export function similar(text, query) {
  const { pattern, near } = query;
  if (!pattern) return { value: 0, at: 0 };
  let value = 0,
    at = 0;
  pattern.lastIndex = 0;
  let m;
  while ((m = pattern.exec(text))) {
    const strength = near.get(m[0]);
    if (strength > value) {
      value = strength;
      at = m.index;
    }
    if (value === 1) break;
  }
  return { value, at };
}
// Second-stage ranking. Exact identity outranks word-vector neighbours.
// Only redistribute lexical scores within the eligible candidate set.
export function rerank(rows, query) {
  const { personal, time } = query;
  const dates = [];
  for (const r of rows) {
    if (r.exact || !r.score) continue;
    if (time.since || time.until || time.order) {
      r.date = day(r.date || "") || day(r.text);
      if (
        r.date &&
        ((time.since && r.date < time.since) ||
          (time.until && r.date > time.until))
      )
        r.score *= time.relative ? 0.98 : 0;
      else if (r.date) {
        dates.push(r.date);
        if (time.since || time.until) r.score *= time.relative ? 1.12 : 1.6;
      }
    }
    if (personal && r.score > 0) {
      const evidence = r.text.slice(
        Math.max(0, r.position - 420),
        r.position + 720,
      );
      if (
        r.preference ||
        /\b(?:i |my |we )(?:really |absolutely |always |usually |never )?(?:like|love|prefer|enjoy|hate|avoid|dislike|favou?rite|allerg\w*|can't stand)\b/i.test(
          evidence,
        )
      )
        r.score *= 1.55;
    }
  }
  if (time.order && dates.length) {
    const seq = [...new Set(dates)].sort();
    if (time.order < 0) seq.reverse();
    const order = new Map(seq.map((d, i) => [d, 1 + 0.22 / (i + 1)]));
    for (const r of rows) if (r.date) r.score *= order.get(r.date) || 1;
  }
  return rows
    .filter((r) => r.score > 0)
    .sort(
      (a, b) =>
        Number(!!b.exact) - Number(!!a.exact) ||
        (time.timeline
          ? Number(!!b.date) - Number(!!a.date) ||
            time.order * (a.date || "").localeCompare(b.date || "")
          : 0) ||
        b.score - a.score ||
        a.tie.localeCompare(b.tie),
    );
}
