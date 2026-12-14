import type { Vault } from "../vault";

// Only resolve internal paths against the open vault. A drop never supplies text.
export function droppedPaths(data: DataTransfer): string[] {
  const raw = data.getData("application/x-slate-list");
  if (raw) {
    try {
      const keys = JSON.parse(raw);
      if (Array.isArray(keys)) return keys.filter((k) => typeof k === "string");
    } catch {
      return [];
    }
  }
  return [data.getData("application/x-slate-path")];
}

const attachmentLimit = 18000;
export function attachmentParts(vault: Vault, paths: string[]) {
  const labels = paths.map((p) => (paths.length === 1 ? "" : "## " + p + "\n"));
  const available = attachmentLimit - labels.join("\n\n").length;
  const size = Math.max(0, Math.floor(available / Math.max(1, paths.length)));
  const excerpts = paths.map((p) => vault[p].slice(0, size));
  return {
    size,
    text: excerpts.map((s, i) => labels[i] + s).join("\n\n"),
    excerpts,
  };
}

const skip = new Set(
  "the and for this that what who when why where how which can could would from are all have has with was were about does did you your our please notes note vault show find search read tell give list summarise summarize to do it in of is as an my on at or me any into there one edit change replace update".split(
    " ",
  ),
);
function terms(query: string) {
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  return [
    ...new Set(
      words.filter((w) => !skip.has(w) && (w.length > 1 || /[^a-z]/.test(w))),
    ),
  ].slice(0, 24);
}

// The sign-in SDK streams text only. Each completed reply may ask for another
// bounded, read-only lookup. No model output is passed to a filesystem API.
export function vaultReader(
  vault: Vault,
  allowed: (path: string) => boolean,
  question: string,
  attached: string[],
) {
  const paths = Object.keys(vault)
    .filter((p) => /\.md$/i.test(p) && allowed(p))
    .sort();
  const visible = new Set(paths);
  const used = new Set<string>();
  const excerpts = new Map<string, string[]>();
  const pageSize = 12000;
  function search(query: string, offset: number, initial = false) {
    const words = terms(query);
    const rows: { path: string; score: number; position: number }[] = [];
    for (const path of words.length ? paths : []) {
      if (initial && attached.includes(path)) continue;
      const name = path.slice(0, -3).toLowerCase();
      const body = vault[path].toLowerCase();
      let score = 0,
        position = -1;
      for (const word of words) {
        if (name.includes(word)) score += 3;
        const index = body.indexOf(word);
        if (index !== -1) {
          score++;
          if (position === -1) position = index;
        }
      }
      if (score) rows.push({ path, score, position });
    }
    rows.sort((a, b) => b.score - a.score);
    const count = Math.max(0, Math.min(8, rows.length - offset));
    const length = Math.floor(pageSize / Math.max(1, count));
    const matches = rows
      .slice(offset, offset + count)
      .map(({ path, position }) =>
        excerpt(path, Math.max(0, position - Math.floor(length / 3)), length),
      );
    return { query, offset, totalMatches: rows.length, matches };
  }
  function excerpt(path: string, start: number, length: number) {
    used.add(path);
    const body = vault[path];
    const text = body.slice(start, start + length);
    excerpts.set(path, [...(excerpts.get(path) ?? []), text]);
    return { path, start, length: body.length, text };
  }
  function list(offset: number) {
    const names: string[] = [];
    let size = 0;
    for (let i = offset; i < paths.length && names.length < 100; i++) {
      size += paths[i].length;
      if (size > pageSize) break;
      names.push(paths[i]);
      used.add(paths[i]);
    }
    return { offset, paths: names };
  }
  const initial = search(question, 0, true);
  const results: unknown[] = [initial];
  return {
    initialText: initial.matches.map((m) => m.text).join("\n\n"),
    used,
    excerpts,
    context: { totalNotes: paths.length, results, lookupsLeft: 3 },
    follow(reply: string) {
      const json = reply
        .trim()
        .replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
      if (!json.startsWith("{")) return false;
      let lookup;
      try {
        lookup = JSON.parse(json)?.kettleNotes;
      } catch {
        return false;
      }
      if (!lookup || typeof lookup !== "object") return false;
      if (!this.context.lookupsLeft)
        throw Error(
          "Vault lookup limit reached. Try a more specific question or attach a note.",
        );
      const offset =
        Number.isSafeInteger(lookup.offset) && lookup.offset >= 0
          ? lookup.offset
          : 0;
      if (typeof lookup.read === "string") {
        results.push(
          visible.has(lookup.read)
            ? excerpt(lookup.read, offset, pageSize)
            : { error: "Note unavailable." },
        );
      } else if (typeof lookup.search === "string") {
        results.push(search(lookup.search.slice(0, 300), offset));
      } else if (lookup.list === true) {
        results.push(list(offset));
      } else return false;
      this.context.lookupsLeft--;
      return true;
    },
  };
}
