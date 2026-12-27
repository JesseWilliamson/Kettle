// What a note's text refers to: its tags, the notes it links to, its pictures.
// The server keeps these in the list of notes; the editor marks tags with the
// same rule. Positions are those in the text, so that a tag can be renamed
// without touching anything else.
import { cutText, type Block, type Line } from "./blocks";
import { distinct, setProperty, splitFront, tagsOfFront } from "./front";

const PART = String.raw`[\p{L}\p{M}\p{N}\p{Extended_Pictographic}‍️\u{1f3fb}-\u{1f3ff}\u{1f1e6}-\u{1f1ff}_/-]`;
/** #tag, with at least one sign that isn't a digit, after white space or an opening bracket. */
export const TAG = new RegExp(String.raw`(?<![^\s([{"'“‘])#(?=${PART}*[^\P{L}])(${PART}+)`, "gu");
const tidy = (tag: string) => tag.replace(/\/+/g, "/").replace(/^\/|[/-]+$/g, "");
/** Whether words can be a tag, and how it is then written. */
export function tagOf(words: string): string {
  const tag = tidy(words.trim().replace(/^#+/, "").replace(/\s+/g, "-"));
  return new RegExp(`^${PART}+$`, "u").test(tag) && /\p{L}/u.test(tag) ? tag.slice(0, 60) : "";
}

const root = (line: Line): Line => (line.up ? root(line.up) : line);
const HIDDEN = new Set(["code", "math", "raw", "page", "rule", "contents", "frame"]);
/** The text with everything that isn't words made invisible, letter for letter. */
export function mask(text: string): string {
  const { front, body } = splitFront(text);
  const hidden = new Set<Line>();
  const visit = (blocks: Block[]) => {
    for (const block of blocks) {
      if (HIDDEN.has(block.kind)) for (const line of block.lines) hidden.add(root(line));
      else if (block.children) visit(block.children);
    }
  };
  const cut = cutText(body);
  visit(cut.blocks);
  const lines = [...cut.lead, ...cut.blocks.flatMap((b) => [...b.gap, ...b.lines]), ...cut.tail].map(root);
  const blank = (part: string) => part.replace(/[^\n]/g, "\0");
  return (
    blank(front) +
    lines
      .map((l) => (hidden.has(l) ? blank(l.t) : l.t))
      .join("\n")
      // Code and formulas in a line, and addresses.
      .replace(/(?<!`)(`+)(?!`)(?:(?!\n\s*\n)[^])*?(?<!`)\1(?!`)/g, blank)
      .replace(/(?<![\\$])\$\$(?:\\[^\n]|[^$\\\n])+\$\$|(?<![\\$])\$(?!\s)(?:\\[^\n]|[^$\\\n])+?(?<!\s)\$(?!\d)/g, blank)
      .replace(/\]\((?:<[^<>\n]*>|[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)/g, blank)
  );
}

const LINK = /(!?)\[\[([^[\]\n]+)\]\]/g;
const FILE = /^(?:pic_[0-9A-Za-z]{12}\.[a-z]{3,4}|draw_[0-9A-Za-z]{12}|db_[0-9A-Za-z]{12})$/;
export type Scan = { tags: string[]; links: string[]; files: string[] };
/** The tags as they are first written, what is linked to or embedded (without
    the heading or the words), and the pictures, drawings and databases. */
export function scan(text: string): Scan {
  const seen = mask(text);
  const links = new Set<string>();
  const files = new Set<string>();
  for (const [, , inside] of seen.matchAll(LINK)) {
    const target = inside.split("|")[0].trim();
    const to = target.split("#")[0].trim();
    if (FILE.test(target)) files.add(target);
    // Which note a database is in says what it is called.
    if (target.startsWith("db_") || (to && !FILE.test(target))) links.add(to);
  }
  const tags = [...seen.replace(LINK, (all) => "\0".repeat(all.length)).matchAll(TAG)].map((m) => tidy(m[1])).filter(Boolean);
  return { tags: distinct([...tagsOfFront(splitFront(text).front), ...tags]), links: [...links], files: [...files] };
}

/** The text with a tag called something else, with those below it ("area/…"),
    or without the tag: then the word stays, without its #. */
export function retag(text: string, from: string, to: string | null): string {
  const was = from.toLowerCase();
  const next = (tag: string): string | null | undefined => {
    const own = tidy(tag).toLowerCase();
    if (own === was) return to;
    return to && own.startsWith(was + "/") ? to + tidy(tag).slice(from.length) : undefined;
  };
  const seen = mask(text).replace(LINK, (all) => "\0".repeat(all.length));
  let out = "";
  let at = 0;
  for (const m of seen.matchAll(TAG)) {
    const by = next(m[1]);
    if (by === undefined) continue;
    out += text.slice(at, m.index) + (by === null ? m[1] : "#" + by);
    at = m.index + m[0].length;
  }
  out += text.slice(at);
  const { front } = splitFront(out);
  const tags = tagsOfFront(front);
  const renamed = distinct(tags.flatMap((t) => (next(t) === undefined ? t : (next(t) ?? []))));
  return tags.length && JSON.stringify(tags) !== JSON.stringify(renamed) ? setProperty(out, "tags", renamed) : out;
}
