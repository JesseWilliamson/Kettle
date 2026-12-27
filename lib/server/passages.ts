// The passages a note is read and checked by: a paragraph, a list, a table, a
// block of code, each with the headings above it. A passage is known by the
// fingerprint of its words, wherever it moves to. Change how a note is cut only
// where nobody has text yet: a passage with another fingerprint is read again,
// for money (passages.test.ts holds some of them).
import { splitFront } from "../editor/front";
import { fingerprint, PART_CHARS, partId, pieces } from "./extract";

/** `page`: that of an imported PDF it stands on. */
export type Passage = { fp: string; body: string; section: string; page?: number };

/** Blocks at blank lines, but for those in code and formulas. */
function blocksOf(text: string) {
  const blocks: string[] = [];
  let fence = "";
  for (const line of text.split("\n")) {
    const mark = /^\s*(```+|~~~+|\$\$)/.exec(line)?.[1];
    const inside = Boolean(fence);
    if (mark && (!inside || line.trim().startsWith(fence))) fence = inside ? "" : /^\s*\$\$.*\$\$\s*$/.test(line) ? "" : mark;
    if (!line.trim() && !inside) blocks.push("");
    else if (blocks.length) blocks[blocks.length - 1] += (blocks.at(-1) ? "\n" : "") + line;
    else blocks.push(line);
  }
  return blocks;
}
const PAGE = /^\s*<!-- page (\d{1,6})(?:, from the picture)? -->[ \t]*(?:\n|$)/;
const HEADING = /^\s*(#{1,6})[ \t]+(.+?)[ \t#]*(?:\n|$)/;
/** What only arranges other blocks. Its title is above what is inside. */
const ARRANGES = /^ {0,3}> ?\[!(?:toggle|columns|column)(?:\|[^\]]*)?\][+-]?[ \t]*(.*)$/i;
/** Lines that show something without a word about it. */
const SHOWS = /^\s*(?:!\[\[[^[\]|]+(?:\|\d{0,4}(?:x\d+)?)?\]\]|!\[\d{0,4}\]\(.*\)|\[TOC\])\s*$/i;

/** Of a text without properties. */
export function passagesOf(text: string): Passage[] {
  const out = new Map<string, Passage>();
  let page: number | undefined;
  const take = (body: string, section: string) => {
    // Rules, stray marks and empty bullets say nothing.
    if (!/[\p{L}\p{N}]/u.test(body) || body.split("\n").every((line) => SHOWS.test(line))) return;
    for (const piece of pieces(body, PART_CHARS)) {
      const fp = partId(fingerprint(piece));
      if (!out.has(fp)) out.set(fp, { fp, body: piece, section, ...(page ? { page } : {}) });
    }
  };
  const walk = (text: string, above: string[]) => {
    const trail: { level: number; title: string }[] = [];
    for (const block of blocksOf(text)) {
      let body = block.trimEnd();
      for (let m; (m = PAGE.exec(body) ?? HEADING.exec(body)); body = body.slice(m[0].length)) {
        if (m[2] === undefined) {
          page = Number(m[1]);
          continue;
        }
        const level = m[1].length;
        while (trail.length && trail.at(-1)!.level >= level) trail.pop();
        trail.push({ level, title: m[2].slice(0, 120) });
      }
      const section = [...above, ...trail.map((t) => t.title)];
      const [first, ...rest] = body.split("\n");
      const title = ARRANGES.exec(first)?.[1].trim();
      if (title === undefined) take(body, section.join(" › "));
      else {
        take(title, section.join(" › "));
        walk(rest.map((line) => line.replace(/^ {0,3}> ?/, "")).join("\n"), title ? [...section, title.slice(0, 120)] : section);
      }
    }
  };
  walk(text.replace(/\r\n?/g, "\n"), []);
  return [...out.values()];
}
/** Words that say the same wherever they are. A shorter passage may lean on what is around it. */
const LONG = 200;
/**
 * Which of these passages another note has too, so that nobody has to read
 * them again: when this note is mostly a copy of that one, or the passage is
 * long. `holds` says whether what a note says there is known.
 */
export function sharedWith(all: Passage[], wanted: Passage[], notes: string[], holds: (note: string, fp: string) => boolean): Map<string, { from: string; page?: number }> {
  const found = new Map<string, { from: string; page?: number }>();
  if (!wanted.length) return found;
  const same = notes.map((note) => ({ note, count: all.reduce((n, p) => n + (holds(note, p.fp) ? 1 : 0), 0) })).filter((s) => s.count);
  same.sort((a, b) => b.count - a.count);
  for (const p of wanted) {
    const other = same.find(({ note, count }) => (count * 2 >= all.length || p.body.length >= LONG) && holds(note, p.fp));
    if (other) found.set(p.fp, { from: other.note, ...(p.page ? { page: p.page } : {}) });
  }
  return found;
}

/** Properties aren't words of the note. */
export const notePassages = (text: string) => passagesOf(splitFront(text).body);
