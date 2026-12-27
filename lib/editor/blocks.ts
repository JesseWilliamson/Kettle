// Cuts a note's Markdown into blocks, line by line (cloud/NOTES.md). Each block
// keeps the lines it was made from, and each line of a nested block the line of
// its container that it was cut from, so that a note can be written out again
// character by character (text.ts). Nothing here needs a browser or
// ProseMirror.

/** A line as its container sees it. The container's own line, `up`, is `p`,
    then `t` without its first `v` characters, then `s`. */
export type Line = {
  /** White space at its start is spaces, except at the top. */
  t: string;
  /** The same with the tabs it was written with, where they differ. */
  x?: string;
  /** The column of the whole line that it begins at. */
  col?: number;
  p: string;
  /** Spaces that stand for part of a tab, or for white space `p` already has. */
  v: number;
  s?: string;
  up?: Line;
  /** What opens the container, such as "- ", is in `p`. */
  first?: boolean;
};
export type Align = "left" | "center" | "right" | null;
export type Kind =
  | "paragraph"
  | "heading"
  | "item"
  | "quote"
  | "callout"
  | "toggle"
  | "columns"
  | "column"
  | "code"
  | "math"
  | "table"
  | "row"
  | "rule"
  | "contents"
  | "embed"
  | "frame"
  | "page"
  | "footnote"
  | "raw";
export type Block = {
  kind: Kind;
  attrs: Record<string, any>;
  /** Blank lines between it and the block before. */
  gap: Line[];
  lines: Line[];
  /** Markdown in a paragraph or heading; code, a formula or raw text as it is. */
  text?: string;
  /** The Markdown of a table row's cells. */
  cells?: string[];
  children?: Block[];
  /** Lines of a container that belong to no block in it. */
  head?: Line[];
  lead?: Line[];
  tail?: Line[];
  foot?: Line[];
};
export type Cut = { lead: Line[]; blocks: Block[]; tail: Line[] };

const blank = (t: string) => !/\S/.test(t);
/** The white space at the start: its width with a tab stop every four columns, and its length. */
export function indent(t: string, base = 0) {
  let col = base;
  let n = 0;
  for (; n < t.length; n++) {
    if (t[n] === " ") col++;
    else if (t[n] === "\t") col += 4 - (col % 4);
    else break;
  }
  return { col: col - base, n };
}
const exact = (line: Line) => line.x ?? line.t;
/** The rest of `up` from column `col`, of which `x` is as it was written. */
function rest(up: Line, x: string, col: number, before = 0): Line {
  const own = indent(x, col);
  const n = indent(up.t.slice(before)).n;
  const t = " ".repeat(own.col) + x.slice(own.n);
  return { p: up.t.slice(0, before + n), v: own.col, t, col, up, ...(t === x ? {} : { x }) };
}
function dedent(up: Line, cols: number): Line {
  const x = exact(up);
  const { col = 0 } = up;
  let n = 0;
  let to = 0;
  for (; n < x.length && to < cols && (x[n] === " " || x[n] === "\t"); n++) to += x[n] === " " ? 1 : 4 - ((col + to) % 4);
  return rest(up, " ".repeat(Math.max(0, to - cols)) + x.slice(n), col + cols);
}
function unquote(up: Line): Line | undefined {
  const mark = /^ {0,3}>/.exec(up.t)?.[0].length;
  if (!mark) return;
  const x = up.t.slice(mark);
  const col = (up.col ?? 0) + mark;
  if (x[0] === "\t") return rest(up, " ".repeat(3 - (col % 4)) + x.slice(1), col + 1, mark);
  return x[0] === " " ? rest(up, x.slice(1), col + 1, mark) : rest(up, x, col, mark);
}

const MARKER = /^([ \t]*)([-+*]|\d{1,9}[.)])(?=[ \t]|$)/;
/** Other marks than x are Obsidian's: they count as done, and are kept. */
const BOX = /^\[([ xX\-/><!?*+~])\](?=[ \t]|$)[ \t]*/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))??(?:[ \t]+#+)?[ \t]*$/;
const UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const FENCE = /^( {0,3})(`{3,}(?!.*`)|~{3,})[ \t]*(.*?)[ \t]*$/;
const CALLOUT = /^\[!([^\]|\s][^\]|]*)(?:\|([^\]]*))?\]([+-]?)[ \t]*(.*)$/;
const FOOTNOTE = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*/;
const DEFINITION = /^ {0,3}\[(?!\^)(?:\\.|[^[\]\\])+\]:[ \t]*(?:<[^<>]*>|\S+)(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^()]*\)))?[ \t]*$/;
const DELIMITER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const CONTENTS = /^ {0,3}(?:\[TOC\]|\[\[_TOC_\]\])[ \t]*$/i;
const PAGE = /^ {0,3}<!--\s*page\s+([^\s,]+?)(,\s*from the picture)?\s*-->[ \t]*$/i;
const ADDRESS = String.raw`<[^<>]*>|(?:\\.|[^\s()\\]|\((?:\\.|[^\s()\\])*\))+`;
const EMBED = /^ {0,3}!\[\[([^[\]]+)\]\][ \t]*$/;
const PICTURE = new RegExp(String.raw`^ {0,3}!\[((?:\\.|[^[\]\\])*)\]\([ \t]*(${ADDRESS})(?:[ \t]+"(?:\\.|[^"\\])*")?[ \t]*\)[ \t]*$`);
const CARD = new RegExp(String.raw`^ {0,3}\[((?:\\.|[^[\]\\])+)\]\([ \t]*(${ADDRESS})[ \t]+"card"[ \t]*\)[ \t]*$`);
const IFRAME = /^ {0,3}<iframe\b[^>]*?\ssrc=["']?(https?:\/\/[^"'\s>]+)["']?[^>]*>\s*<\/iframe>[ \t]*$/i;
/** Tags that stand inside a line even when they are alone on it. */
const INLINE_TAG = /^\s*<\/?(?:br|u|b|i|s|em|strong|del|ins|sub|sup|kbd|mark|span|small|code|a|img)\b/i;
const BLOCK_TAG =
  /^ {0,3}<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|meta|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:\s|\/?>|$)/i;
const LONE_TAG = /^ {0,3}(?:<[a-z][a-z0-9-]*(?:\s+[a-z_:][\w:.-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>|<\/[a-z][a-z0-9-]*\s*>)\s*$/i;
/** HTML that goes on to its own end, blank lines or not. */
const CLOSED_HTML: [start: RegExp, end: RegExp][] = [
  [/^ {0,3}<(?:script|pre|style|textarea)(?:\s|>|$)/i, /<\/(?:script|pre|style|textarea)>/i],
  [/^ {0,3}<!--/, /-->/],
  [/^ {0,3}<\?/, /\?>/],
  [/^ {0,3}<!\[CDATA\[/, /\]\]>/],
  [/^ {0,3}<![a-z]/i, />/],
];

const unescape = (t: string) => t.replace(/\\([!-/:-@[-`{-~])/g, "$1");
const address = (t: string) => unescape(t.startsWith("<") ? t.slice(1, -1) : t);
/** "caption|320": a number at the end is the width. */
export function captioned(parts: string[]) {
  const width = /^(\d{1,4})(?:x\d{1,4})?$/.exec(parts.at(-1)?.trim() ?? "");
  const caption = (width ? parts.slice(0, -1) : parts).join("|").trim();
  return { caption, width: width ? Number(width[1]) : null };
}
/** A table row's cells. A pipe with a backslash is part of a cell. */
export function cellsOf(t: string): string[] {
  let row = t.trim();
  if (row.startsWith("|")) row = row.slice(1);
  const cells = [""];
  for (let i = 0; i < row.length; i++) {
    if (row[i] === "\\" && i + 1 < row.length) cells[cells.length - 1] += row[i + 1] === "|" ? (i++, "|") : row[i] + row[++i];
    else if (row[i] === "|") cells.push("");
    else cells[cells.length - 1] += row[i];
  }
  if (cells.length > 1 && blank(cells.at(-1)!)) cells.pop();
  return cells.map((c) => c.trim());
}

/** Without as many spaces at the start as the first line has. */
const outdent = (t: string, n: number) => t.slice(Math.min(n, /^ */.exec(t)![0].length));
export const isRule = (t: string) => RULE.test(t);

type Read = Omit<Block, "gap" | "lines"> & { size: number };
type At = { lines: Line[]; i: number; inItem: boolean };

function fence({ lines, i }: At): Read | undefined {
  const m = FENCE.exec(lines[i].t);
  if (!m) return;
  const end = new RegExp("^ {0,3}" + m[2][0] + "{" + m[2].length + ",}[ \\t]*$");
  let j = i + 1;
  while (j < lines.length && !end.test(lines[j].t)) j++;
  const inside = lines.slice(i + 1, j).map((l) => outdent(exact(l), m[1].length));
  const [, lang, meta] = /^(\S*)\s*(.*)$/.exec(m[3])!;
  const closed = j < lines.length;
  return { kind: "code", attrs: { lang, meta, fence: m[2], closed }, text: inside.join("\n"), size: j - i + (closed ? 1 : 0) };
}
function math({ lines, i }: At): Read | undefined {
  const [, before, rest] = /^( {0,3})\$\$(.*)$/.exec(lines[i].t) ?? [];
  if (rest === undefined) return;
  const one = rest.indexOf("$$");
  if (one >= 0) {
    if (!blank(rest.slice(one + 2)) || blank(rest.slice(0, one))) return;
    return { kind: "math", attrs: { tex: rest.slice(0, one).trim(), one: true }, size: 1 };
  }
  const tex = [rest.trimStart()];
  for (let j = i + 1; j < lines.length; j++) {
    const line = outdent(exact(lines[j]), before.length);
    const end = line.indexOf("$$");
    if (end < 0) {
      tex.push(line);
      continue;
    }
    if (!blank(line.slice(end + 2))) return;
    tex.push(line.slice(0, end));
    return { kind: "math", attrs: { tex: tex.join("\n").replace(/^\s*\n|\s+$/g, ""), one: false }, size: j - i + 1 };
  }
}
function table({ lines, i }: At): Read | undefined {
  if (i + 1 >= lines.length || !DELIMITER.test(lines[i + 1].t) || !(lines[i].t + lines[i + 1].t).includes("|") || indent(lines[i].t).col > 3) return;
  const head = cellsOf(lines[i].t);
  const marks = cellsOf(lines[i + 1].t);
  if (head.length !== marks.length) return;
  let j = i + 2;
  while (j < lines.length && !blank(lines[j].t) && !starts({ lines, i: j, inItem: false }, true, true)) j++;
  const align = marks.map((m): Align => (/^:.*:$/.test(m) ? "center" : m.endsWith(":") ? "right" : m.startsWith(":") ? "left" : null));
  const row = (line: Line): Block => ({ kind: "row", attrs: {}, gap: [], lines: [line], cells: cellsOf(line.t) });
  return { kind: "table", attrs: { align }, head: [lines[i + 1]], children: [lines[i], ...lines.slice(i + 2, j)].map(row), size: j - i };
}
function html({ lines, i }: At, inParagraph = false): Read | undefined {
  const { t } = lines[i];
  const page = PAGE.exec(t);
  if (page) return { kind: "page", attrs: { n: page[1], picture: !!page[2] }, size: 1 };
  const frame = IFRAME.exec(t);
  if (frame) return { kind: "frame", attrs: { url: frame[1].replaceAll("&amp;", "&"), title: "", width: null, look: "frame" }, size: 1 };
  let j = i;
  const closed = CLOSED_HTML.find(([start]) => start.test(t));
  if (closed) while (j < lines.length - 1 && !closed[1].test(lines[j].t)) j++;
  else if (BLOCK_TAG.test(t) || (!inParagraph && LONE_TAG.test(t) && !INLINE_TAG.test(t))) while (j < lines.length - 1 && !blank(lines[j + 1].t)) j++;
  else return;
  return { kind: "raw", attrs: { form: "html" }, text: joined(lines.slice(i, j + 1)), size: j - i + 1 };
}
/** Obsidian's comments. */
function comment({ lines, i }: At): Read | undefined {
  if (!/^ {0,3}%%/.test(lines[i].t)) return;
  for (let j = i; j < lines.length; j++) {
    const from = j === i ? lines[i].t.indexOf("%%") + 2 : 0;
    const end = lines[j].t.indexOf("%%", from);
    if (end < 0) continue;
    if (!blank(lines[j].t.slice(end + 2))) return;
    return { kind: "raw", attrs: { form: "comment" }, text: joined(lines.slice(i, j + 1)), size: j - i + 1 };
  }
}
/** What stands alone on its line. */
function alone({ lines, i }: At): Read | undefined {
  const { t } = lines[i];
  const embed = EMBED.exec(t);
  if (embed) {
    const [target, ...parts] = embed[1].split("|");
    return { kind: "embed", attrs: { target: target.trim(), ...captioned(parts), link: false }, size: 1 };
  }
  const card = CARD.exec(t);
  if (card) return /^https?:\/\//i.test(address(card[2])) ? { kind: "frame", attrs: { url: address(card[2]), title: unescape(card[1]), width: null, look: "card" }, size: 1 } : undefined;
  const picture = PICTURE.exec(t);
  if (!picture) return;
  const to = address(picture[2]);
  const { caption, width } = captioned(unescape(picture[1]).split("|"));
  if (/^https?:\/\//i.test(to)) return { kind: "frame", attrs: { url: to, title: caption, width, look: "frame" }, size: 1 };
  return { kind: "embed", attrs: { target: to, caption, width, link: true }, size: 1 };
}
function heading({ lines, i }: At): Read | undefined {
  const m = HEADING.exec(lines[i].t);
  return m ? { kind: "heading", attrs: { level: m[1].length, underlined: false }, text: (m[2] ?? "").trim(), size: 1 } : undefined;
}

/** Whether what was read so far ends in a paragraph that the next line can go on with. */
function goesOn(own: Line[], inItem: boolean) {
  const { blocks, tail } = cut(own, inItem);
  let last = blocks.at(-1);
  if (tail.length) return false;
  while (last?.children?.length && !last.tail?.length && !last.foot && last.kind !== "table") last = last.children.at(-1);
  return last?.kind === "paragraph" && last.text !== "";
}
const continues = (at: At, own: Line[], inItem: boolean) => !MARKER.test(at.lines[at.i].t) && !starts(at, true) && goesOn(own, inItem);

function quote({ lines, i }: At): Read | undefined {
  const first = unquote(lines[i]);
  if (!first) return;
  const own = [first];
  for (let j = i + 1; j < lines.length; j++) {
    const line = unquote(lines[j]);
    if (line) own.push(line);
    else if (!blank(lines[j].t) && continues({ lines, i: j, inItem: false }, own, false)) own.push({ ...lines[j], p: "", v: 0, s: undefined, up: lines[j] });
    else break;
  }
  const size = own.length;
  const m = CALLOUT.exec(first.t);
  if (!m) {
    const { blocks, lead, tail } = cut(own);
    return { kind: "quote", attrs: {}, children: blocks, lead, tail, size };
  }
  const type = m[1].trim().toLowerCase();
  const toggle = type === "toggle";
  const titled = toggle || m[4].trim() !== "";
  const title: Block = {
    kind: "paragraph",
    attrs: {},
    gap: [],
    text: m[4].trim(),
    lines: [{ p: first.t.slice(0, first.t.length - m[4].length), v: 0, t: m[4], up: first, first: true }],
  };
  const { blocks, lead, tail } = cut(own.slice(1), false, titled);
  const container = { head: titled ? [] : [first], lead, tail, size };
  if (toggle) return { kind: "toggle", attrs: { open: m[3] === "+", html: false, sign: m[3] }, children: [title, ...blocks], ...container };
  if (type === "columns" && !titled && blocks.length && blocks.every((b) => b.kind === "callout" && b.attrs.type === "column" && !b.attrs.titled))
    return {
      kind: "columns",
      attrs: {},
      children: blocks.map((b) => ({ ...b, kind: "column", attrs: { width: Number(/^\d{1,3}$/.exec(b.attrs.meta)?.[0]) || null } })),
      ...container,
    };
  return { kind: "callout", attrs: { type, meta: m[2] ?? "", fold: m[3], titled }, children: titled ? [title, ...blocks] : blocks, ...container };
}
function item({ lines, i, inItem }: At): Read | undefined {
  const line = lines[i];
  const m = MARKER.exec(line.t);
  if (!m) return;
  const start = indent(line.t).col;
  // Further in it is code, unless a list around it goes on.
  if (start > 3 && !inItem) return;
  const after = line.t.slice(m[0].length);
  const space = indent(after, start + m[2].length);
  const empty = space.n === after.length;
  const inner = start + m[2].length + (empty || space.col > 4 ? 1 : space.col);
  const box = BOX.exec(after.slice(space.n));
  const opening = m[0].length + space.n + (box?.[0].length ?? 0);
  const own: Line[] = [{ p: line.t.slice(0, opening), v: 0, t: line.t.slice(opening), up: line, first: true }];
  let between: Line[] = [];
  for (let j = i + 1; j < lines.length; j++) {
    if (blank(lines[j].t)) {
      between.push(dedent(lines[j], inner));
      continue;
    }
    if (indent(lines[j].t).col >= inner) {
      // An empty item ends with a blank line.
      if (empty && between.length && own.length === 1) break;
      own.push(...between, dedent(lines[j], inner));
      between = [];
    } else if (!between.length && continues({ lines, i: j, inItem: true }, own, true)) own.push(dedent(lines[j], inner));
    else break;
  }
  const { blocks, lead, tail } = cut(own, true);
  const number = /^\d+/.exec(m[2])?.[0];
  return {
    kind: "item",
    attrs: {
      list: box ? "todo" : number ? "number" : "bullet",
      done: !!box && box[1] !== " ",
      box: box?.[1] ?? "",
      n: number ? Number(number) : null,
      mark: number ? m[2].slice(-1) : m[2],
      before: m[1],
      after: after.slice(0, space.n),
      boxed: box && number ? number : "",
      inner,
    },
    children: blocks,
    lead,
    tail,
    size: own.length,
  };
}
function footnote({ lines, i }: At): Read | undefined {
  const m = FOOTNOTE.exec(lines[i].t);
  if (!m) return;
  const own: Line[] = [{ p: m[0], v: 0, t: lines[i].t.slice(m[0].length), up: lines[i], first: true }];
  let between: Line[] = [];
  for (let j = i + 1; j < lines.length; j++) {
    if (blank(lines[j].t)) between.push(dedent(lines[j], 4));
    else if (indent(lines[j].t).col >= 4) {
      own.push(...between, dedent(lines[j], 4));
      between = [];
    } else if (!between.length && continues({ lines, i: j, inItem: false }, own, true)) own.push(dedent(lines[j], 4));
    else break;
  }
  const { blocks, lead, tail } = cut(own, true);
  return { kind: "footnote", attrs: { label: m[1] }, children: blocks, lead, tail, size: own.length };
}
/** <details> with its summary at the start, and each of its tags at the end of a line. */
function details({ lines, i }: At): Read | undefined {
  if (!/^ {0,3}<details\b[^>]*>/i.test(lines[i].t)) return;
  let depth = 0;
  let end = i;
  for (; end < lines.length; end++) {
    depth += (lines[end].t.match(/<details\b/gi)?.length ?? 0) - (lines[end].t.match(/<\/details>/gi)?.length ?? 0);
    if (depth <= 0) break;
  }
  if (end >= lines.length || !/^\s*<\/details>\s*$/i.test(lines[end].t)) return;
  let at = i;
  while (at < end && !/<summary>/i.test(lines[at].t)) at++;
  const m = /^(.*<summary>)(.*)(<\/summary>\s*)$/i.exec(lines[at].t);
  const before = [...lines.slice(i, at).map((l) => l.t), m?.[1].replace(/<summary>$/i, "") ?? ""].join(" ");
  if (!m || !/^\s*<details\b[^>]*>\s*$/i.test(before)) return;
  const title: Block = { kind: "paragraph", attrs: {}, gap: [], text: m[2].trim(), lines: [{ p: m[1], v: 0, t: m[2], s: m[3], up: lines[at], first: true }] };
  const inside = lines.slice(at + 1, end).map((up) => ({ ...up, p: "", v: 0, s: undefined, up }));
  const { blocks, tail } = cut(inside, false, true);
  return {
    kind: "toggle",
    attrs: { open: /\sopen\b/i.test(before), html: true, sign: "" },
    children: [title, ...blocks],
    head: lines.slice(i, at),
    tail,
    foot: [lines[end]],
    size: end - i + 1,
  };
}

const joined = (lines: Line[]) => lines.map(exact).join("\n").trimStart();
/** Whether a block other than a paragraph begins here. */
function starts(at: At, inParagraph: boolean, inTable = false): boolean {
  const { t } = at.lines[at.i];
  if (!/^[ \t]*(?:[-+*_#>`~$<%![|]|\d{1,9}[.)])/.test(t) && !t.includes("|") && !DELIMITER.test(at.lines[at.i + 1]?.t ?? "")) return false;
  if (indent(t).col > 3 && !(at.inItem && MARKER.test(t))) return false;
  if (FENCE.test(t) || HEADING.test(t) || RULE.test(t) || /^ {0,3}>/.test(t) || FOOTNOTE.test(t)) return true;
  const m = MARKER.exec(t);
  // In the middle of a paragraph only the start of a list counts as one.
  if (m) return !inParagraph || (/\S/.test(t.slice(m[0].length)) && /^(?:[-+*]|1[.)])$/.test(m[2]));
  return !!(math(at) ?? html(at, inParagraph) ?? comment(at) ?? alone(at) ?? (inTable ? undefined : table(at)));
}
function paragraph({ lines, i, inItem }: At): Read {
  let j = i + 1;
  for (; j < lines.length && !blank(lines[j].t); j++) {
    const under = UNDERLINE.exec(lines[j].t);
    if (under) return { kind: "heading", attrs: { level: under[1][0] === "=" ? 1 : 2, underlined: true }, text: trimmed(lines.slice(i, j)), size: j - i + 1 };
    if (starts({ lines, i: j, inItem }, true)) break;
  }
  return { kind: "paragraph", attrs: {}, text: trimmed(lines.slice(i, j)), size: j - i };
}
const trimmed = (lines: Line[]) =>
  lines
    .map((l) => l.t.trimStart())
    .join("\n")
    .trimEnd();
function code({ lines, i }: At): Read | undefined {
  if (indent(lines[i].t).col < 4) return;
  let j = i + 1;
  let end = j;
  for (; j < lines.length; j++) {
    if (blank(lines[j].t)) continue;
    if (indent(lines[j].t).col < 4) break;
    end = j + 1;
  }
  return {
    kind: "code",
    attrs: { lang: "", meta: "", fence: "", closed: true },
    text: lines
      .slice(i, end)
      .map((l) => exact(dedent(l, 4)))
      .join("\n"),
    size: end - i,
  };
}
const definition = ({ lines, i }: At): Read | undefined =>
  DEFINITION.test(lines[i].t) ? { kind: "raw", attrs: { form: "definition" }, text: lines[i].t.trim(), size: 1 } : undefined;
const contents = ({ lines, i }: At): Read | undefined => (CONTENTS.test(lines[i].t) ? { kind: "contents", attrs: {}, size: 1 } : undefined);
const rule = ({ lines, i }: At): Read | undefined => (RULE.test(lines[i].t) ? { kind: "rule", attrs: {}, size: 1 } : undefined);

const readers = [fence, math, heading, rule, quote, item, table, details, html, comment, footnote, contents, definition, alone, code];
const read = (at: At): Read => {
  for (const reader of readers) {
    const block = reader(at);
    if (block) return block;
  }
  return paragraph(at);
};

/** Blocks from lines. Of the blank lines between two blocks the first only
    parts them, and each further one is an empty paragraph. `after`: a title
    comes before them. */
export function cut(lines: Line[], inItem = false, after = false): Cut {
  const blocks: Block[] = [];
  const empty = (line: Line, gap: Line[] = []): Block => ({ kind: "paragraph", attrs: {}, text: "", lines: [line], gap });
  let i = 0;
  let blanks: Line[] = [];
  let lead: Line[] = [];
  // An item's own line is always there.
  if (inItem && lines.length && blank(lines[0].t)) blocks.push(empty(lines[i++]));
  while (i < lines.length) {
    if (blank(lines[i].t)) {
      blanks.push(lines[i++]);
      continue;
    }
    if (!blocks.length && !after) lead = blanks;
    else for (const [n, line] of blanks.slice(1).entries()) blocks.push(empty(line, n ? [] : [blanks[0]]));
    const { size, ...block } = read({ lines, i, inItem });
    blocks.push({ ...block, gap: lead === blanks || blanks.length > 1 ? [] : blanks, lines: lines.slice(i, i + size) });
    blanks = [];
    i += size;
  }
  return { lead, blocks, tail: blanks };
}

/** A note's text without its properties, as blocks. */
export function cutText(text: string): Cut {
  return cut(
    text.split("\n").map((t): Line => {
      const s = t.endsWith("\r") ? "\r" : undefined;
      const up: Line = { t, p: "", v: 0 };
      return { t: s ? t.slice(0, -1) : t, p: "", v: 0, ...(s ? { s } : {}), up };
    }),
  );
}
