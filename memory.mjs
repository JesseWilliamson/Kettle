import { refineMemory } from "./dense.mjs";
import { plan, rerank } from "./relevance.mjs";
import { termsOf, root, weight } from "./ranking.mjs";
// Append-only memory events shared by Learnbetter and the stdio MCP server.
export const kinds = ["fact", "decision", "preference", "task", "episode"];
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fold = (s) => s.normalize("NFC").trim().toLowerCase();
const norm = (s) => fold(s).replace(/\s+/g, " ");
export const pathFor = (m) => "Agent memory/" + m.id + ".md";
export const memoryPath = (p) => /^agent memory\//i.test(p);
function str(value, size, required = false) {
  if (
    typeof value !== "string" ||
    value.length > size ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value) ||
    (required && !value.trim())
  )
    throw Error(
      "Expected " +
        (required ? "nonempty " : "") +
        "text up to " +
        size +
        " characters.",
    );
  return value.trim().replace(/\r\n?/g, "\n");
}
function date(v) {
  if (
    typeof v !== "string" ||
    !/^\d{4}-\d\d-\d\dT/.test(v) ||
    !Number.isFinite(Date.parse(v))
  )
    throw Error("Use an ISO date and time.");
  return new Date(v).toISOString();
}
function fields(input) {
  const kind = input.kind ?? "fact";
  if (![...kinds, "forget"].includes(kind)) throw Error("Unknown memory type.");
  const tags = input.tags ?? [],
    links = input.links ?? [];
  if (
    !Array.isArray(tags) ||
    !Array.isArray(links) ||
    tags.length > 24 ||
    links.length > 16
  )
    throw Error("Use up to 24 tags and 16 note links.");
  const out = {
    text: str(input.text ?? "", 4000, kind !== "forget"),
    kind,
    source: str(input.source ?? "", 300),
    tags: [
      ...new Set(tags.map((t) => fold(str(t, 80, true)).replace(/^#/, ""))),
    ],
    links: [...new Set(links.map((t) => str(t, 300, true)))],
  };
  if (
    out.tags.some(
      (t) => !t.split("/").every((x) => /^[\p{L}\p{M}\d_-]+$/u.test(x)),
    )
  )
    throw Error("Use tags without spaces or punctuation.");
  if (
    out.links.some(
      (p) =>
        !p.endsWith(".md") ||
        p.startsWith("/") ||
        p.split("/").some((x) => [".", "..", ""].includes(x)) ||
        /[\\\[\]|#\n]/.test(p) ||
        memoryPath(p),
    )
  )
    throw Error("Link to a Markdown note in this vault.");
  if (input.replaces !== undefined) {
    if (!uuid.test(input.replaces) || typeof input.replaces !== "string")
      throw Error("Invalid memory ID.");
    out.replaces = input.replaces;
  }
  if (input.expires !== undefined) out.expires = date(input.expires);
  if (kind === "forget" && (!out.replaces || out.text || out.expires))
    throw Error("Forgetting needs a target and no text or expiry.");
  return out;
}
export function make(input, author, existing = []) {
  const f = fields(input);
  author = str(author, 100, true);
  const current = active(existing);
  if (f.replaces && !current.some((m) => m.id === f.replaces))
    throw Error("The original memory is no longer active.");
  const same = current.find(
    (m) =>
      m.author === author &&
      norm(m.text) === norm(f.text) &&
      m.kind === f.kind &&
      m.source === f.source &&
      m.expires === f.expires &&
      JSON.stringify(m.tags) === JSON.stringify(f.tags) &&
      JSON.stringify(m.links) === JSON.stringify(f.links),
  );
  if (same && (!f.replaces || same.id === f.replaces)) return same;
  const created = new Date().toISOString();
  if (f.expires && f.expires <= created) throw Error("Choose a future expiry.");
  return { ...f, author, id: crypto.randomUUID(), created };
}
export function encode(m) {
  const { text, ...meta } = m;
  const lines = Object.entries(meta)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => k + ": " + JSON.stringify(v));
  return [
    "---",
    "kettle_memory: 1",
    "study: false",
    ...lines,
    "---",
    "",
    text,
    ...(m.links.length
      ? ["", "Related: " + m.links.map((p) => "[[" + p + "]]").join(" · ")]
      : []),
    "",
  ].join("\n");
}
export function readVault(vault) {
  const all = [];
  for (const [p, src] of Object.entries(vault)) {
    if (!memoryPath(p) || typeof src !== "string" || src.length > 24000)
      continue;
    try {
      const lines = src.replace(/\r\n/g, "\n").split("\n");
      const end = lines.indexOf("---", 1);
      if (lines[0] !== "---" || lines[1] !== "kettle_memory: 1" || end < 3)
        continue;
      const meta = Object.fromEntries(
        lines.slice(2, end).map((l) => {
          const i = l.indexOf(": ");
          return [l.slice(0, i), JSON.parse(l.slice(i + 2))];
        }),
      );
      if (
        typeof meta.id !== "string" ||
        !uuid.test(meta.id) ||
        pathFor(meta) !== p
      )
        continue;
      let text = lines
        .slice(end + 1)
        .join("\n")
        .trim();
      if (meta.links?.length) text = text.replace(/\n\nRelated: \[\[.*$/, "");
      const m = {
        ...fields({ ...meta, text }),
        id: meta.id,
        created: date(meta.created),
        author: str(meta.author, 100, true),
      };
      all.push(m);
    } catch {
      /* Malformed notes stay visible to their owner but never enter recall. */
    }
  }
  return all.sort(
    (a, b) => b.created.localeCompare(a.created) || a.id.localeCompare(b.id),
  );
}
export function active(records, asOf = new Date().toISOString()) {
  const at = date(asOf);
  const events = records.filter((m) => m.created <= at);
  const retired = new Set(events.map((m) => m.replaces).filter(Boolean));
  return events.filter(
    (m) =>
      m.kind !== "forget" &&
      !retired.has(m.id) &&
      (!m.expires || m.expires > at),
  );
}
const features = new WeakMap();
function tokens(m) {
  const key = JSON.stringify([m.text, m.links, m.tags, m.source, m.author]);
  const cached = features.get(m);
  if (cached?.key === key) return cached;
  const words = (s) => new Set(fold(s).match(/[\p{L}\p{M}\d_]+/gu) || []);
  const body = words(m.text);
  const entry = {
    key,
    body,
    roots: new Set([...body].map(root)),
    related: words(m.links.join(" ")),
    labels: words(m.tags.join(" ")),
    source: words(m.source + " " + m.author),
  };
  features.set(m, entry);
  return entry;
}
export function recall(records, query = "", options = {}) {
  const intent = plan(fold(str(query, 800)), options.now),
    terms = intent.terms,
    phrase = norm(query);
  const tags = (options.tags || []).map((t) => fold(t).replace(/^#/, ""));
  const limit = Math.min(50, Math.max(1, Math.floor(options.limit ?? 8)));
  const pool = active(records, options.asOf).filter(
    (m) =>
      (!options.kind || m.kind === options.kind) &&
      tags.every((t) =>
        m.tags.some((tag) => tag === t || tag.startsWith(t + "/")),
      ),
  );
  const df = terms.map(() => 0),
    roots = terms.map(root);
  const rows = pool.map((m) => {
    const { body, related, labels, source, roots: variants } = tokens(m);
    const strengths = terms.map((w, i) => {
      const v =
        (body.has(w) ? 4 : variants.has(roots[i]) ? 3 : 0) +
        (labels.has(w) ? 5 : 0) +
        (related.has(w) ? 3 : 0) +
        (source.has(w) ? 1 : 0);
      if (v) df[i]++;
      return v;
    });
    let similarity = 0;
    for (const [term, value] of intent.near)
      if (body.has(term) || labels.has(term))
        similarity = Math.max(similarity, value);
    return {
      m,
      tie: m.id,
      text: m.text,
      position: 0,
      date: m.created,
      preference: m.kind === "preference",
      semantic: similarity,
      strengths,
      score:
        (phrase && fold(m.text).includes(phrase) ? 10 : 0) +
        (options.note && m.links.includes(options.note) ? 5 : 0),
    };
  });
  const weights = df.map((n) => weight(pool.length, n));
  for (const r of rows)
    r.score += r.strengths.reduce((sum, v, i) => sum + v * weights[i], 0);
  const links = new Set(
    rows.filter((r) => r.score >= 4).flatMap((r) => r.m.links),
  );
  for (const r of rows)
    if (r.m.links.some((p) => links.has(p))) r.score += 0.75;
  if (!phrase)
    return rows
      .sort(
        (a, b) => b.score - a.score || b.m.created.localeCompare(a.m.created),
      )
      .slice(0, limit)
      .map((r) => r.m);
  for (const r of rows) {
    if (
      r.score ||
      r.semantic === 1 ||
      (terms.length === 1 && terms[0].length > 3)
    )
      r.score += r.semantic * (r.score ? 0.08 : 1.25);
    if (
      intent.personal &&
      r.preference &&
      !r.score &&
      /\b(my preferences|my tastes|recommend something)\b/.test(phrase)
    )
      r.score = 1;
    if (intent.dateOnly) r.score = 1;
    const count = r.strengths.filter(Boolean).length;
    if (count > 1) r.score *= 1 + 0.12 * Math.min(count - 1, 4);
    r.tie = String(9999999999999 - Date.parse(r.m.created));
  }
  refineMemory(intent, rows);
  return rerank(rows, intent)
    .slice(0, limit)
    .map((r) => r.m);
}
