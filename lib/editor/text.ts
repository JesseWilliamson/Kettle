// A note's text as a document for the editor, and back (cloud/NOTES.md). Every
// block carries a number, `src`, that leads to the lines it was read from. A
// block that is still what was read gives those lines back, wherever it stands
// now; around it, whatever its containers had written at the start of each line
// stays too, as long as it is still true. Everything else is written anew and
// read again at once: when it doesn't come out the same, it is written more
// carefully.
import type { Node } from "prosemirror-model";
import { cut, cutText, indent, isRule, type Align, type Block, type Line } from "./blocks";
import { splitFront } from "./front";
import { readInline, seen, writeCell, writeInline, type Definitions } from "./inline";
import { schema } from "./schema";

type Info = { node: Node; block: Block; prev: number | null; home: number };
/** What a note was read from. */
export type Source = {
  text: string;
  front: string;
  doc: Node;
  lead: Line[];
  tail: Line[];
  defs: Definitions;
  /** "\r" where the lines end with it. */
  cr: string;
  infos: Map<number, Info>;
  /** Each line's container. */
  homes: WeakMap<Line, number>;
};
const { nodes } = schema;
let count = 0;

// Reading -------------------------------------------------------------------------
function definitions(blocks: Block[], into: Definitions = {}) {
  for (const { kind, attrs, text, children } of blocks) {
    if (children) definitions(children, into);
    const m = kind === "raw" && attrs.form === "definition" && /^\s*\[((?:\\.|[^[\]\\])+)\]:\s*(?:<([^<>]*)>|(\S+))(?:\s+["'(](.*)["')])?\s*$/.exec(text!);
    if (m) into[m[1].replace(/\s+/g, " ").trim().toLowerCase()] ??= { href: m[2] ?? m[3], title: m[4] ?? "" };
  }
  return into;
}
export const childrenOf = (node: Node) => {
  const all: Node[] = [];
  node.forEach((n) => void all.push(n));
  return all;
};
type Reading = Pick<Source, "infos" | "homes" | "defs">;
function toNode(block: Block, prev: number | null, to: Reading, home = 0): Node {
  const id = ++count;
  const { attrs, text = "" } = block;
  const src = { src: id };
  const inside = () => {
    const first = block.children?.[0]?.lines[0];
    const quoted = ["callout", "toggle"].includes(block.kind) && !attrs.html && first?.first ? [first.up!] : [];
    for (const line of [...(block.head ?? []), ...quoted, ...(block.lead ?? []), ...(block.tail ?? [])]) if (!block.lines.includes(line)) to.homes.set(line, id);
    const all = toNodes(block.children ?? [], to, id);
    return all.length ? all : [nodes.paragraph.create()];
  };
  const plain = text ? schema.text(text) : null;
  const make = (): Node => {
    switch (block.kind) {
      case "paragraph":
        return nodes.paragraph.create(src, readInline(text, to.defs));
      case "heading":
        return nodes.heading.create({ ...src, ...attrs }, readInline(text, to.defs));
      case "item":
        return nodes.item.create({ ...src, list: attrs.list, done: attrs.done, n: attrs.n }, inside());
      case "callout":
        return nodes.callout.create({ ...src, type: attrs.type, meta: attrs.meta, fold: attrs.fold, titled: attrs.titled }, inside());
      case "toggle":
        return nodes.toggle.create({ ...src, open: attrs.open, html: attrs.html }, inside());
      case "quote":
      case "columns":
      case "column":
      case "footnote":
        return nodes[block.kind].create({ ...src, ...attrs }, inside());
      case "code":
        return nodes.code.create({ ...src, lang: attrs.lang, meta: attrs.meta }, plain);
      case "raw":
        return nodes.raw.create({ ...src, ...attrs }, plain);
      case "math":
        return nodes.math.create({ ...src, tex: attrs.tex });
      case "table":
        return toTable(block, id, to);
      default:
        return nodes[block.kind as "embed"].create({ ...src, ...attrs });
    }
  };
  const node = make();
  to.infos.set(id, { node, block, prev, home });
  return node;
}
function toNodes(blocks: Block[], to: Reading, home: number) {
  let prev: number | null = null;
  return blocks.map((block) => {
    for (const line of [...block.gap, ...block.lines]) to.homes.set(line, home);
    const node = toNode(block, prev, to, home);
    prev = node.attrs.src;
    return node;
  });
}
/** A table whose header is empty has none here. */
const headless = (block: Block) => block.children!.length > 1 && block.children![0].cells!.every((c) => !c);
function toTable(block: Block, id: number, to: Reading) {
  const align = block.attrs.align as Align[];
  const rows = block.children!;
  const width = Math.max(...rows.map((r) => r.cells!.length));
  const none = headless(block);
  let prev: number | null = null;
  const made = rows.slice(none ? 1 : 0).map((row, i) => {
    const rowId = ++count;
    const type = i || none ? nodes.cell : nodes.head;
    const cells = Array.from({ length: width }, (_, k) => type.create({ align: align[k] ?? null }, readInline(row.cells![k] ?? "", to.defs)));
    const node = nodes.row.create({ src: rowId }, cells);
    to.infos.set(rowId, { node, block: row, prev, home: id });
    prev = rowId;
    return node;
  });
  return nodes.table.create({ src: id }, made);
}

/** Reads a note's text. */
export function open(text: string): Source {
  const { front, body } = splitFront(text);
  const { blocks, lead, tail } = cutText(body);
  const source: Source = {
    text,
    front,
    doc: nodes.doc.create(null, nodes.paragraph.create()),
    lead: blocks.length ? lead : [],
    tail: blocks.length ? tail : [],
    defs: definitions(blocks),
    cr: /\r\n/.test(text) ? "\r" : "",
    infos: new Map(),
    homes: new WeakMap(),
  };
  if (blocks.length) source.doc = nodes.doc.create(null, toNodes(blocks, source, 0));
  return source;
}
/** Blocks that come from nowhere, for what is pasted or put in. */
export function parse(text: string, defs?: Definitions): Node[] {
  const { blocks } = cutText(text.replace(/\r\n?/g, "\n"));
  const to: Reading = { infos: new Map(), homes: new WeakMap(), defs: { ...defs, ...definitions(blocks) } };
  return toNodes(blocks, to, 0).map(loose);
}
/** The block without its tie to the text it was read from. */
export function loose(node: Node): Node {
  if (node.isInline) return node;
  const content = node.isTextblock ? node.content : childrenOf(node).map(loose);
  return node.type.create("src" in node.attrs ? { ...node.attrs, src: null } : node.attrs, content, node.marks);
}

// Comparing -----------------------------------------------------------------------
export const isEmpty = (node: Node | null | undefined) => node?.type === nodes.paragraph && !seen(childrenOf(node));
/** Without the empty paragraphs that can't be written: those at the end, and at
    the start where no line is a container's own. */
function said(parent: Node, empty: (node: Node) => boolean = isEmpty) {
  const list = childrenOf(parent);
  // Nor after an item's empty first line: there it would end.
  if (parent.type === nodes.item && empty(list[0])) while (list[1] && empty(list[1])) list.splice(1, 1);
  const own = parent.type === nodes.item || parent.type === nodes.footnote || isTitled(parent);
  let end = list.length;
  while (end && empty(list[end - 1])) end--;
  let start = 0;
  while (!own && start < end && empty(list[start])) start++;
  return end > start ? list.slice(start, end) : parent.type === nodes.doc ? [] : list.slice(0, 1);
}
export const isTitled = (node: Node) => node.type === nodes.toggle || (node.type === nodes.callout && node.attrs.titled && node.firstChild!.type === nodes.paragraph && !isEmpty(node.firstChild));
/** What the text says of a block, apart from how it is written. */
function facts(node: Node) {
  const { type, attrs } = node;
  switch (type) {
    case nodes.callout:
      return [attrs.type, attrs.meta, attrs.fold, isTitled(node)];
    case nodes.heading:
      return [attrs.level];
    case nodes.item:
      return [attrs.list, attrs.list === "todo" && attrs.done];
    case nodes.cell:
    case nodes.head:
      return [];
    // A column's alignment is that of its first cell.
    case nodes.table:
      return childrenOf(node.firstChild!).map((c) => c.attrs.align);
    case nodes.math:
      return [attrs.tex.replaceAll("$$", "$ $").replace(/^\s*\n|\s+$/g, "")];
    // A card without a title says where it leads.
    case nodes.frame:
      return [attrs.url, attrs.look, attrs.width, attrs.look === "card" ? attrs.title || hostOf(attrs.url) : attrs.title];
    default: {
      const { src: _, underlined: _u, ...rest } = attrs;
      return Object.values(rest);
    }
  }
}
/** What stands alone in its paragraph is read as a block. */
function alone(node: Node): Node {
  if (node.type !== nodes.paragraph) return node;
  const [only, ...more] = childrenOf(node).filter((n) => !n.isText || n.text!.trim());
  if (!only || more.length || !(only.type === nodes.bit || (only.type === nodes.formula && only.attrs.big))) return node;
  const { blocks } = cutText(writeInline(node));
  return blocks.length === 1 && blocks[0].kind !== "paragraph" ? toNode(blocks[0], null, { infos: new Map(), homes: new WeakMap(), defs: {} }) : node;
}
/** Whether two blocks read the same. */
export function alike(one: Node, two: Node): boolean {
  if (one === two) return true;
  const [a, b] = one.type === two.type ? [one, two] : [alone(one), alone(two)];
  if (a.type !== b.type || JSON.stringify(facts(a)) !== JSON.stringify(facts(b))) return false;
  if (a.type.spec.code) return a.textContent === b.textContent;
  if (a.inlineContent) return seen(childrenOf(a)) === seen(childrenOf(b));
  const [x, y] = a.type === nodes.table || a.type === nodes.row ? [childrenOf(a), childrenOf(b)] : [said(a), said(b)];
  return x.length === y.length && x.every((n, i) => alike(n, y[i]));
}

// Writing -------------------------------------------------------------------------
/** A line to be written, and the one it stands for, if any. `x` is as in a
    Line. `soft`: spaces at its start mean nothing. */
type Out = { t: string; x?: string; at?: Line; soft?: boolean };
/** How much is taken over: everything that still holds; only the blocks' own
    lines; or nothing. */
type Care = 0 | 1 | 2;
const blankAt = ({ node }: Info) => node.type === nodes.paragraph && !node.content.size;
const out = (lines: Line[]): Out[] => lines.map((at) => ({ t: at.t, x: at.x, at }));

/** New lines beside the old ones they replace: those that are the same at the start and at the end, and the first. */
function placed(next: string[], old: Line[] | undefined, soft = true): Out[] {
  if (!old) return next.map((t) => ({ t }));
  const same = (t: string, { x, t: was }: Line) => t === (x ?? was);
  let top = 0;
  while (top < Math.min(next.length, old.length) && same(next[top], old[top])) top++;
  let end = 0;
  while (end < Math.min(next.length, old.length) - top && same(next.at(-1 - end)!, old.at(-1 - end)!)) end++;
  return next.map((t, i) => {
    const at = i < top || (i === top && i < old.length - end) ? old[i] : i >= next.length - end ? old[old.length - next.length + i] : undefined;
    if (at && same(t, at)) return { t: at.t, x: at.x, at, soft };
    return { t: soft && at && t.trim() ? /^[ \t]*/.exec(at.t)![0] + t.trimStart() : t, at, soft };
  });
}

class Writer {
  private source: Source;
  private care: Care;
  /** Blocks whose links lead elsewhere since a definition changed, and what they are in. */
  private stale: Set<Node>;
  constructor(source: Source, care: Care = 0, stale = new Set<Node>()) {
    this.source = source;
    this.care = care;
    this.stale = stale;
  }
  /** What the block was read from, if it is still tied to it. */
  info(node: Node): Info | undefined {
    const info = node.attrs.src === null ? undefined : this.source.infos.get(node.attrs.src);
    return info && (info.node.type === node.type || (info.node.inlineContent && node.inlineContent && !node.type.spec.code)) ? info : undefined;
  }
  unchanged(node: Node) {
    const info = this.info(node);
    return info && (info.node === node || info.node.eq(node)) && !this.stale.has(node) ? info : undefined;
  }

  /** An empty paragraph, or one that will be. */
  empty = (node: Node) => node.type === nodes.paragraph && (!node.content.size || (!this.unchanged(node) && isEmpty(node)));

  /** The number an item is written with. One that was there keeps its own: what
      is shown counts from the first of a row. */
  number(node: Node, before: Node | undefined, last: number): number {
    if (!isNumbered(node)) return 0;
    const { n } = node.attrs;
    const info = this.info(node);
    if (isNumbered(before)) return info && n !== null ? n : last + 1;
    return n !== null && !(info && isNumbered(this.source.infos.get(info.prev ?? 0)?.node)) ? n : 1;
  }
  /** The block's lines, as its container sees them. */
  lines(node: Node, flat = false, number = node.attrs.n): Out[] {
    const same = this.unchanged(node);
    if (same && this.care < 2 && !(flat && same.block.lines.length > 1) && !(isNumbered(node) && number !== node.attrs.n)) return out(same.block.lines);
    const info = this.care < 2 ? this.info(node) : undefined;
    const old = info?.block.kind === node.type.name ? info.block : undefined;
    switch (node.type) {
      case nodes.paragraph:
        return placed(this.paragraph(node, flat), info?.block.lines);
      case nodes.heading:
        return this.heading(node, info);
      case nodes.item:
        return this.item(node, old, number);
      case nodes.quote: {
        const [first, ...rest] = this.inner(node, old);
        return this.quoted([/^\[!/.test(first.t) ? { ...first, t: "\\" + first.t } : first, ...rest], old);
      }
      case nodes.callout:
      case nodes.toggle:
        return node.attrs.html ? this.details(node, old) : this.callout(node, old);
      case nodes.columns:
        return this.quoted([{ t: "[!columns]", at: old?.head?.[0] }, ...this.inner(node, old)], old);
      case nodes.column: {
        const { width } = node.attrs;
        const kept = old && old.attrs.width === width ? old.head![0].t : `[!column${width ? "|" + width : ""}]`;
        return this.quoted([{ t: kept, at: old?.head?.[0] }, ...this.inner(node, old)], old);
      }
      case nodes.footnote:
        return this.opened(this.inner(node, old), !this.care && old?.attrs.label === node.attrs.label ? old!.children![0].lines[0].p : `[^${node.attrs.label}]: `, "    ", old);
      case nodes.table:
        return this.table(node, old);
      case nodes.code:
        return placed(this.shifted(this.code(node, old), old), old?.lines, false);
      case nodes.raw:
        return placed(this.raw(node), old?.lines, false);
      default:
        return placed(this.shifted(this.atom(node, old), old), old?.lines, node.type !== nodes.math);
    }
  }
  /** Lines with the spaces that the block's first line had. */
  private shifted(lines: string[], old?: Block) {
    const lead = old?.attrs.fence === "" ? "" : /^ */.exec(old?.lines[0].t ?? "")![0];
    return lead ? lines.map((t) => (t ? lead + t : t)) : lines;
  }
  /** Lines inside a container: its blocks and what is between them. */
  private inner(node: Node, old?: Block): Out[] {
    const all = said(node, this.empty);
    const lines: Out[] = [];
    const titled = isTitled(node);
    if (!this.care && old?.lead?.length && old.children![0] && this.info(all[0])?.block === old.children![0]) lines.push(...out(old.lead));
    let number = 0;
    for (const [i, child] of all.entries()) {
      if (i) lines.push(...this.gap(all[i - 1], child, node, i));
      number = this.number(child, all[i - 1], number);
      lines.push(...this.lines(child, titled && !i, number));
    }
    if (!this.care && old?.tail?.length) lines.push(...out(old.tail));
    return lines;
  }
  /** The blank lines between two blocks. */
  gap(before: Node, node: Node, parent?: Node, i = 1): Out[] {
    const info = this.info(node);
    // As it was, if both were there and neither was an empty line or is one now.
    const was = info && info.home === (parent?.attrs.src ?? 0) && info.prev !== null && info.prev === before.attrs.src ? this.source.infos.get(info.prev) : undefined;
    if (!this.care && was && this.empty(node) === blankAt(info!) && this.empty(before) === blankAt(was)) return out(info!.block.gap);
    const lines = (n: number): Out[] => Array.from({ length: n }, () => ({ t: "" }));
    // The line of a title, or of an item's mark, is always there.
    const own = i === 1 && !!parent && (parent.type === nodes.item || parent.type === nodes.footnote || isTitled(parent));
    if (this.empty(node)) return lines(this.empty(before) && !own ? 0 : 1);
    // An empty paragraph is a blank line of its own.
    if (this.empty(before) || (own && isTitled(parent!))) return [];
    if (this.care > 1) return lines(1);
    if (node.type === nodes.item) {
      // Numbers right under bullets would read as words of the last one elsewhere.
      if (before.type === nodes.item) return lines(this.spaced(before, node) || (before.attrs.list === "number") !== (node.attrs.list === "number") ? 1 : 0);
      // Only the start of a list can follow a line of words at once.
      const starts = !this.empty(node.firstChild!) && this.number(node, before, 0) < 2;
      if (parent?.type === nodes.item && i === 1 && before.type === nodes.paragraph) return lines(starts ? 0 : 1);
    }
    const row = (n: Node) => n.type === nodes.footnote || (n.type === nodes.raw && n.attrs.form === "definition");
    return lines(row(before) && row(node) && before.type === node.type ? 0 : 1);
  }
  /** Whether the list around has blank lines between its items. */
  private spaced(before: Node, node: Node) {
    for (const item of [node, before]) {
      const info = this.info(item);
      const prev = info && info.prev !== null ? this.source.infos.get(info.prev) : undefined;
      if (prev?.block.kind === "item") return info!.block.gap.length > 0;
    }
    return false;
  }
  /** Lines with what a container writes in front of them. */
  private lift(line: Out, prefix: string, old?: Block): Out {
    const { t, at, soft } = line;
    if (at && !at.first && !this.care && old && this.mine(at, old) && !t.trim() === !at.t.trim()) {
      const { p, v, s = "", up } = at;
      const lifted = (t: string): Out => ({ t: t + s, at: up, ...(up?.x !== undefined && t + s === up.t ? { x: up.x } : {}) });
      if (!t.slice(0, v).trim()) return lifted(p + t.slice(v));
      if (!/^\s/.test(t) && p.endsWith(" ".repeat(v))) return lifted(p.slice(0, -v) + t);
      if (!/^\s/.test(t) && soft) return lifted(p + t);
    }
    // The first space after > is part of the mark.
    const own = line.x ?? t;
    return { t: own ? prefix + (prefix.endsWith(">") && /^\s/.test(own) ? " " : "") + own : prefix.trimEnd() };
  }
  /** Whether the line was cut from this container. */
  private mine(line: Line, old: Block) {
    const home = this.source.homes.get(line);
    return home !== undefined && this.source.infos.get(home)?.block === old;
  }
  /** A container that opens with something on its first line. */
  private opened(lines: Out[], opening: string, pad: string, old?: Block): Out[] {
    return lines.map((line, i) => (i ? this.lift(line, pad, old) : { t: spaced(opening, line.t), at: old?.lines[0] }));
  }
  private quoted(lines: Out[], old?: Block): Out[] {
    const first = old && [...(old.head ?? []), ...(old.children?.[0]?.lines ?? [])][0];
    const at = first?.first ? first.up : first;
    const prefix = at && /^ {0,3}> ?$/.test(at.p) && at.t.trim() ? at.p : "> ";
    return lines.map((line) => this.lift(line, prefix, old));
  }
  private callout(node: Node, old?: Block): Out[] {
    const { type, meta, fold, open } = node.attrs;
    const titled = isTitled(node);
    const lines = this.inner(node, old);
    const same =
      old && (node.type === nodes.toggle ? old.attrs.open === open : old.attrs.type === type && old.attrs.meta === meta && old.attrs.fold === fold && old.attrs.titled === titled);
    const opening = node.type === nodes.toggle ? `[!toggle]${open ? "+" : "-"}` : `[!${type}${meta ? "|" + meta : ""}]${fold}`;
    if (!titled) return this.quoted([{ t: same ? old.head![0].t : opening, at: old?.head?.[0] }, ...lines], old);
    const [title, ...rest] = lines;
    const was = old?.children![0].lines[0];
    const words = spaced(same && was?.first ? was.p : opening, title.t);
    return this.quoted([{ t: words.trimEnd(), at: was?.first ? was.up : old?.head?.[0] }, ...rest], old);
  }
  private details(node: Node, old?: Block): Out[] {
    const [title, ...rest] = this.inner(node, old);
    const kept = !this.care && old?.head && old.foot;
    const was = old?.children![0].lines[0];
    const top = kept && was ? [...out(old.head!), { t: was.p + title.t + was.s, at: was.up }] : [{ t: "<details>" }, { t: `<summary>${title.t}</summary>` }, { t: "" }];
    return [...top, ...rest.map((l) => this.lift(l, "", old)), ...(kept ? out(old.foot!) : [{ t: "" }, { t: "</details>" }])];
  }
  private item(node: Node, old: Block | undefined, number: number): Out[] {
    const { list, done } = node.attrs;
    const a = old?.attrs;
    const same = a && a.list === list && a.done === done && (list !== "number" || a.n === number);
    const was = old?.children![0].lines[0];
    let opening: string;
    if (same && was?.first && !this.care) opening = was.p;
    else {
      const mark = list === "number" ? (number ?? 1) + (a?.list === "number" ? a.mark : ".") : a && a.list !== "number" && !a.boxed ? a.mark : "-";
      opening = (this.care ? "" : (a?.before ?? "")) + mark + (this.care || !/^ {1,4}$/.test(a?.after ?? "") ? " " : a!.after);
      if (list === "todo") opening += `[${done ? (a?.done && a.box) || "x" : " "}] `;
    }
    const [first, ...rest] = this.inner(node, old);
    // Words that would be taken for a box, and a rule that would swallow the mark.
    let { t } = first;
    if (list !== "todo" && /^\[.\](?:\s|$)/u.test(t)) t = "\\" + t;
    if (isRule(opening + t)) t = "___";
    // How the lines below were indented, such as with a tab.
    const width = same && !this.care ? a.inner : opening.replace(/\[[^\]]\][ \t]*$/, "").length;
    const pad = (!this.care && old && this.padding(old)) || " ".repeat(width);
    return this.opened([{ ...first, t }, ...rest], opening, pad, old);
  }
  private padding(old: Block) {
    for (const child of old.children!)
      for (const { first, p, v, t } of child.lines) if (!first && !v && t.trim() && /^[ \t]+$/.test(p) && indent(p).col === old.attrs.inner) return p;
  }
  private paragraph(node: Node, flat: boolean): string[] {
    const text = writeInline(node, { flat, defs: this.source.defs, safe: this.care > 1 });
    const lines = text.split("\n");
    if (!text || flat) return lines;
    // What would begin another block at the start of a line gets a backslash.
    const want = lines.length > 1 ? seen(readInline(text, this.source.defs)) : "";
    const guard = (i: number) => {
      const ways = guarded(lines[i]);
      for (const way of ways) {
        lines[i] = way;
        if (lines.length === 1 || seen(readInline(lines.join("\n"), this.source.defs)) === want) break;
      }
      return ways.length > 0;
    };
    // These begin something as soon as their end follows, even much later.
    lines.forEach((t, i) => /^\s*(?:\$\$(?!.*\$\$)|%%(?!.*%%)|<details)/i.test(t) && guard(i));
    for (let tries = 0; tries <= 2 * lines.length; tries++) {
      const { blocks } = cut(lines.map((t) => ({ t, p: "", v: 0 })));
      const k = blocks.findIndex((b) => b.kind !== "paragraph");
      if (k < 0) break;
      let i = blocks.slice(0, k).reduce((n, b) => n + b.gap.length + b.lines.length, blocks[k].gap.length);
      if (["embed", "frame", "math", "contents"].includes(blocks[k].kind)) {
        if (lines.length === 1 && blocks[k].kind !== "contents") break;
        // A picture stays in its paragraph when it isn't alone on its line.
        const size = blocks[k].lines.length;
        const from = Math.max(0, i - 1);
        const to = i + size + (i ? 0 : 1);
        lines.splice(from, to - from, lines.slice(from, to).map((l, n) => (n < to - from - 1 ? l.replace(/(?<!\\)((?:\\\\)*)\\$| +$/, "$1") : l)).join("<br>"));
        continue;
      }
      if (blocks[k].kind === "table") i++;
      else if (blocks[k].attrs.underlined) i += blocks[k].lines.length - 1;
      if (!guard(i)) break;
    }
    return lines;
  }
  private heading(node: Node, info?: Info): Out[] {
    const { level, underlined } = node.attrs;
    const under = info?.block.kind === "heading" && info.block.attrs.underlined && info.block.attrs.level === level ? info.block.lines.at(-1)! : undefined;
    if (underlined && under && !this.care) {
      const text = writeInline(node, { defs: this.source.defs });
      if (text) return [...placed(text.split("\n"), info!.block.lines.slice(0, -1)), { t: under.t, at: under }];
    }
    const text = writeInline(node, { flat: true, defs: this.source.defs });
    // Signs at the end would be taken for the heading's own.
    const safe = text.replace(/(^|\s)(#+)$/, (_, space, signs) => space + "\\" + signs);
    return placed([("#".repeat(level) + " " + safe).trimEnd()], info?.block.lines.slice(0, 1));
  }
  private table(node: Node, old?: Block): Out[] {
    const rows = childrenOf(node);
    const width = rows[0].childCount;
    const line = (cells: string[]) => "| " + cells.join(" | ") + " |";
    const head = rows[0].firstChild?.type === nodes.head;
    const align = childrenOf(rows[0]).map((c): Align => c.attrs.align);
    const marks = { left: ":--", center: ":-:", right: "--:" };
    const oldWidth = old && Math.max(...old.children!.map((r) => r.cells!.length));
    const kept = old && !this.care && oldWidth === width;
    const same = kept && old.attrs.align.length === width && align.every((a, k) => a === old.attrs.align[k]);
    const delimiter: Out = same ? { t: old.head![0].t, at: old.head![0] } : { t: line(align.map((a) => (a ? marks[a] : "---"))), at: old?.head?.[0] };
    const written = rows.map((row): Out => {
      const was = this.unchanged(row);
      const at = this.info(row)?.block.lines[0];
      // The header has as many cells as the marks below it.
      if (was && this.care < 2 && kept && (row !== rows[0] || !head || was.block.cells!.length === width)) return { t: was.block.lines[0].t, at };
      return { t: line(childrenOf(row).map((c) => writeCell(c, this.source.defs))), at };
    });
    if (head) return [written[0], delimiter, ...written.slice(1)];
    const none = kept && headless(old) && old.children![0].cells!.length === width ? old.children![0].lines[0] : undefined;
    return [none ? { t: none.t, at: none } : { t: line(Array.from({ length: width }, () => "")) }, delimiter, ...written];
  }
  private code(node: Node, old?: Block): string[] {
    const text = node.textContent;
    const { lang, meta } = node.attrs;
    const lines = text.split("\n");
    if (old && !old.attrs.fence && !lang && !this.care && text.trim()) return lines.map((l) => (l ? "    " + l : ""));
    const first = (old?.attrs.fence || "```")[0];
    const longest = Math.max(2, ...(text.match(first === "`" ? /^\s*`+/gm : /^\s*~+/gm) ?? []).map((m) => m.trim().length));
    const info = [lang, meta].filter(Boolean).join(" ");
    const sign = info.includes("`") ? "~" : first;
    const fence = sign.repeat(Math.max(longest + 1, old?.attrs.fence.length || 3));
    return [(fence + info).trimEnd(), ...(text ? lines : []), fence];
  }
  private raw(node: Node): string[] {
    const text = node.textContent;
    // What never ends would swallow everything below.
    const open = this.care > 1 && /^\s*<(?:(!--)|(script|pre|style|textarea)\b)/i.exec(text);
    const end = open && (open[1] ? "-->" : `</${open[2]}>`);
    return [...text.split("\n"), ...(end && !text.toLowerCase().includes(end.toLowerCase()) ? [end] : [])];
  }
  private atom(node: Node, old?: Block): string[] {
    const { attrs } = node;
    const words = (text: string) => text.replace(/\s+/g, " ").trim();
    switch (node.type) {
      case nodes.math: {
        const tex = attrs.tex.replaceAll("$$", "$ $").replace(/^\s*\n|\s+$/g, "");
        return old?.attrs.one && tex && !tex.includes("\n") ? [`$$${tex}$$`] : ["$$", ...(tex ? tex.split("\n") : []), "$$"];
      }
      case nodes.embed: {
        const parts = [words(attrs.caption), attrs.width ? String(attrs.width) : ""].filter(Boolean);
        if (attrs.link) return [`![${escapeWords(parts.join("|"))}](${addressed(attrs.target)})`];
        return [`![[${[attrs.target, ...parts.map((p) => p.replace(/[[\]]/g, " ").trim())].join("|")}]]`];
      }
      case nodes.frame: {
        const title = words(attrs.title);
        if (attrs.look === "card") return [`[${escapeWords(title || hostOf(attrs.url))}](${addressed(attrs.url)} "card")`];
        return [`![${escapeWords([title, attrs.width ? String(attrs.width) : ""].filter(Boolean).join("|"))}](${addressed(attrs.url)})`];
      }
      case nodes.page:
        return [pageMark(attrs.n, attrs.picture)];
      case nodes.contents:
        return ["[TOC]"];
      default:
        return ["---"];
    }
  }

  /** A block at the top of the note, as carefully written as it takes. */
  checked(node: Node, number: number): Out[] {
    if (this.unchanged(node)?.home === 0 && (!isNumbered(node) || number === node.attrs.n)) return this.lines(node);
    let all = checkedBefore.get(node);
    if (all?.infos !== this.source.infos || all.number !== number || this.stale.has(node)) checkedBefore.set(node, (all = { infos: this.source.infos, number, lines: this.write(node, number) }));
    return all.lines;
  }
  private write(node: Node, number: number): Out[] {
    let least: Out[] | undefined;
    for (const care of [0, 1, 2] as const) {
      const lines = new Writer(this.source, care, this.stale).lines(node, false, number);
      const { blocks } = cut(lines.map(({ t }) => ({ t, p: "", v: 0 })));
      const read = toNodes(blocks, { infos: new Map(), homes: new WeakMap(), defs: this.source.defs }, 0);
      if (read.length === 1 && alike(read[0], node)) return lines;
      least ??= lines;
    }
    // Such as HTML that isn't any more: then what changes least.
    return least!;
  }
}
const checkedBefore = new WeakMap<Node, { infos: Source["infos"]; number: number; lines: Out[] }>();
const isNumbered = (node?: Node) => node?.type === nodes.item && node.attrs.list === "number";

const spaced = (opening: string, words: string) => (words.trim() && !/\s$/.test(opening) ? opening + " " + words : opening + words);
/** Ways to keep a line from beginning a block. */
function guarded(line: string): string[] {
  if (/^\s*\d{1,9}[.)](?:\s|$)/.test(line)) return [line.replace(/[.)]/, "\\$&")];
  if (/^\s*\[(?:\\.|[^[\]\\])+\]:/.test(line)) return [line.replace("]:", "]\\:")];
  const m = /^(\s*)(([!-/:-@[\]-`{-~])\3*)/.exec(line);
  return m ? [m[1] + "\\" + line.slice(m[1].length), m[1] + m[2].replace(/./g, "\\$&") + line.slice(m[0].length)] : [];
}
/** As lib/pdf writes it. */
const pageMark = (page: string, picture: boolean) => `<!-- page ${page}${picture ? ", from the picture" : ""} -->`;
const escapeWords = (text: string) => text.replace(/[\\[\]]/g, "\\$&");
const addressed = (url: string) => (/[\s<>()\\"]/.test(url) ? `<${url.replace(/[<>\n]/g, encodeURIComponent).replaceAll("\\", "\\\\")}>` : url);
export function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** The note's text for this document. What wasn't changed since `open` comes out as it was. */
export function write(doc: Node, source: Source): string {
  if (doc === source.doc || doc.eq(source.doc)) return source.text;
  const { stale, defs } = redefined(doc, source);
  if (stale.size) source = { ...source, defs };
  const writer = new Writer(source, 0, stale);
  const all = said(doc, writer.empty);
  if (!all.length) return source.front;
  // How firmly a block has to be told apart from the next: 1 a blank line, 2
  // written with care, 3 even if it is where it was.
  const firm = new Map<number, number>();
  const settled = (i: number) => {
    const info = writer.unchanged(all[i]);
    return info?.home === 0 && info.prev === (all[i - 1]?.attrs.src ?? null);
  };
  for (let tries = 0; ; tries++) {
    const lines: Out[] = [];
    const spans: { from: number; to: number; i: number }[] = [];
    let number = 0;
    all.forEach((node, i) => {
      number = writer.number(node, all[i - 1], number);
      if (i) {
        const gap = writer.gap(all[i - 1], node);
        lines.push(...(gap.length || !firm.get(i - 1) || writer.empty(node) || writer.empty(all[i - 1]) ? gap : [{ t: "" }]));
      }
      const own = (firm.get(i) ?? 0) > (settled(i) ? 2 : 1) ? new Writer(source, 2, stale).lines(node, false, number) : writer.checked(node, number);
      if (!writer.empty(node)) spans.push({ from: lines.length, to: lines.length + own.length, i });
      lines.push(...own);
    });
    const whole = [...out(source.lead), ...lines, ...out(source.tail)];
    const mine = (at?: Line) => at && (source.homes.get(at) === 0 || source.lead.includes(at) || source.tail.includes(at));
    const text = source.front + whole.map(({ t, at }, i) => t + (mine(at) ? (at!.s ?? "") : i < whole.length - 1 ? source.cr : "")).join("\n");
    const wrong = tries < 40 ? misread(lines, spans) : undefined;
    // A rule on the first line could be taken for the start of properties.
    if (wrong === undefined) return !source.front && splitFront(text).front ? text.replace(/^---/, "***") : text;
    // In a long row of such blocks each would take its time.
    for (const span of [spans[wrong], spans[wrong + 1]]) if (span) firm.set(span.i, tries > 6 ? 3 : (firm.get(span.i) ?? 0) + 1);
  }
}
/** The first block that isn't read from exactly the lines written for it. Each
    is known to be right by itself. */
function misread(lines: Out[], spans: { from: number; to: number; i: number }[]) {
  const { blocks, lead } = cut(lines.map(({ t }) => ({ t, p: "", v: 0 })));
  let line = lead.length;
  let n = 0;
  for (const block of blocks) {
    line += block.gap.length;
    const from = line;
    line += block.lines.length;
    if (block.kind === "paragraph" && !block.text) continue;
    const span = spans[n++];
    if (!span) return spans.length - 1;
    // Blank lines at the end of code or HTML that never ends are its own.
    if (from !== span.from || line !== span.to) return from < span.from && n > 1 ? n - 2 : n - 1;
  }
  return n < spans.length ? n : undefined;
}
/** The definitions of links as they are now, and the blocks that this changes. */
function redefined(doc: Node, source: Source) {
  const stale = new Set<Node>();
  const text: string[] = [];
  doc.descendants((n) => {
    if (n.type === nodes.raw && n.attrs.form === "definition") text.push(n.textContent);
    return !n.isTextblock;
  });
  const defs = definitions(cutText(text.join("\n")).blocks);
  if (JSON.stringify(defs) === JSON.stringify(source.defs)) return { stale, defs };
  const check = (node: Node, text?: string): boolean => {
    let found = false;
    const block = source.infos.get(node.attrs.src)?.block;
    if (node.isTextblock) {
      const was = text ?? block?.text;
      found = !node.type.spec.code && !!was?.includes("[") && seen(readInline(was, defs)) !== seen(childrenOf(node));
    } else node.forEach((n, _, i) => void (found = check(n, block?.cells?.[i]) || found));
    if (found) stale.add(node);
    return found;
  };
  check(doc);
  return { stale, defs };
}
/** Some blocks of a note as Markdown. */
export const writeBlocks = (blocks: readonly Node[], source?: Source): string => {
  const from = source ?? { ...open(""), cr: "" };
  return write(nodes.doc.create(null, blocks.length ? [...blocks] : [nodes.paragraph.create()]), { ...from, front: "", text: "", lead: [], tail: [], doc: open("").doc });
};
