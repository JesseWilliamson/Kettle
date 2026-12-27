// The text of a PDF's pages as Markdown. What only the whole document tells is
// decided here: running heads and page numbers, which letters are headings and
// of which rank, and which words were divided.
import { blocks, bodySize, columns, dropCaps, joinWords, segments, upright, type Block, type RawPage, type Segment } from "./layout";
import { needsPicture, type Why } from "./needs-picture";

export type PageText = { page: number; text: string; why?: Why };
/** The file's own table of contents. */
export type Chapter = { title: string; page: number; level: number };

const PAGE_NUMBER = /^[-–—|\s]*(?:(?:page|seite|p\.|trang)\s*)?(\d{1,4}|[ivxlc]{1,7})(?:\s*(?:\/|of|von|\|)\s*\d{1,4})?[-–—|\s]*$/i;

/** Lines at the top and foot that every page has. */
function furniture(pages: { page: number; height: number; segments: Segment[] }[], body: number): Set<Segment> {
  type Row = { at: number; page: number; y: number; top: boolean; outer: boolean; alone: boolean; text: string; size: number; segments: Segment[] };
  const rows: Row[] = [];
  pages.forEach(({ page, height, segments }, at) => {
    const lines = new Map<number, Segment[]>();
    for (const s of [...segments].sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
      const y = [...lines.keys()].find((k) => Math.abs(k - s.y) < 2) ?? s.y;
      lines.set(y, [...(lines.get(y) ?? []), s]);
    }
    const all = [...lines].map(([y, list]) => ({ at, page, y, text: list.map((s) => s.text).join(" "), size: Math.max(...list.map((s) => s.size)), segments: list }));
    all.slice(0, 2).forEach((r, i) => r.y < 0.14 * height && rows.push({ ...r, top: true, outer: i === 0, alone: i === 0 && (all[1]?.y ?? height) - r.y > 1.8 * r.size }));
    all.slice(-3).forEach((r, i, last) => r.y > 0.86 * height && rows.push({ ...r, top: false, outer: i === last.length - 1, alone: i === last.length - 1 && r.y - (last[i - 1]?.y ?? 0) > 1.8 * r.size }));
  });
  const few = pages.length <= 5 ? 2 : 3;
  const near = (a: Row, b: Row) => a.top === b.top && Math.abs(a.y - b.y) < 4 && Math.abs(a.size - b.size) < 1;
  /** How far the number at either end of a line is from the page's place in the file. */
  const offsets = (r: Row) => [/^(\d{1,4})\b/, /\b(\d{1,4})$/].flatMap((n) => (n.test(r.text) ? [Number(n.exec(r.text)![1]) - r.page] : []));
  const out = new Set<Segment>();
  for (const r of rows) {
    const alike = rows.filter((o) => near(o, r));
    const same = r.size <= 1.2 * body && new Set(alike.filter((o) => o.text === r.text).map((o) => o.at)).size >= few;
    const counted = r.size <= 1.2 * body && r.text.length < 110 && offsets(r).some((n) => new Set(alike.filter((o) => offsets(o).includes(n)).map((o) => o.at)).size >= few);
    // Heads that change with the chapter: a line apart from the text, where pages have no other.
    const placed = r.alone && r.size <= 1.2 * body && r.text.length < 110 && alike.filter((o) => Math.abs(o.y - r.y) < 1.5).length >= 3 && alike.filter((o) => o.alone).length > 0.8 * alike.length;
    if (same || counted || placed || (r.outer && PAGE_NUMBER.test(r.text) && r.segments.length <= 2)) r.segments.forEach((s) => out.add(s));
  }
  return out;
}

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const letters = /\p{L}/u;
const wordsIn = (b: Block, words?: Set<string>) => b.lines.reduce((a, c) => joinWords(a, c, words), "");
const whole = (b: Block) => (b.marker ? b.marker + " " : "") + wordsIn(b);

const usual = (list: number[]) => [...new Set(list)].sort((a, b) => list.filter((v) => v === b).length - list.filter((v) => v === a).length).at(0);
/** The headings of the document with their ranks, from 1. */
function headings(all: Block[], body: number, outline: Chapter[]) {
  const titles = new Map(outline.map((c) => [plain(c.title), c.level]));
  const manyBold = all.filter((b) => b.bold).reduce((n, b) => n + wordsIn(b).length, 0) > 0.4 * all.reduce((n, b) => n + wordsIn(b).length, 0);
  const style = (b: Block) => (b.size > 1.12 * body ? b.size : 0);
  const found = new Map<Block, { style: number; level?: number }>();
  for (const b of all) {
    if ((b.kind !== "text" && b.kind !== "item") || b.lines.length > 4) continue;
    const text = whole(b);
    // A formula on a line of its own is often set larger, too.
    if (text.length > 180 || !letters.test(text) || (/[=≈≤≥∑∏∫∂√∥⋅]/.test(text) && !/\p{L}{4}/u.test(text))) continue;
    const level = titles.get(plain(text)) ?? titles.get(plain(wordsIn(b)));
    const bold = b.bold && !manyBold && b.size >= 0.97 * body && text.length <= 120 && !/[.,;:]$/.test(text);
    if (style(b) || bold || (level && b.lines.length < 3)) found.set(b, { style: style(b), level });
  }
  const sizes: number[] = [];
  for (const s of [...found.values()].map((f) => f.style).sort((a, b) => b - a)) if (!sizes.length || s < 0.96 * sizes.at(-1)!) sizes.push(s);
  const rank = (s: number) => sizes.findIndex((v) => s >= 0.96 * v);
  // The outline knows the ranks of its headings, and so of others that look the same.
  const known = sizes.map((_, i) => usual([...found.values()].filter((f) => f.level && rank(f.style) === i).map((f) => f.level!)));
  const levels = known.map((level, i) => level ?? (known.some(Boolean) ? 1 + Math.max(0, ...known.slice(0, i).map((l) => l ?? 0)) : i + 1));
  return new Map([...found].map(([b, f]) => [b, Math.min(4, f.level ?? levels[rank(f.style)])]));
}

const ends = (text: string) => /[.!?:;…。！？][”"’)\]⁰-⁹¹²³]*$/.test(text);
const open = (b: Block) => (b.kind === "text" || b.kind === "item") && (/[-‐­]$/.test(b.lines.at(-1)!) || (b.full && !ends(b.lines.at(-1)!)));
const goesOn = (b: Block) => b.kind === "text" && !b.indented && !/^[•\d(]/.test(b.lines[0]);
/** Paragraphs that a column's end, a table or a figure interrupts are one. */
function rejoin(list: Block[], heading: Map<Block, number>) {
  const out: Block[] = [];
  const used = new Set<Block>();
  list.forEach((b, i) => {
    if (used.has(b)) return;
    out.push(b);
    if (heading.has(b)) return;
    for (let at = i + 1, last = b; open(b) && at < list.length; at++) {
      const next = list[at];
      if (used.has(next) || ["table", "caption", "note", "code"].includes(next.kind)) continue;
      const column = next.y0 < last.y1;
      const float = list[at - 1] !== last && /^\p{Ll}/u.test(next.lines[0]);
      if (heading.has(next) || !goesOn(next) || !(column || float) || Math.abs(next.size - b.size) > 0.08 * b.size) break;
      b.lines.push(...next.lines);
      b.full = next.full;
      used.add(next);
      last = next;
    }
  });
  return [...out.filter((b) => b.kind !== "note"), ...out.filter((b) => b.kind === "note")];
}

/** Takes what ends a sentence from the start of a page to the one before, where it began. */
function lend(from: Block[], to: Block[], heading: Map<Block, number>, words: Set<string>) {
  const last = to.findLast((b) => !["note", "table", "caption", "code"].includes(b.kind));
  const next = from.find((b) => !["note", "table", "caption", "code"].includes(b.kind));
  if (!last || !next || heading.has(last) || heading.has(next) || !open(last) || !goesOn(next) || from.indexOf(next) > 2) return;
  const text = wordsIn(next, words);
  const end = /[.!?。！？][”"’)\]]*(?=\s+[\p{Lu}\d“"(]|$)|[。！？]/u.exec(text);
  const cut = end ? end.index + end[0].length : text.length;
  if (cut > 1200) return;
  last.lines.push(text.slice(0, cut));
  next.lines = [text.slice(cut).trim()].filter(Boolean);
}

// ---- Markdown --------------------------------------------------------------

/** Signs that would mean something to Markdown and don't here. */
const escape = (text: string) =>
  text
    .replace(/([$`])/g, (c) => ((text.match(c === "$" ? /\$/g : /`/g)?.length ?? 0) > 1 ? "\\" + c : c))
    .replace(/\*/g, /\*\S(?:[^*]*\S)?\*/.test(text) ? "\\*" : "*")
    .replace(/^(#{1,6}|>|\+|-|=+|~~~)(?=\s|$)/, "\\$1")
    .replace(/^(\d{1,9})([.)])(?=\s)/, "$1\\$2");
const cell = (text: string) => escape(text).replace(/\|/g, "\\|") || " ";
const SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹";

function write(b: Block, level: number | undefined, words: Set<string>, stack: number[]): string {
  if (b.kind !== "item") stack.length = 0;
  if (b.kind === "table") {
    const [head, ...rows] = b.rows!;
    return [head, head.map(() => "---"), ...rows].map((r) => "| " + r.map((c) => (c === "---" ? c : cell(c))).join(" | ") + " |").join("\n");
  }
  if (b.kind === "code") return "```\n" + b.lines.join("\n").replace(/```/g, "'''") + "\n```";
  const text = wordsIn(b, words).trim();
  if (level) {
    stack.length = 0;
    return text || b.marker ? "#".repeat(level) + " " + (b.marker ? b.marker + " " : "") + text : "";
  }
  if (!text && !b.marker) return "";
  if (b.kind === "note") return escape(text.replace(/^\d+(?=\s*\S)/, (n) => [...n].map((d) => SUP[Number(d)]).join("") + " ").replace(/\s+/g, " "));
  if (b.kind !== "item") return escape(text);
  while (stack.length && b.x0 < stack.at(-1)! - 0.6 * b.size) stack.pop();
  if (!stack.length || b.x0 > stack.at(-1)! + 0.6 * b.size) stack.push(b.x0);
  const number = /^\(?(\d+)[.)]$/.exec(b.marker!)?.[1];
  const sign = number ? number + "." : "-";
  const letter = !number && /[.)]$/.test(b.marker!) ? b.marker + " " : "";
  return "   ".repeat(Math.min(3, stack.length - 1)) + sign + " " + letter + escape(text);
}

/**
 * The text of each page. Those with `why` lose something that only their
 * picture shows; the text they have is still here, for when that fails.
 */
export function textOf(raw: RawPage[], outline: Chapter[] = []): PageText[] {
  const pages = raw.map(upright).map((p) => ({ page: p.page, height: p.height, raw: p, segments: segments(p) }));
  const body = bodySize(pages.flatMap((p) => p.segments)) || 10;
  const why = pages.map((p) => needsPicture(p.raw, p.segments, body));
  const extra = furniture(pages, body);
  const list = pages.map((p) => {
    const kept = dropCaps(p.segments.filter((s) => !extra.has(s)), body);
    return columns(kept, body).flatMap((c) => blocks(c, body, 0.45 * p.height));
  });
  const words = new Set<string>();
  for (const b of list.flat())
    b.lines.forEach((line, i) => {
      let text = line.replace(/\p{L}+[-‐­]$/u, "");
      if (i && /[-‐­]$/.test(b.lines[i - 1])) text = text.replace(/^\p{L}+/u, "");
      for (const w of text.toLowerCase().match(/\p{L}+(?:[-‐]\p{L}+)*/gu) ?? []) words.add(w.replace(/‐/g, "-"));
    });
  const heading = headings(list.flat(), body, outline);
  const ready = list.map((b) => rejoin(b, heading));
  for (let i = 1; i < ready.length; i++) if (!why[i] && !why[i - 1] && pages[i].page === pages[i - 1].page + 1) lend(ready[i], ready[i - 1], heading, words);
  return pages.map((p, i) => {
    const stack: number[] = [];
    let text = "";
    let last: Block | undefined;
    for (const b of ready[i]) {
      const part = write(b, heading.get(b), words, stack);
      if (!part) continue;
      text += (text ? (b.kind === "item" && last?.kind === "item" && !heading.has(b) && !heading.has(last) && (stack.length > 1 || /\d/.test(b.marker!) === /\d/.test(last.marker!)) ? "\n" : "\n\n") : "") + part;
      last = b;
    }
    return { page: p.page, text, ...(why[i] ? { why: why[i] } : {}) };
  });
}

