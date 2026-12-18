import { createEmptyCard, fsrs, type Card } from "ts-fsrs";
import { parse } from "yaml";
export type Rule = {
  tag: string;
  target: number;
  max: number;
  retry: number;
  style: string;
  manual?: boolean;
};
export const styles = ["Recall", "Explain", "Coding", "Two-way vocabulary"];
export const defaults: Rule[] = [
  { tag: "leetcode", target: 90, max: 60, retry: 10, style: "Coding" },
  { tag: "vocab", target: 95, max: 90, retry: 5, style: "Two-way vocabulary" },
  { tag: "", target: 90, max: 365, retry: 10, style: "Recall" },
];
export type Item = {
  id: string;
  path: string;
  question: string;
  answer: string;
  rule: Rule;
};
export type Grade = 1 | 2 | 3 | 4;
export type Progress = {
  card: Card;
  before?: Card;
  grade: Grade;
  hits: number;
  attempts: number;
  params: string;
};
export type Book = { rules: Rule[]; progress: Record<string, Progress> };
export const clean = (s: string) => s.trim().replace(/^#/, "").toLowerCase();
export function cards(v: Record<string, string>, rules: Rule[]) {
  const list: Item[] = [];
  for (const [path, src] of Object.entries(v)) {
    if (!/\.md$/i.test(path)) continue;
    const fm = src.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    let fields: any = {};
    if (fm)
      try {
        fields = parse(fm[1], { maxAliasCount: 0 }) || {};
      } catch {
        continue;
      }
    fields = Object.fromEntries(
      Object.entries(fields).map(([k, v]) => [k.toLowerCase(), v]),
    );
    if (fields.study === false) continue;
    const body = src.slice(fm?.[0].length || 0).trim();
    const plain = body.replace(
      /^(?:```|~~~)[^\n]*\n[\s\S]*?^(?:```|~~~).*$/gm,
      "",
    );
    const text = plain.replace(/`[^`\n]*`/g, "");
    const tags = [
      ...[fields.tags || []]
        .flat()
        .filter((t) => typeof t === "string")
        .flatMap((t) => t.split(/[, ]+/)),
      ...Array.from(
        text.matchAll(/(?:^|\s)#([\p{L}\p{M}\d_/-]+)/gu),
        (m) => m[1],
      ),
    ].map(clean);
    const rule =
      rules.find(
        (r) =>
          r.tag && tags.some((t) => t === r.tag || t.startsWith(r.tag + "/")),
      ) || rules[rules.length - 1];
    const pairs: string[][] = [];
    if (
      typeof fields.question === "string" &&
      typeof fields.answer === "string"
    )
      pairs.push([fields.question, fields.answer]);
    for (const line of plain.split("\n")) {
      const m = line.match(/^\s*(?:[-*] )?(.+?)\s+::\s+(.+?)\s*$/);
      if (m)
        pairs.push([m[1], m[2].replace(/(?:\s+#[\p{L}\p{M}\d_/-]+)+$/gu, "")]);
    }
    const title =
      body.match(/^# (.+)$/m)?.[1]?.trim() ||
      path.split("/").pop()!.slice(0, -3);
    if (!pairs.length && rule.tag && !rule.manual) {
      const content = body
        .replace(/^# [^\n]+\n?/, "")
        .replace(/(?:^|\s)#[\p{L}\p{M}\d_/-]+/gu, " ")
        .trim();
      if (content) pairs.push([title, content]);
    }
    const seen = new Set<string>();
    for (const [a, b] of pairs) {
      const q = a.trim(),
        ans = b.trim();
      if (!q || !ans || seen.has(q)) continue;
      seen.add(q);
      const add = (question: string, answer: string, dir: number) =>
        list.push({
          path,
          id: JSON.stringify([path, q, dir]),
          question,
          answer,
          rule,
        });
      add(q, ans, 0);
      if (rule.style === styles[3] && q !== ans) add(ans, q, 1);
    }
  }
  return list;
}
const engines = new Map<string, ReturnType<typeof fsrs>>();
function engine(r: Rule) {
  const key = parameters(r);
  if (!engines.has(key))
    engines.set(
      key,
      fsrs({
        request_retention: r.target / 100,
        maximum_interval: r.max,
        enable_fuzz: false,
        learning_steps: [(r.retry + "m") as `${number}m`],
        relearning_steps: [(r.retry + "m") as `${number}m`],
      }),
    );
  return engines.get(key)!;
}
const parameters = (r: Rule) => [r.target, r.max, r.retry].join("/");
// FSRS may separate adjacent grades by a day, even at the configured ceiling.
function schedule(previous: Card | undefined, r: Rule, at: Date, grade: Grade) {
  const next = engine(r).next(previous || createEmptyCard(at), at, grade).card;
  const ceiling = at.getTime() + 86400000 * r.max;
  if (+next.due > ceiling)
    return { ...next, due: new Date(ceiling), scheduled_days: r.max };
  return next;
}
function scheduledCard(p: Progress, r: Rule) {
  return p.params === parameters(r)
    ? p.card
    : schedule(p.before, r, new Date(p.card.last_review!), p.grade);
}
export function due(p: Progress | undefined, r: Rule) {
  return p ? +new Date(scheduledCard(p, r).due) : 0;
}
export function rate(
  p: Progress | undefined,
  r: Rule,
  grade: Grade,
  now = new Date(),
): Progress {
  const before = p ? scheduledCard(p, r) : undefined;
  return {
    card: schedule(before, r, now, grade),
    before,
    grade,
    params: parameters(r),
    hits: (p?.hits || 0) + Number(!!p && grade > 1),
    attempts: (p?.attempts || 0) + Number(!!p),
  };
}
