import { vocabulary, packed } from "./potion.mjs";
const dims = 96;
let ids, weights;
function init() {
  if (ids) return;
  const data = atob(packed);
  ids = new Map(vocabulary.split(" ").map((s, i) => [s, i]));
  weights = new Float32Array(dims * ids.size);
  for (let i = 0, k = 0; i < data.length;) {
    const scale = data.charCodeAt(i++);
    for (let j = 0; j < 12; j++) {
      let chunk =
        data.charCodeAt(i++) |
        (data.charCodeAt(i++) << 8) |
        (data.charCodeAt(i++) << 16);
      for (let n = 0; n < 8; n++, chunk >>>= 3)
        weights[k++] = ((chunk & 7) - 3) * scale;
    }
  }
}
function add(out, idx) {
  let j = idx * dims;
  for (let i = 0; i < dims; i++) out[i] += weights[j++];
}
// WordPiece pooling. No learned state, notes or queries stored globally.
export function embed(text) {
  init();
  const out = new Float32Array(dims);
  for (const w of text.toLowerCase().match(/[\p{L}\p{M}\d]+/gu) || []) {
    const idx = ids.get(w);
    if (idx !== undefined) {
      add(out, idx);
      continue;
    }
    if (w.length > 32) continue;
    let start = 0;
    const pieces = [];
    while (start < w.length) {
      let end = w.length,
        id;
      while (
        end > start &&
        (id = ids.get((start ? "##" : "") + w.slice(start, end))) === undefined
      )
        end--;
      if (start === end) break;
      pieces.push(id);
      start = end;
    }
    if (start === w.length) for (const id of pieces) add(out, id);
  }
  let sum = 0;
  for (let i = 0; i < dims; i++) sum += out[i] * out[i];
  const norm = Math.sqrt(sum) || 1;
  for (let i = 0; i < dims; i++) out[i] /= norm;
  return out;
}
export function cosine(a, b) {
  let dot = 0;
  for (let i = 0; i < dims; i++) dot += a[i] * b[i];
  return dot;
}
export function windows(text) {
  // Prefer complete speaker turns over splitting transcripts at arbitrary byte offsets.
  const list = [];
  for (const m of text.matchAll(/[^\n]{1,420}/gu)) {
    if (m[0].length < 8) continue;
    list.push({ start: m.index, text: m[0], user: /^user:/i.test(m[0]) });
  }
  return list.length ? list : [{ start: 0, text, user: false }];
}
export function features(words, query, window) {
  const content = (window.tokens ??= new Set(
    window.text.toLowerCase().match(/[\p{L}\d]+/gu) || [],
  ));
  let n = 0,
    long = 0;
  for (const w of words)
    if (content.has(w)) {
      n++;
      if (w.length > 5) long++;
    }
  const similarity = cosine(query, (window.vec ??= embed(window.text)));
  const coverage = n / Math.max(words.length, 1);
  return [
    similarity,
    coverage,
    Math.log1p(n),
    Math.log1p(long),
    coverage * similarity,
    Math.log1p(content.size) / 6,
  ];
}
import coefficients from "./pairwise.mjs";
export function predict(vec) {
  let score = 0;
  for (let j = 0; j < coefficients.length; j++)
    score += vec[j] * coefficients[j];
  return score;
}
const cache = new WeakMap();
function passages(owner, path, body, focus) {
  let memo = cache.get(owner);
  if (!memo) {
    memo = new Map();
    cache.set(owner, memo);
  }
  const start = body.length > 18000 ? Math.max(0, focus - 5000) : 0;
  const last = memo.get(path);
  if (last?.body === body && last.base === start) return last.spans;
  const spans = windows(body.slice(start, start + 18000)).map((s) => ({
    ...s,
    start: s.start + start,
  }));
  if (memo.size >= 256) memo.delete(memo.keys().next().value);
  memo.set(path, { body, base: start, spans });
  return spans;
}
export function refine(vault, docs, query, rows) {
  if (query.dateOnly || query.terms.length < 2) return rows;
  const q = embed(query.topic);
  const lookup = new Map(rows.map((r) => [r.path, r]));
  const assistant =
    /\b(you|your|assistant|suggested|recommended|response|reply)\b/i.test(
      query.topic,
    ) && !query.personal;
  // Avoid an unbounded full-text embedding pass on large vaults.
  const small =
    docs.size <= 1200 &&
    [...docs.values()].reduce((n, d) => n + d.body.length, 0) <= 600000;
  const paths = small
    ? docs.keys()
    : rows
        .slice()
        .sort((a, b) => b.score - a.score)
        .slice(0, 28)
        .map((r) => r.path);
  for (const path of paths) {
    const old = lookup.get(path);
    if (old?.exact || old?.match === "entity") continue;
    const doc = docs.get(path);
    let best = -Infinity,
      at = 0,
      sim = 0;
    const spans = passages(vault, path, doc.body, old?.position || 0);
    const transcript =
      !assistant &&
      doc.body.includes("user:") &&
      doc.body.includes("assistant:");
    let seenAssistant = false;
    for (const w of spans) {
      if (transcript && !w.user) {
        const focus = old?.position ?? 0;
        if (
          seenAssistant &&
          (focus < w.start || focus > w.start + w.text.length)
        )
          continue;
        seenAssistant = true;
      }
      const vec = features(query.terms, q, w);
      const score = predict(vec) + (w.user && !assistant ? 1.25 : 0);
      if (score > best) {
        best = score;
        at = w.start;
        sim = vec[0];
      }
    }
    if (old) {
      old.score *= 1 + Math.max(0, best) * 0.095;
      if (old.match === "semantic" && sim > 0.4) {
        old.position = at;
        old.snippet = vault[path].slice(at, at + 350);
      }
    } else if (sim > 0.52) {
      rows.push({
        path,
        position: at,
        score: sim * 3,
        snippet: vault[path].slice(at, at + 350),
        tie: path,
        text: doc.body,
        exact: false,
        date: doc.date,
        match: "semantic",
      });
    }
  }
  return rows;
}
export function refineMemory(query, rows) {
  if (query.dateOnly || query.terms.length < 2) return;
  const q = embed(query.topic);
  const selected =
    rows.length > 1000
      ? rows
          .slice()
          .sort((a, b) => b.score - a.score)
          .slice(0, 100)
      : rows;
  for (const row of selected) {
    const m = row.m;
    let best = -Infinity,
      sim = 0;
    for (const w of passages(m, "", m.text, 0)) {
      const vec = features(query.terms, q, w);
      const score = predict(vec);
      if (score > best) {
        best = score;
        sim = vec[0];
      }
    }
    if (row.score) row.score *= 1 + Math.max(0, best) * 0.16;
    else if (sim > 0.58) row.score = 2 * sim;
  }
}
/** How ordinary a word is: lower ranks are more common in general English,
    Infinity isn't among the 29,528 known pieces. */
export function rank(word) {
  init();
  return ids.get(word.toLowerCase()) ?? Infinity;
}
