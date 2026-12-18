import { refine } from "./dense.mjs";
import { plan, similar, rerank, day } from "./relevance.mjs";
import { termsOf, passage, rank, weight } from "./ranking.mjs";
import { parse } from "yaml";
import { memoryPath } from "./memory.mjs";
const fold = (s) => s.normalize("NFC").toLowerCase().trim();
const stem = (s) => fold(s).replace(/\.md$/, "");
const bounds = (n, max) =>
  Math.min(max, Math.max(1, Number.isSafeInteger(n) ? n : max));
const list = (v) => [v].flat().filter((x) => typeof x === "string");
function meta(text) {
  if (!/^\uFEFF?---[ \t]*\r?\n/.test(text)) return {};
  const m = text.match(/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m);
  if (!m) return null;
  try {
    return parse(m[1], { maxAliasCount: 0, logLevel: "silent" }) || {};
  } catch {
    return null;
  }
}
export function permittedNote(path, text, { tags = [], folders = [] } = {}) {
  const match = (item, rule) => item === rule || item.startsWith(rule + "/");
  const key = fold(path.replace(/\\/g, "/"));
  if (
    folders.some((f) =>
      match(
        key,
        fold(f)
          .replace(/\\/g, "/")
          .replace(/^\/+|\/+$/g, ""),
      ),
    )
  )
    return false;
  if (!tags.length) return true;
  const fields = meta(text);
  if (!fields) return false;
  const all = Object.entries(fields)
    .filter(([k]) => /^tags?$/i.test(k))
    .flatMap(([, v]) => list(v).flatMap((t) => t.split(/[\s,]+/)));
  for (const m of text.matchAll(
    /(?:^|[^\p{L}\p{M}\d_])#([\p{L}\p{M}\d_/-]+)/gu,
  ))
    all.push(m[1]);
  return !tags.some((tag) =>
    all.some((t) =>
      match(fold(t).replace(/^#/, ""), fold(tag).replace(/^#/, "")),
    ),
  );
}
const dirname = (p) => p.slice(0, p.lastIndexOf("/") + 1);
const name = (p) => p.slice(p.lastIndexOf("/") + 1);
function normalize(s) {
  const parts = [];
  for (const bit of s.split("/")) {
    if (bit === "..") {
      if (!parts.length) return "";
      parts.pop();
    } else if (bit && bit !== ".") parts.push(bit);
  }
  return parts.join("/");
}
function getLinks(body) {
  const clean = body
    .replace(/^\s*(?:```|~~~)[^\n]*\n[\s\S]*?^\s*(?:```|~~~).*$/gm, "")
    .replace(/<!--[^]*?-->|%%[^]*?%%|`[^`\n]*`/g, "");
  return Array.from(
    clean.matchAll(/\[\[([^\]\n]+)\]\]|\]\((?:<([^>\n]+)>|([^\n)]+))\)/g),
    (m) => m[1] || m[2] || m[3],
  );
}
export function knowledge(vault, opts = {}) {
  const paths = Object.keys(vault)
    .filter(
      (p) =>
        /\.md$/i.test(p) &&
        !memoryPath(p) &&
        (!opts.allow || opts.allow(p)) &&
        permittedNote(p, vault[p], opts),
    )
    .sort();
  const visible = new Set(paths),
    byName = new Map(),
    byPath = new Map(),
    aliases = new Map(),
    docs = new Map();
  const add = (map, k, p) => {
    if (k) map.set(k, [...(map.get(k) || []), p]);
  };
  for (const p of paths) {
    const fields = meta(vault[p]) || {};
    const names = Object.entries(fields)
      .filter(([k]) => /^(aliases|alias)$/i.test(k))
      .flatMap(([, v]) => list(v));
    add(byName, stem(name(p)), p);
    add(byPath, stem(p), p);
    for (const a of new Set(names.map(stem))) add(aliases, a, p);
    docs.set(p, {
      names: names.map(fold),
      date:
        day(String(fields.date || fields.created || p)) ||
        day(vault[p].slice(0, 90)),
      title: stem(name(p)),
      body: vault[p].toLowerCase().normalize("NFC"),
    });
  }
  function resolve(raw, from = "") {
    if (typeof raw !== "string") return;
    if (visible.has(raw) && !from) return raw;
    let target = raw.split("|")[0].split("#")[0].trim();
    try {
      target = decodeURIComponent(target);
    } catch {}
    if (!target || /^[a-z]+:/i.test(target)) return;
    const unique = (arr) => (arr?.length === 1 ? arr[0] : undefined);
    const exact = (p) => unique(byPath.get(stem(normalize(p))));
    if (target.startsWith("/")) return exact(target);
    if (/^\.\.?\//.test(target)) return exact(dirname(from) + target);
    if (target.includes("/"))
      return exact(target) || exact(dirname(from) + target);
    if (from && exact(dirname(from) + target))
      return exact(dirname(from) + target);
    return unique(byName.get(stem(target)) || aliases.get(stem(target)));
  }
  // Resolve only unique identities in the already filtered vault. Two
  // different files with the same nickname must never collapse together.
  function identities(query) {
    const q = " " + fold(query).replace(/[^\p{L}\p{M}\d]+/gu, " ") + " ";
    const found = new Map();
    for (const [alias, targets] of aliases) {
      const key = alias.replace(/[^\p{L}\p{M}\d]+/gu, " ").trim();
      if (
        key.length < 2 ||
        targets.length !== 1 ||
        !q.includes(" " + key + " ")
      )
        continue;
      const target = targets[0],
        doc = docs.get(target);
      if (resolve(alias) !== target) continue;
      found.set(target, [
        doc.title,
        ...doc.names.filter((n) => resolve(n) === target),
      ]);
    }
    for (const [path, doc] of docs) {
      if (
        doc.names.length &&
        doc.title.length >= 3 &&
        q.includes(" " + doc.title + " ") &&
        resolve(doc.title) === path
      )
        found.set(path, [
          doc.title,
          ...doc.names.filter((n) => resolve(n) === path),
        ]);
    }
    return found;
  }
  const outgoing = new Map(),
    incoming = new Map();
  function index() {
    if (outgoing.size) return;
    for (const p of paths) {
      const targets = new Set();
      for (const link of opts.links
        ? opts.links(vault[p])
        : getLinks(vault[p])) {
        const to = opts.resolve
          ? opts.resolve(link, p) || resolve(link, p)
          : resolve(link, p);
        if (to && to !== p && visible.has(to)) targets.add(to);
      }
      outgoing.set(p, targets);
      for (const to of targets) {
        if (!incoming.has(to)) incoming.set(to, new Set());
        incoming.get(to).add(p);
      }
    }
  }
  function lookup(path) {
    const p = resolve(path);
    if (!p)
      throw Error("Note unavailable or ambiguous. Search for its exact path.");
    return p;
  }
  function read(path, offset = 0, length = 12000) {
    path = lookup(path);
    if (!Number.isSafeInteger(offset) || offset < 0)
      throw Error("Invalid offset.");
    const body = vault[path],
      end = offset + bounds(length, 12000);
    return {
      path,
      text: body.slice(offset, end),
      next: end < body.length ? end : null,
    };
  }
  function search(query, limit = 8, offset = 0) {
    const phrase = fold(query.slice(0, 500)),
      intent = plan(phrase, opts.now),
      terms = intent.terms,
      entities = identities(phrase);
    const related = [
      ...new Set(
        [...entities.values()]
          .flat()
          .filter(
            (n) => n.length >= 2 && n.length <= 200 && !phrase.includes(n),
          ),
      ),
    ].slice(0, 12);
    const entityPattern = related.length
      ? new RegExp(
          "(?:^|[^\\p{L}\\d])(?:" +
            related
              .map((n) => n.replace(/[.*+?^$\{\}()|[\]\\]/g, "\\$&"))
              .join("|") +
            ")(?=$|[^\\p{L}\\d])",
          "u",
        )
      : null;
    const collision = (aliases.get(phrase)?.length ?? 0) > 1;
    const result = [],
      df = terms.map(() => 0),
      candidates = [];
    for (const [path, doc] of docs) {
      if (
        collision &&
        !doc.names.includes(phrase) &&
        doc.title !== phrase &&
        !doc.body.split(/[^\p{L}\d]+/u).includes(phrase)
      )
        continue;
      const matches = passage(doc.body, terms);
      const hit = entityPattern?.exec(doc.body);
      const identity = entities.has(path) ? 12 : hit ? 7 : 0;
      const semantic = similar(doc.body, intent);
      const names = terms.map((w) =>
        doc.title.includes(w) || doc.names.some((n) => n.includes(w))
          ? 1
          : fold(path).includes(w)
            ? 0.35
            : 0,
      );
      terms.forEach((_, i) => {
        if (matches.freq[i] || names[i]) df[i]++;
      });
      if (
        (intent.dateOnly && doc.date) ||
        identity ||
        semantic.value ||
        matches.hits.length ||
        names.some(Boolean) ||
        doc.title === stem(phrase) ||
        doc.names.includes(phrase)
      )
        candidates.push({ path, doc, matches, names, identity, hit, semantic });
    }
    const weights = df.map((n) => weight(docs.size, n));
    for (const {
      path,
      doc: { title, body, names },
      matches,
      names: boost,
      identity,
      hit,
      semantic,
    } of candidates) {
      let { score, start } = rank(matches, weights);
      if (
        phrase &&
        (title === stem(phrase) ||
          names.includes(phrase) ||
          fold(path) === phrase)
      )
        score += 1000;
      if (phrase.length > 2 && body.includes(phrase)) {
        score += 5;
        start = body.indexOf(phrase);
      }
      boost.forEach((b, i) => (score += b * weights[i] * 4));
      const exact =
        !!phrase &&
        (title === stem(phrase) ||
          names.includes(phrase) ||
          fold(path) === phrase);
      if (intent.dateOnly && docs.get(path).date) score = 1;
      if (!score) start = hit?.index ?? semantic.at;
      if (
        !score &&
        !identity &&
        semantic.value < 1 &&
        terms.length === 1 &&
        query.length < 4
      )
        continue;
      if (!score && !identity && semantic.value < 1 && terms.length > 1)
        continue;
      score += semantic.value * (score ? 0.85 : 1.1) + identity;
      if (!score) continue;
      const pos = Math.max(0, start - 100);
      result.push({
        path,
        snippet: vault[path].slice(pos, pos + 350),
        tie: path,
        text: body,
        exact,
        date: docs.get(path).date,
        match: exact
          ? "exact"
          : identity
            ? "entity"
            : matches.hits.length || boost.some(Boolean)
              ? "keyword"
              : "semantic",
        position: Math.max(0, start),
        score,
      });
    }
    const ranked = rerank(collision ? result : refine(vault, docs, intent, result), intent);
    return ranked
      .slice(offset, offset + bounds(limit, 50))
      .map(({ path, snippet, position, match, date }) => ({
        match,
        date,
        path,
        snippet,
        position,
        total: ranked.length,
      }));
  }
  function traverse(path, depth = 2, limit = 20, direction = "both") {
    const root = lookup(path);
    depth = bounds(depth, 4);
    limit = bounds(limit, 50);
    if (!["in", "out", "both"].includes(direction))
      throw Error("Choose in, out or both.");
    index();
    let truncated = false;
    const nodes = [
        { path: root, depth: 0, via: "", snippet: vault[root].slice(0, 350) },
      ],
      seen = new Set([root]),
      edges = [];
    for (const node of nodes) {
      if (node.depth >= depth) continue;
      const step = (set, dir) => {
        if (!set) return;
        for (const p of set) {
          if (seen.has(p)) continue;
          if (nodes.length >= limit) {
            truncated = true;
            break;
          }
          seen.add(p);
          const text = vault[p],
            at =
              dir === "in"
                ? Math.max(0, fold(text).indexOf(stem(name(node.path))) - 90)
                : 0;
          nodes.push({
            path: p,
            depth: node.depth + 1,
            via: node.path,
            snippet: text.slice(at, at + 350),
          });
        }
      };
      if (direction !== "in") step(outgoing.get(node.path), "out");
      if (direction !== "out") step(incoming.get(node.path), "in");
    }
    for (const from of seen)
      for (const to of outgoing.get(from)) {
        if (!seen.has(to)) continue;
        if (edges.length >= 100) {
          truncated = true;
          break;
        }
        edges.push({ from, to });
      }
    return { root, nodes, edges, truncated };
  }
  return { paths, read, search, traverse };
}
