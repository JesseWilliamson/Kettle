// Whole blocks as the selection, and which blocks a selection is about.
import { Fragment, Slice, type Node, type ResolvedPos } from "prosemirror-model";
import { NodeSelection, Selection, SelectionRange, TextSelection, type Transaction } from "prosemirror-state";
import type { Mappable } from "prosemirror-transform";
import { schema } from "./schema";
import { isTitled } from "./text";

const { nodes } = schema;
const CONTAINERS = new Set([nodes.doc, nodes.item, nodes.quote, nodes.callout, nodes.toggle, nodes.column, nodes.footnote]);
/** What has blocks of its own. */
export const isContainer = (node: Node) => CONTAINERS.has(node.type as any);
/** Whether its first paragraph is part of it and not a block by itself. */
export const isHeaded = (node: Node) => node.type === nodes.item || node.type === nodes.toggle || node.type === nodes.footnote || (node.type === nodes.callout && isTitled(node));

/** Blocks beside each other, in one container. */
export type Blocks = { parent: Node; depth: number; from: number; to: number; first: number; last: number; $from: ResolvedPos };
const childAt = ($pos: ResolvedPos, depth: number, end: boolean) =>
  $pos.depth > depth ? { pos: end ? $pos.after(depth + 1) : $pos.before(depth + 1), index: $pos.index(depth) + (end ? 1 : 0) } : { pos: $pos.pos, index: $pos.index(depth) };
export function blocksBetween($from: ResolvedPos, $to: ResolvedPos): Blocks | null {
  let depth = $from.sharedDepth($to.pos);
  const inside = () => {
    while (depth > 0 && !(isContainer($from.node(depth)) && $from.node(depth).childCount && ($from.depth > depth || $to.pos > $from.pos))) depth--;
  };
  inside();
  while (depth > 0 && $from.depth > depth && $from.index(depth) === 0 && isHeaded($from.node(depth))) {
    depth--;
    inside();
  }
  const [a, b] = [childAt($from, depth, false), childAt($to, depth, true)];
  return b.index > a.index ? { parent: $from.node(depth), depth, from: a.pos, to: b.pos, first: a.index, last: b.index, $from } : null;
}
export const blocksOf = (selection: Selection) => blocksBetween(selection.$from, selection.$to);
export const nodesOf = ({ parent, first, last }: Blocks) => Array.from({ length: last - first }, (_, i) => parent.child(first + i));

export class BlockSelection extends Selection {
  constructor($anchor: ResolvedPos, $head: ResolvedPos) {
    super($anchor, $head, [new SelectionRange($anchor.min($head), $anchor.max($head))]);
  }
  static between(doc: Node, anchor: number, head: number) {
    return new BlockSelection(doc.resolve(anchor), doc.resolve(head));
  }
  /** The block that starts at `pos`. */
  static at(doc: Node, pos: number) {
    return BlockSelection.between(doc, pos, pos + doc.nodeAt(pos)!.nodeSize);
  }
  static fits($a: ResolvedPos, $b: ResolvedPos) {
    return $a.pos !== $b.pos && $a.depth === $b.depth && $a.start() === $b.start() && isContainer($a.parent);
  }
  map(doc: Node, mapping: Mappable): Selection {
    const [$a, $h] = [doc.resolve(mapping.map(this.anchor, this.anchor < this.head ? 1 : -1)), doc.resolve(mapping.map(this.head, this.anchor < this.head ? -1 : 1))];
    return BlockSelection.fits($a, $h) ? new BlockSelection($a, $h) : Selection.near($h);
  }
  content() {
    return new Slice(this.fragment(), 0, 0);
  }
  private fragment() {
    return this.$from.parent.content.cut(this.$from.parentOffset, this.$to.parentOffset);
  }
  replace(tr: Transaction, content = Slice.empty) {
    if (content.size) tr.replaceRange(this.from, this.to, content);
    else cursorAt(tr, removeBlocks(tr, this.from, this.to));
  }
  replaceWith(tr: Transaction, node: Node) {
    tr.replaceWith(this.from, this.to, node.isInline ? nodes.paragraph.create(null, node) : node);
  }
  eq(other: Selection) {
    return other instanceof BlockSelection && other.anchor === this.anchor && other.head === this.head;
  }
  toJSON() {
    return { type: "blocks", anchor: this.anchor, head: this.head };
  }
  static fromJSON(doc: Node, json: { anchor: number; head: number }) {
    return BlockSelection.between(doc, json.anchor, json.head);
  }
  getBookmark() {
    const { anchor, head } = this;
    const mark = (a: number, h: number): { map(m: Mappable): any; resolve(doc: Node): Selection } => ({
      map: (m) => mark(m.map(a), m.map(h)),
      resolve: (doc) => (BlockSelection.fits(doc.resolve(a), doc.resolve(h)) ? BlockSelection.between(doc, a, h) : Selection.near(doc.resolve(h))),
    });
    return mark(anchor, head);
  }
}
BlockSelection.prototype.visible = false;
Selection.jsonID("blocks", BlockSelection);

/** Whether the selection is of whole blocks. */
export const areBlocks = (selection: Selection) => selection instanceof BlockSelection || (selection instanceof NodeSelection && selection.node.isBlock);

/** Takes blocks away, and what would be left empty around them. Gives back the
    place where they were. */
export function removeBlocks(tr: Transaction, from: number, to: number): number {
  let $from = tr.doc.resolve(from);
  while ($from.depth && $from.parentOffset === 0 && to - from === $from.parent.content.size) {
    const { parent, depth } = $from;
    if (parent.type === nodes.column) {
      const columns = $from.node(depth - 1);
      // A column that is left alone is none.
      if (columns.childCount === 2) {
        const other = columns.child($from.index(depth - 1) ? 0 : 1);
        const at = $from.before(depth - 1);
        tr.replaceWith(at, at + columns.nodeSize, other.content);
        return $from.index(depth - 1) ? at + other.content.size : at;
      }
    }
    [from, to] = [$from.before(), $from.after()];
    $from = tr.doc.resolve(from);
  }
  if (!$from.depth && to - from === tr.doc.content.size) {
    tr.replaceWith(from, to, nodes.paragraph.create());
    return from;
  }
  tr.delete(from, to);
  return from;
}
/** Puts the cursor into the words at or after `pos`, or else before it. */
export function cursorAt(tr: Transaction, pos: number, dir = 1) {
  const $pos = tr.doc.resolve(Math.max(0, Math.min(pos, tr.doc.content.size)));
  return tr.setSelection(Selection.findFrom($pos, dir, true) ?? Selection.findFrom($pos, -dir, true) ?? Selection.near($pos, dir));
}
export const isCursor = (selection: Selection): selection is TextSelection & { $cursor: ResolvedPos } => selection instanceof TextSelection && !!selection.$cursor;
export const fragment = (all: Node[]) => Fragment.from(all);
