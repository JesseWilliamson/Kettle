import fs from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const [folder, mode = "before", which = "both"] = process.argv.slice(2);
const dir =
  mode === "before"
    ? "./before/"
    : mode === "previous"
      ? "./v2/"
      : mode === "final"
        ? "./v3/"
        : "../";
const { knowledge } = await import(dir + "knowledge.mjs");
const { recall } = await import(dir + "memory.mjs");
const get = (name, sha) => {
  const raw = fs.readFileSync(folder + "/" + name + ".json");
  assert.equal(createHash("sha256").update(raw).digest("hex"), sha);
  return JSON.parse(raw.toString());
};
const stats = {};
function check(group, id, gold, fn) {
  const start = performance.now(),
    hits = fn(),
    ms = performance.now() - start;
  const ranks = [...new Set(gold)].map((x) => hits.indexOf(x) + 1);
  assert(ranks.length);
  (stats[group] ??= []).push({ id, ranks, ms: +ms.toFixed(3) });
}
const path = (i) => "Session " + String(i).padStart(4, "0") + ".md";
if (which !== "locomo") {
  const data = get(
    "lme",
    "d6f21ea9d60a0d56f34a05b609c79c88a451d2ae03597821ea3d5a9678c3a442",
  );
  for (const q of data) {
    if (q.question_id.endsWith("_abs")) continue;
    const vault = Object.fromEntries(
      q.haystack_sessions.map((turns, i) => [
        path(i),
        [
          q.haystack_dates[i],
          ...turns.map((t) => t.role + ": " + t.content),
        ].join("\n"),
      ]),
    );
    const gold = q.answer_session_ids.map((id) => {
      const i = q.haystack_session_ids.indexOf(id);
      assert(i >= 0);
      return path(i);
    });
    check("LongMemEval-S", q.question_type + "/" + q.question_id, gold, () =>
      knowledge(vault, {
        now: new Date(q.question_date.slice(0, 10).replaceAll("/", "-")),
      })
        .search(q.question, 10)
        .map((h) => h.path),
    );
  }
  assert.equal(stats["LongMemEval-S"].length, 470);
}
if (which !== "lme") {
  const data = get(
    "locomo",
    "79fa87e90f04081343b8c8debecb80a9a6842b76a7aa537dc9fdf651ea698ff4",
  );
  for (const [i, row] of data.entries()) {
    const records = Object.values(row.conversation)
      .filter(Array.isArray)
      .flat()
      .map((t, j) => ({
        text: t.speaker + ": " + t.text,
        id: t.dia_id,
        created: new Date(j * 1000).toISOString(),
        links: [],
        tags: [],
        kind: "episode",
        author: "agent",
        source: "",
      }));
    const ids = new Set(records.map((r) => r.id));
    for (const [j, q] of row.qa.entries()) {
      if (
        q.category === 5 ||
        !q.evidence.length ||
        !q.evidence.every((x) => ids.has(x))
      )
        continue;
      check("LoCoMo turns", i + "/" + j, q.evidence, () =>
        recall(records, q.question, { limit: 10 }).map((m) => m.id),
      );
    }
  }
}
const pct = (x, n) => +((100 * x) / n).toFixed(2);
function report(rows) {
  const n = rows.length,
    times = rows.map((r) => r.ms).sort((a, b) => a - b);
  const all = (k) =>
    rows.filter((r) => r.ranks.every((x) => x > 0 && x <= k)).length;
  return {
    n,
    all5: all(5),
    pct5: pct(all(5), n),
    all10: all(10),
    hit5: rows.filter((r) => r.ranks.some((x) => x && x <= 5)).length,
    p50: times[Math.floor(n * 0.5)],
    p95: times[Math.floor(n * 0.95)],
  };
}
for (const [group, rows] of Object.entries(stats)) {
  console.log(group, report(rows));
  if (group.startsWith("Long"))
    for (const cat of new Set(rows.map((r) => r.id.split("/")[0])))
      console.log(cat, report(rows.filter((r) => r.id.startsWith(cat))).all5);
}
fs.writeFileSync(
  "bench/" + mode + "-" + which + ".json",
  JSON.stringify(stats),
);
