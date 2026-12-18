import { statements } from "../evidence.mjs";
import fs from "node:fs";
import { createHash } from "node:crypto";
const [folder, mode] = process.argv.slice(2);
const quotesForMode =
  mode === "focused"
    ? (await import("./v2/evidence.mjs")).statements
    : mode === "final"
      ? (await import("./v3/evidence.mjs")).statements
      : statements;
const { knowledge } = await import(
  mode === "before"
    ? "./before/knowledge.mjs"
    : mode === "focused"
      ? "./v2/knowledge.mjs"
      : mode === "final"
        ? "./v3/knowledge.mjs"
        : "../knowledge.mjs"
);
const raw = JSON.parse(fs.readFileSync(folder + "/lme.json", "utf8"));
const digest = (q) =>
  createHash("sha256")
    .update("kettle-1/" + q.question_id)
    .digest("hex");
const questions = raw.sort((a, b) => digest(a).localeCompare(digest(b)));
const lines = questions.map((q, i) => {
  const vault = Object.fromEntries(
    q.haystack_sessions.map((turns, j) => [
      "Session " + String(j).padStart(4, "0") + ".md",
      [
        q.haystack_dates[j],
        ...turns.map((t) => t.role + ": " + t.content),
      ].join("\n"),
    ]),
  );
  const hits =
    mode === "closed"
      ? []
      : knowledge(vault, {
          now: new Date(q.question_date.slice(0, 10).replaceAll("/", "-")),
        }).search(q.question, 5);
  const contexts = hits.map((h) => {
    const body = vault[h.path],
      start = Math.max(0, h.position - 180);
    if (
      mode === "focused" ||
      ["hybrid", "final", "neural", "release"].includes(mode)
    ) {
      const quotes = quotesForMode(body, q.question);
      if (quotes.length)
        return body.split("\n")[0] + " " + quotes.map((p) => p.text).join("\n");
    }
    return body.split("\n")[0] + " " + body.slice(start, start + 720);
  });
  return { i, date: q.question_date, q: q.question, contexts };
});
fs.writeFileSync(
  folder + "/" + mode + ".jsonl",
  lines.map((x) => JSON.stringify(x)).join("\n"),
);
fs.writeFileSync(
  folder + "/" + mode + ".txt",
  lines
    .slice(0, 40)
    .map((x) => x.i + " " + x.date + " " + x.q + "\n" + x.contexts.join("\n"))
    .join("\n\n"),
);
fs.writeFileSync(
  folder + "/key.json",
  JSON.stringify(
    questions.map((q) => ({
      type: q.question_id.endsWith("_abs") ? "abs" : q.question_type,
      answer: q.answer,
      id: q.question_id,
    })),
  ),
);
