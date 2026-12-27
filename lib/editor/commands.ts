// What keys, menus and the handle do to a note's blocks. Nothing here needs a
// browser. A block that isn't changed keeps its `src`, and with it its text.
import { exitCode, newlineInCode, splitBlockAs, chainCommands } from "prosemirror-commands";
import type { Mark, MarkType, Node, ResolvedPos } from "prosemirror-model";
import { NodeSelection, Selection, TextSelection, type Command, type EditorState, type Transaction } from "prosemirror-state";
import { isInTable } from "prosemirror-tables";
import { isText, schema, type Color } from "./schema";
import { areBlocks, BlockSelection, blocksBetween, blocksOf, cursorAt, isContainer, isCursor, isHeaded, nodesOf, removeBlocks } from "./selection";
import { childrenOf, isTitled, loose } from "./text";

const { nodes, marks } = schema;
const paragraph = (content?: Node[] | Node["content"]) => nodes.paragraph.create(null, content as any);
/** Whether a toggle shows what is in it; folds.ts knows. */
export type IsOpen = (state: EditorState, pos: number) => boolean;

// Turning into something else ------------------------------------------------------
export type Look =
  | { to: "text" }
  | { to: "heading"; level: number }
  | { to: "bullet" | "number" | "todo" }
  | { to: "toggle" | "quote" | "code" | "math" }
  | { to: "callout"; type?: string };
/** What a block looks like, or null for one that can't be turned into another. */
export function lookOf(node: Node): Look | null {
  switch (node.type) {
    case nodes.paragraph:
      return { to: "text" };
    case nodes.heading:
      return { to: "heading", level: node.attrs.level };
    case nodes.item:
      return { to: node.attrs.list };
    case nodes.toggle:
    case nodes.quote:
    case nodes.code:
    case nodes.math:
      return { to: node.type.name as "toggle" };
    case nodes.callout:
      return { to: "callout", type: node.attrs.type };
    default:
      return null;
  }
}
export const sameLook = (a: Look | null, b: Look) => !!a && a.to === b.to && (a.to !== "heading" || a.level === (b as { level: number }).level);

const lines = (text: string) =>
  text.split("\n").flatMap((line, i) => [...(i ? [nodes.break.create()] : []), ...(line ? [schema.text(line)] : [])]);
/** The block's own words, as a paragraph, and the blocks in it. */
function parts(node: Node): { head: Node | null; rest: Node[] } {
  switch (node.type) {
    case nodes.paragraph:
      return { head: node, rest: [] };
    case nodes.heading:
      return { head: paragraph(node.content), rest: [] };
    case nodes.code:
    case nodes.raw:
      return { head: paragraph(lines(node.textContent)), rest: [] };
    case nodes.math:
      return { head: paragraph(lines(node.attrs.tex)), rest: [] };
    default: {
      if (!isContainer(node)) return { head: null, rest: [node] };
      const [first, ...rest] = childrenOf(node);
      return first.type === nodes.paragraph ? { head: first, rest } : { head: null, rest: [first, ...rest] };
    }
  }
}
/** The words of a paragraph without their styles, for code. */
export const plainWords = (node: Node) => node.textBetween(0, node.content.size, "\n", (n) => (n.type === nodes.formula ? n.attrs.tex : (n.type.spec.leafText?.(n) ?? "")));
function make(look: Look, { head, rest }: { head: Node | null; rest: Node[] }): Node[] {
  const own = head ?? paragraph();
  switch (look.to) {
    case "text":
      return head ? [head, ...rest] : rest;
    case "heading":
      return [nodes.heading.create({ level: look.level }, own.content), ...rest];
    case "bullet":
    case "number":
    case "todo":
      return [nodes.item.create({ list: look.to }, [own, ...rest])];
    case "toggle":
      return [nodes.toggle.create({ open: true }, [own, ...rest])];
    case "quote":
      return [nodes.quote.create(null, head ? [head, ...rest] : rest)];
    case "callout":
      return [nodes.callout.create({ type: look.type ?? "note" }, head ? [head, ...rest] : rest)];
    case "code": {
      const text = plainWords(own);
      return [nodes.code.create(null, text ? schema.text(text) : null), ...rest];
    }
    case "math":
      return [nodes.math.create({ tex: plainWords(own) }), ...rest];
  }
}
function turned(all: Node[], look: Look): Node[] {
  // Several become one quote, one callout or one piece of code.
  if (all.length > 1 && (look.to === "quote" || look.to === "callout"))
    return [nodes[look.to].create(look.to === "callout" ? { type: look.type ?? "note" } : null, all.flatMap((n) => (n.type === nodes.quote || n.type === nodes.callout ? childrenOf(n) : n)))];
  if (all.length > 1 && look.to === "code" && all.every((n) => !parts(n).rest.length)) {
    const text = all.map((n) => plainWords(parts(n).head!)).join("\n");
    return [nodes.code.create(null, text ? schema.text(text) : null)];
  }
  return all.flatMap((node) => {
    if (sameLook(lookOf(node), look)) return node;
    if (node.type === nodes.item && ["bullet", "number", "todo"].includes(look.to)) return node.type.create({ ...node.attrs, list: look.to, done: false, n: null }, node.content);
    const { head, rest } = parts(node);
    return !head && !isContainer(node) && !["quote", "callout"].includes(look.to) ? node : make(look, { head, rest });
  });
}
export const turnInto =
  (look: Look): Command =>
  (state, dispatch) => {
    const range = blocksOf(state.selection);
    if (!range) return false;
    const was = nodesOf(range);
    const next = turned(was, look);
    if (next.length === was.length && next.every((n, i) => n === was[i])) return false;
    if (!dispatch) return true;
    const { selection } = state;
    const tr = state.tr.replaceWith(range.from, range.to, next);
    const to = range.from + next.reduce((n, b) => n + b.nodeSize, 0);
    if (areBlocks(selection)) tr.setSelection(BlockSelection.between(tr.doc, range.from, to));
    else if (selection.$from.parent.isTextblock && selection.$from.sameParent(selection.$to)) {
      // The cursor stays among the same letters.
      const nth = countTextblocks(state.doc, range.from, selection.$from.start());
      const start = textblockAt(tr.doc, range.from, to, nth);
      if (start === null) tr.setSelection(NodeSelection.create(tr.doc, range.from));
      else {
        const size = tr.doc.resolve(start).parent.content.size;
        const at = (offset: number) => start + Math.min(offset, size);
        tr.setSelection(TextSelection.create(tr.doc, at(selection.$from.parentOffset), at(selection.$to.parentOffset)));
      }
    }
    dispatch(tr.scrollIntoView());
    return true;
  };
function countTextblocks(doc: Node, from: number, before: number) {
  let n = 0;
  doc.nodesBetween(from, before, (node, pos) => {
    if (node.isTextblock && pos >= from && pos + 1 < before) n++;
    return !node.isTextblock;
  });
  return n;
}
function textblockAt(doc: Node, from: number, to: number, nth: number): number | null {
  let found: number | null = null;
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.isTextblock && pos >= from && (found === null || nth >= 0)) {
      if (nth-- >= 0) found = pos + 1;
    }
    return !node.isTextblock;
  });
  return found;
}
/** Turns it into that, or back into text when it is that already. */
export const toggleLook =
  (look: Look): Command =>
  (state, dispatch, view) => {
    const range = blocksOf(state.selection);
    const all = range && nodesOf(range).every((n) => sameLook(lookOf(n), look));
    return turnInto(all ? { to: "text" } : look)(state, dispatch, view);
  };

// Enter ----------------------------------------------------------------------------
const split = splitBlockAs((node, atEnd) => (atEnd && isText(node) ? { type: nodes.paragraph } : { type: node.type, attrs: { ...node.attrs, src: null } }));
const itemLike = (item: Node) => ({ ...item.attrs, src: null, done: false, n: null });
export const enter =
  (isOpen: IsOpen = (state, pos) => state.doc.nodeAt(pos)!.attrs.open): Command =>
  (state, dispatch) => {
    const { selection } = state;
    if (isInTable(state)) return false;
    if (areBlocks(selection)) {
      // Below a selected block, a line to write on.
      const range = blocksOf(selection)!;
      const only = range.last - range.first === 1 ? range.parent.child(range.first) : null;
      if (only && !only.isAtom && !only.type.spec.tableRole) return !dispatch || (dispatch(cursorAt(state.tr, range.to, -1)), true);
      return insertAfter(state, dispatch, range.to, only?.type === nodes.item ? nodes.item.create(itemLike(only), paragraph()) : paragraph());
    }
    if (selection instanceof NodeSelection || !(selection instanceof TextSelection)) return split(state, dispatch);
    if (!selection.$from.sameParent(selection.$to)) return split(state, dispatch);
    const tr = state.tr;
    if (!selection.empty) tr.deleteSelection();
    const $at = tr.selection.$from;
    const { parent: own, parentOffset: offset, depth } = $at;
    if (own.type.spec.code || !depth) return chainCommands(newlineInCode, split)(state, dispatch);
    const done = (tr: Transaction) => (dispatch?.(tr.scrollIntoView()), true);
    const holder = $at.node(-1);
    const index = $at.index(-1);
    const [atStart, atEnd, empty] = [offset === 0, offset === own.content.size, own.content.size === 0];
    if (holder.type === nodes.item && index === 0) {
      if (empty) {
        const outer = depth > 2 && $at.node(-2).type === nodes.item;
        return outer ? outdent(state, dispatch) : unwrap(state, dispatch);
      }
      if (atStart) return done(tr.insert($at.before(-1), nodes.item.create(itemLike(holder), paragraph())));
      if (atEnd && holder.childCount > 1 && holder.child(1).type === nodes.item) {
        const pos = $at.after();
        tr.insert(pos, nodes.item.create(itemLike(holder.child(1)), paragraph()));
        return done(tr.setSelection(TextSelection.create(tr.doc, pos + 2)));
      }
      return done(tr.split($at.pos, 2, [{ type: nodes.item, attrs: itemLike(holder) }, { type: nodes.paragraph }]));
    }
    if (holder.type === nodes.toggle && index === 0) {
      if (empty && holder.childCount === 1) return unwrap(state, dispatch);
      const pos = $at.before(-1);
      const after = paragraph(own.content.cut(offset));
      tr.delete($at.pos, $at.end());
      const open = isOpen(state, pos);
      const at = open ? tr.mapping.map($at.after()) : tr.mapping.map($at.after(-1));
      tr.insert(at, open ? after : nodes.toggle.create({ open: false }, after));
      return done(tr.setSelection(TextSelection.create(tr.doc, at + (open ? 1 : 2))));
    }
    // An empty last line leads out of what it is in.
    if (empty && own.type === nodes.paragraph && index === holder.childCount - 1 && [nodes.item, nodes.quote, nodes.callout, nodes.toggle, nodes.footnote].includes(holder.type as any)) {
      if (!index) return unwrap(state, dispatch);
      const at = tr.mapping.map($at.after(-1));
      const node = holder.type === nodes.item ? nodes.item.create(itemLike(holder), paragraph()) : paragraph();
      tr.insert(at, node).delete($at.before(), $at.after());
      return done(cursorAt(tr, at - 2));
    }
    if (atStart && !empty) return done(tr.insert($at.before(), paragraph()));
    return split(state, dispatch);
  };
function insertAfter(state: EditorState, dispatch: ((tr: Transaction) => void) | undefined, at: number, node: Node) {
  if (dispatch) dispatch(cursorAt(state.tr.insert(at, node), at).scrollIntoView());
  return true;
}
/** An empty line above or below the block. */
export const lineBeside =
  (after: boolean): Command =>
  (state, dispatch) => {
    const range = blocksOf(state.selection);
    return !!range && insertAfter(state, dispatch, after ? range.to : range.from, paragraph());
  };
export const lineBreak: Command = (state, dispatch) => {
  const { $from, $to } = state.selection;
  if ($from.parent.type.spec.code || !$from.parent.inlineContent || !$from.sameParent($to)) return false;
  dispatch?.(state.tr.replaceSelectionWith(nodes.break.create(), false).scrollIntoView());
  return true;
};

// Backspace and Delete ----------------------------------------------------------------
/** What holds the cursor, without it: the list's mark, the quote, the toggle go. */
export const unwrap: Command = (state, dispatch) => {
  const { $from } = state.selection;
  if ($from.depth < 2 || $from.index(-1) !== 0) return false;
  const holder = $from.node(-1);
  if (![nodes.item, nodes.quote, nodes.callout, nodes.toggle, nodes.footnote].includes(holder.type as any)) return false;
  if (dispatch) {
    const at = $from.before(-1);
    const tr = state.tr.replaceWith(at, at + holder.nodeSize, holder.content);
    dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1 + $from.parentOffset)).scrollIntoView());
  }
  return true;
};
/** Where the last words in a block end: null when it ends with something else. */
function endOfWords(node: Node, pos: number, shown: (node: Node, pos: number) => boolean): number | null {
  if (node.isTextblock) return pos + node.nodeSize - 1;
  if (!isContainer(node) || node.type === nodes.column) return null;
  const last = shown(node, pos) ? node.childCount - 1 : 0;
  let at = pos + 1;
  for (let i = 0; i < last; i++) at += node.child(i).nodeSize;
  return endOfWords(node.child(last), at, shown);
}
export const backspace =
  (isOpen: IsOpen, toTitle: () => void): Command =>
  (state, dispatch) => {
    const { selection } = state;
    if (!isCursor(selection) || selection.$cursor.parentOffset || isInTable(state)) return false;
    const $at = selection.$cursor;
    const { parent: own, depth } = $at;
    if (!depth) return false;
    if (own.type === nodes.heading) return !dispatch || (dispatch(state.tr.setNodeMarkup($at.before(), nodes.paragraph, { src: own.attrs.src })), true);
    if (own.type.spec.code) return !own.content.size && (!dispatch || (dispatch(state.tr.setNodeMarkup($at.before(), nodes.paragraph, null)), true));
    if (unwrap(state, dispatch)) return true;
    const index = $at.index(-1);
    if (!index) {
      if (depth === 1) {
        if (dispatch) {
          if (!own.content.size && state.doc.childCount > 1) dispatch(state.tr.delete($at.before(), $at.after()));
          toTitle();
        }
        return true;
      }
      return true;
    }
    if (!dispatch) return true;
    const before = $at.node(-1).child(index - 1);
    const from = $at.before() - before.nodeSize;
    const end = endOfWords(before, from, (node, pos) => node.type !== nodes.toggle || isOpen(state, pos));
    const tr = state.tr;
    if (end === null) {
      if (!own.content.size) tr.delete($at.before(), $at.after());
      dispatch(selectBlock(tr, from));
      return true;
    }
    tr.delete($at.before(), $at.after());
    append(tr, end, own);
    dispatch(tr.setSelection(TextSelection.create(tr.doc, end)).scrollIntoView());
    return true;
  };
/** Puts the words of one block at the end of another. */
function append(tr: Transaction, end: number, from: Node) {
  const to = tr.doc.resolve(end).parent;
  if (to.type.spec.code) {
    const text = plainWords(from);
    if (text) tr.insertText(text, end);
  } else tr.insert(end, from.type.spec.code ? lines(from.textContent) : from.content);
}
export function selectBlock(tr: Transaction, pos: number) {
  const node = tr.doc.nodeAt(pos)!;
  return tr.setSelection(node.isAtom && NodeSelection.isSelectable(node) ? NodeSelection.create(tr.doc, pos) : BlockSelection.at(tr.doc, pos));
}
export const deleteForward: Command = (state, dispatch) => {
  const { selection } = state;
  if (!isCursor(selection) || selection.$cursor.parentOffset < selection.$cursor.parent.content.size || isInTable(state)) return false;
  const $at = selection.$cursor;
  let depth = $at.depth - 1;
  // The next block: beside this one, in it, or beside what it is in.
  while (depth >= 0 && $at.indexAfter(depth) >= $at.node(depth).childCount && $at.node(depth).type !== nodes.column) depth--;
  if (depth < 0 || !isContainer($at.node(depth)) || $at.indexAfter(depth) >= $at.node(depth).childCount) return true;
  if (!dispatch) return true;
  const pos = $at.after(depth + 1);
  const next = $at.node(depth).child($at.indexAfter(depth));
  const tr = state.tr;
  const { head, rest } = parts(next);
  if (!$at.parent.content.size && $at.depth === depth + 1) dispatch(cursorAt(tr.delete($at.before(), $at.after()), $at.before()));
  else if (!head || next.type === nodes.math) dispatch(selectBlock(tr, pos));
  else {
    tr.replaceWith(pos, pos + next.nodeSize, rest);
    append(tr, $at.pos, next.type.spec.code ? next : head);
    dispatch(tr.setSelection(TextSelection.create(tr.doc, $at.pos)));
  }
  return true;
};

// Order and depth ------------------------------------------------------------------
const reselect = (tr: Transaction, was: Selection, by: number, from: number, to: number) =>
  tr.setSelection(was instanceof TextSelection ? TextSelection.create(tr.doc, was.anchor + by, was.head + by) : BlockSelection.between(tr.doc, from + by, to + by));

export const indent: Command = (state, dispatch) => {
  const range = blocksOf(state.selection);
  if (!range?.first) return false;
  const before = range.parent.child(range.first - 1);
  if (before.type !== nodes.item && !(before.type === nodes.toggle && !before.attrs.html)) return false;
  if (dispatch) {
    const tr = state.tr.delete(range.from, range.to).insert(range.from - 1, nodesOf(range));
    dispatch(reselect(tr, state.selection, -1, range.from, range.to).scrollIntoView());
  }
  return true;
};
export const outdent: Command = (state, dispatch) => {
  const range = blocksOf(state.selection);
  if (!range?.depth) return false;
  const { parent, depth, $from } = range;
  if (![nodes.item, nodes.toggle, nodes.quote, nodes.callout].includes(parent.type as any)) return false;
  const following = childrenOf(parent).slice(range.last);
  if (parent.type !== nodes.item && following.length) return false;
  if (!range.first) return false;
  if (dispatch) {
    const moved = nodesOf(range);
    const last = moved.at(-1)!;
    // What came below it stays below it.
    const all = last.type === nodes.item ? [...moved.slice(0, -1), last.copy(last.content.append(parent.content.cut(range.to - $from.start(depth))))] : [...moved, ...following];
    const end = $from.after(depth);
    const tr = state.tr.insert(end, all).delete(range.from, end - 1);
    dispatch(reselect(tr, state.selection, 1, range.from, range.to).scrollIntoView());
  }
  return true;
};
export const move =
  (down: boolean): Command =>
  (state, dispatch) => {
    const range = blocksOf(state.selection);
    if (!range) return false;
    const { parent, from, to, first, last, depth, $from } = range;
    const least = isHeaded(parent) ? 1 : 0;
    const tr = state.tr;
    if (down ? last < parent.childCount : first > least) {
      if (!dispatch) return true;
      const other = parent.child(down ? last : first - 1);
      if (down) tr.delete(to, to + other.nodeSize).insert(from, other);
      else tr.insert(to, other).delete(from - other.nodeSize, from);
      dispatch(reselect(tr, state.selection, down ? other.nodeSize : -other.nodeSize, from, to).scrollIntoView());
      return true;
    }
    if (!depth) return false;
    if (!dispatch) return true;
    // Out of what it is in.
    const holder = parent.type === nodes.column ? depth - 1 : depth;
    const target = down ? $from.after(holder) : $from.before(holder);
    moveBlocks(tr, from, to, target);
    dispatch((tr.selection instanceof BlockSelection ? reselect(tr, state.selection, tr.selection.from - from, from, to) : tr).scrollIntoView());
    return true;
  };
/** Moves blocks to a place between others, or beside one to make columns. */
export function moveBlocks(tr: Transaction, from: number, to: number, target: number, side?: "left" | "right"): Transaction {
  const $from = tr.doc.resolve(from);
  const moved = childrenOf($from.parent).filter((_, i) => i >= $from.index() && i < tr.doc.resolve(to).index());
  const size = to - from;
  if (side) {
    if (target >= from && target < to) return tr;
    const other = tr.doc.nodeAt(target)!;
    const $target = tr.doc.resolve(target);
    const column = nodes.column.create(null, moved);
    if ($target.parent.type === nodes.column || other.type === nodes.columns) {
      // Another column beside the one there. All become equally wide.
      const inside = other.type === nodes.columns;
      const start = inside ? target : $target.before(-1);
      const all = inside ? other : $target.node(-1);
      const at = inside ? (side === "left" ? start + 1 : start + all.nodeSize - 1) : side === "left" ? $target.before() : $target.after();
      tr.insert(at, column);
      const shift = at <= from ? column.nodeSize : 0;
      removeBlocks(tr, from + shift, to + shift);
      const now = tr.mapping.map(start, -1);
      const left = tr.doc.nodeAt(now);
      if (left?.type === nodes.columns) left.forEach((c, offset) => void (c.attrs.width && tr.setNodeAttribute(now + 1 + offset, "width", null)));
      const place = find(tr.doc, column) ?? now;
      return place < tr.doc.content.size && tr.doc.nodeAt(place)?.type === nodes.column ? tr.setSelection(BlockSelection.between(tr.doc, place + 1, place + 1 + size)) : cursorAt(tr, place);
    }
    const beside = nodes.column.create(null, other);
    tr.replaceWith(target, target + other.nodeSize, nodes.columns.create(null, side === "left" ? [column, beside] : [beside, column]));
    const map = tr.mapping.maps.at(-1)!;
    removeBlocks(tr, map.map(from, 1), map.map(to, -1));
    const place = find(tr.doc, column);
    return place === null ? tr : tr.setSelection(BlockSelection.between(tr.doc, place + 1, place + 1 + size));
  }
  if (target >= from && target <= to) return tr;
  tr.insert(target, moved);
  const shift = target <= from ? size : 0;
  const steps = tr.mapping.maps.length;
  removeBlocks(tr, from + shift, to + shift);
  const at = tr.mapping.slice(steps).map(target, target > from ? 1 : -1);
  return BlockSelection.fits(tr.doc.resolve(at), tr.doc.resolve(Math.min(at + size, tr.doc.content.size))) ? tr.setSelection(BlockSelection.between(tr.doc, at, at + size)) : cursorAt(tr, at);
}
function find(doc: Node, node: Node): number | null {
  let found: number | null = null;
  doc.descendants((n, pos) => {
    if (n === node) found = pos;
    return found === null && !n.isTextblock;
  });
  return found;
}

export const duplicate: Command = (state, dispatch) => {
  const range = blocksOf(state.selection);
  if (!range) return false;
  if (dispatch) {
    const tr = state.tr.insert(range.to, nodesOf(range).map(loose));
    dispatch(reselect(tr, state.selection, range.to - range.from, range.from, range.to).scrollIntoView());
  }
  return true;
};
export const remove: Command = (state, dispatch) => {
  const range = blocksOf(state.selection);
  if (!range) return false;
  if (dispatch) {
    const tr = state.tr;
    const at = removeBlocks(tr, range.from, range.to);
    dispatch(cursorAt(tr, at).scrollIntoView());
  }
  return true;
};

// Selecting blocks -------------------------------------------------------------------
export const selectBlocks: Command = (state, dispatch) => {
  const range = blocksOf(state.selection);
  if (!range || state.selection instanceof BlockSelection) return false;
  dispatch?.(state.tr.setSelection(BlockSelection.between(state.doc, range.from, range.to)));
  return true;
};
/** The words of the block, then all blocks. */
export const selectAll: Command = (state, dispatch) => {
  const { $from, $to } = state.selection;
  const own = $from.parent;
  const all = state.selection instanceof BlockSelection || !own.isTextblock || !own.content.size || !$from.sameParent($to) || $to.parentOffset - $from.parentOffset === own.content.size;
  dispatch?.(state.tr.setSelection(all ? BlockSelection.between(state.doc, 0, state.doc.content.size) : TextSelection.create(state.doc, $from.start(), $from.end())));
  return true;
};
/** Arrows while blocks are selected: the next one, or also that. */
export const stepBlocks =
  (down: boolean, extend: boolean): Command =>
  (state, dispatch) => {
    const { selection, doc } = state;
    if (!areBlocks(selection)) return false;
    const $head = selection.$head;
    const forward = selection.head >= selection.anchor;
    if (extend) {
      const step = down ? $head.nodeAfter : $head.nodeBefore;
      if (step) {
        let head = $head.pos + (down ? step.nodeSize : -step.nodeSize);
        let anchor = selection.anchor;
        // At least one stays.
        if (head === anchor) {
          anchor += forward ? selection.to - selection.from : selection.from - selection.to;
          head = down ? anchor + doc.resolve(anchor).nodeAfter!.nodeSize : anchor - doc.resolve(anchor).nodeBefore!.nodeSize;
          if (down ? !doc.resolve(anchor).nodeAfter : !doc.resolve(anchor).nodeBefore) return true;
        }
        dispatch?.(state.tr.setSelection(BlockSelection.between(doc, anchor, head)).scrollIntoView());
      }
      return true;
    }
    const pos = neighbour(doc, down ? selection.$to : selection.$from, down);
    if (pos !== null) dispatch?.(selectBlock(state.tr, pos).scrollIntoView());
    return true;
  };
/** Where the block above or below starts, in or out of what these are in. */
function neighbour(doc: Node, $edge: ResolvedPos, down: boolean): number | null {
  const beside = down ? $edge.nodeAfter : $edge.nodeBefore;
  const least = isHeaded($edge.parent) ? 1 : 0;
  if (beside && (down || $edge.index() > least)) {
    if (!down) {
      let pos = $edge.pos - beside.nodeSize;
      let node = beside;
      while (isContainer(node) && node.childCount > (isHeaded(node) ? 1 : 0) && node.lastChild!.type !== nodes.column) {
        pos += node.nodeSize - 1 - node.lastChild!.nodeSize;
        node = node.lastChild!;
      }
      return pos;
    }
    return beside.type === nodes.columns ? $edge.pos + 2 : $edge.pos;
  }
  let depth = $edge.depth;
  if (!depth) return null;
  if (!down) return $edge.node(depth).type === nodes.column ? $edge.before(depth - 1) : $edge.before(depth);
  while (depth && $edge.indexAfter(depth - 1) >= $edge.node(depth - 1).childCount) depth--;
  if (!depth) return null;
  const pos = $edge.after(depth);
  return doc.nodeAt(pos)?.type === nodes.column ? pos + 1 : pos;
}

// Putting in ----------------------------------------------------------------------
/** Puts blocks below the cursor's, or in its place when it is empty. */
export function insertBlocks(state: EditorState, all: Node[], tr = state.tr): Transaction {
  const range = blocksBetween(tr.selection.$from, tr.selection.$to)!;
  const only = range.last - range.first === 1 ? range.parent.child(range.first) : null;
  const vacant = only?.type === nodes.paragraph && !only.content.size;
  const from = vacant ? range.from : range.to;
  const last = all.at(-1)!;
  // After something without words there is a line to go on with.
  const end = vacant ? range.to : from;
  const more = !last.isTextblock && !isContainer(last) && !tr.doc.resolve(end).nodeAfter ? [paragraph()] : [];
  tr.replaceWith(from, end, [...all, ...more]);
  const [first] = all;
  if (first.isAtom || !textblockAt(tr.doc, from, from + first.nodeSize, 0)) return selectBlock(tr, from).scrollIntoView();
  return tr.setSelection(TextSelection.create(tr.doc, textblockAt(tr.doc, from, from + first.nodeSize, 0)!)).scrollIntoView();
}
export const tick: Command = (state, dispatch) => {
  const range = blocksOf(state.selection);
  const boxes = range ? nodesOf(range).filter((n) => n.type === nodes.item && n.attrs.list === "todo") : [];
  if (!range || !boxes.length) return false;
  const done = !boxes.every((n) => n.attrs.done);
  const tr = state.tr;
  let pos = range.from;
  for (const node of nodesOf(range)) {
    if (boxes.includes(node)) tr.setNodeAttribute(pos, "done", done);
    pos += node.nodeSize;
  }
  dispatch?.(tr);
  return true;
};
/** Columns from the selected blocks, one each, or the block and an empty one. */
export const toColumns =
  (count: number): Command =>
  (state, dispatch) => {
    const range = blocksOf(state.selection);
    if (!range || range.parent.type === nodes.column) return false;
    if (dispatch) {
      const all = nodesOf(range);
      const column = (node?: Node) => nodes.column.create(null, node ?? paragraph());
      const made = nodes.columns.create(null, all.length > 1 ? all.map(column) : Array.from({ length: count }, (_, i) => column(i ? undefined : all[0])));
      dispatch(cursorAt(state.tr.replaceWith(range.from, range.to, made), range.from).scrollIntoView());
    }
    return true;
  };

// Styles --------------------------------------------------------------------------
export const tint =
  (color: Color | null, behind: boolean): Command =>
  (state, dispatch) => {
    const { from, to, empty } = state.selection;
    if (empty) return false;
    const tr = state.tr;
    const old = new Set<Mark>();
    state.doc.nodesBetween(from, to, (n) => n.marks.forEach((m) => (m.type === marks.tint && m.attrs.behind === behind) || (behind && m.type === marks.highlight) ? old.add(m) : null));
    for (const mark of old) tr.removeMark(from, to, mark);
    if (color) tr.addMark(from, to, marks.tint.create({ color, behind }));
    dispatch?.(tr);
    return true;
  };
/** The styles that all selected words have, or that typed words will. */
export function stylesOf(state: EditorState): Set<MarkType> {
  const { from, to, empty, $from } = state.selection;
  if (empty) return new Set((state.storedMarks ?? $from.marks()).map((m) => m.type));
  const all = Object.values(marks) as MarkType[];
  const on = new Set(all);
  let any = false;
  state.doc.nodesBetween(from, to, (n) => {
    if (!n.isText || !n.text!.trim()) return;
    any = true;
    for (const type of all) if (!type.isInSet(n.marks)) on.delete(type);
  });
  return any ? on : new Set();
}
/** The link around a place, whole. */
export function linkAt(state: EditorState, pos = state.selection.from): { from: number; to: number; href: string; text: string } | null {
  const $pos = state.doc.resolve(pos);
  if (!$pos.parent.inlineContent) return null;
  const at = [$pos.parent.childAfter($pos.parentOffset), $pos.parent.childBefore($pos.parentOffset)].find(({ node }) => node && marks.link.isInSet(node.marks));
  if (!at?.node) return null;
  const mark = marks.link.isInSet(at.node.marks)!;
  let [first, last] = [at.index, at.index];
  const same = (i: number) => mark.isInSet($pos.parent.child(i).marks);
  while (first && same(first - 1)) first--;
  while (last + 1 < $pos.parent.childCount && same(last + 1)) last++;
  let from = $pos.start();
  for (let i = 0; i < first; i++) from += $pos.parent.child(i).nodeSize;
  let to = from;
  for (let i = first; i <= last; i++) to += $pos.parent.child(i).nodeSize;
  return { from, to, href: mark.attrs.href, text: state.doc.textBetween(from, to) };
}
export { exitCode };
