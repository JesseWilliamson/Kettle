// What the page shows in the text without being part of it: tags, the colours
// of code, what an empty line says, the selected blocks and disputed claims.
import type { Node } from "prosemirror-model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { TAG } from "./scan";
import { schema } from "./schema";
import { BlockSelection, isCursor } from "./selection";
import { parse } from "./text";

const { nodes, marks } = schema;
type Look = (node: Node, pos: number) => Decoration[];
/** Marks in textblocks; only those that changed are looked at again. */
export function perBlock(name: string, look: Look, again?: (tr: Transaction) => boolean) {
  const all = (doc: Node) => {
    const found: Decoration[] = [];
    doc.descendants((node, pos) => {
      if (node.isTextblock) found.push(...look(node, pos));
      return !node.isTextblock;
    });
    return DecorationSet.create(doc, found);
  };
  const plugin: Plugin<DecorationSet> = new Plugin<DecorationSet>({
    key: new PluginKey(name),
    state: {
      init: (_, { doc }) => all(doc),
      apply(tr, was) {
        if (again?.(tr)) return all(tr.doc);
        if (!tr.docChanged) return was;
        let set = was.map(tr.mapping, tr.doc);
        const seen = new Set<number>();
        for (const [from, to] of changed(tr)) {
          tr.doc.nodesBetween(from, to, (node, pos) => {
            if (!node.isTextblock || seen.has(pos)) return !node.isTextblock;
            seen.add(pos);
            const old = set.find(pos, pos + node.nodeSize).filter((d) => d.from >= pos && d.to <= pos + node.nodeSize);
            const next = look(node, pos);
            if (old.length) set = set.remove(old);
            if (next.length) set = set.add(tr.doc, next);
            return false;
          });
        }
        return set;
      },
    },
    props: { decorations: (state) => plugin.getState(state) },
  });
  return plugin;
}
/** The places in the new document that a transaction touched. */
function changed(tr: Transaction): [number, number][] {
  const out: [number, number][] = [];
  tr.mapping.maps.forEach((map, i) => {
    const rest = tr.mapping.slice(i + 1);
    map.forEach((_a, _b, from, to) => void out.push([rest.map(from, -1), rest.map(to, 1)]));
  });
  tr.steps.forEach((step, i) => {
    const { from, to, pos } = step as { from?: number; to?: number; pos?: number };
    const rest = tr.mapping.slice(i + 1);
    if (from !== undefined && to !== undefined) out.push([rest.map(from, -1), rest.map(to, 1)]);
    else if (pos !== undefined) out.push([rest.map(pos, -1), rest.map(pos + 1, 1)]);
  });
  const { size } = tr.doc.content;
  return out.map(([from, to]) => [Math.max(0, from), Math.min(size, Math.max(to, from))]);
}

export const tags = () =>
  perBlock("tags", (node, pos) => {
    if (node.type.spec.code || !node.textContent.includes("#")) return [];
    const text = node.textBetween(0, node.content.size, null, "￼");
    return [...text.matchAll(TAG)].flatMap((m) => {
      const from = pos + 1 + m.index;
      const plain = !node.rangeHasMark(m.index, m.index + m[0].length, marks.mono) && !node.rangeHasMark(m.index, m.index + m[0].length, marks.link);
      return plain ? [Decoration.inline(from, from + m[0].length, { class: "ne-tag", "data-tag": m[1] })] : [];
    });
  });

/** What an empty line says. */
export const hints = (says: (node: Node, parent: Node, only: boolean) => string) =>
  new Plugin({
    props: {
      decorations({ doc, selection }) {
        const first = doc.firstChild!;
        if (doc.childCount === 1 && first.type === nodes.paragraph && !first.content.size) return DecorationSet.create(doc, [Decoration.node(0, first.nodeSize, { "data-hint": says(first, doc, true) })]);
        if (!isCursor(selection)) return null;
        const { parent, depth } = selection.$cursor;
        if (!depth || parent.content.size) return null;
        const hint = says(parent, selection.$cursor.node(-1), false);
        return hint ? DecorationSet.create(doc, [Decoration.node(selection.$cursor.before(), selection.$cursor.after(), { "data-hint": hint })]) : null;
      },
    },
  });

export const chosen = () =>
  new Plugin({
    props: {
      decorations({ doc, selection }) {
        if (!(selection instanceof BlockSelection)) return null;
        let pos = selection.from;
        const { parent } = selection.$from;
        const all: Decoration[] = [];
        for (let i = selection.$from.index(); i < selection.$to.index(); i++) {
          const { nodeSize } = parent.child(i);
          all.push(Decoration.node(pos, pos + nodeSize, { class: "ne-chosen" }));
          pos += nodeSize;
        }
        return DecorationSet.create(doc, all);
      },
    },
  });

// Disputed claims --------------------------------------------------------------------
export type Marked = { id: string; quote: string };
const claims = new PluginKey<{ set: DecorationSet; list: Marked[] }>("claims");
/** The words of the document with the place of each letter. White space counts as one space. */
function lettersOf(doc: Node) {
  let text = "";
  const at: number[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const own = node.textBetween(0, node.content.size, null, (n) => (n.type.spec.leafText ? "￼" : ""));
    for (let i = 0; i < own.length; i++) {
      const c = /\s/.test(own[i]) || own[i] === "￼" ? " " : own[i];
      if (c === " " && text.endsWith(" ")) continue;
      text += c;
      at.push(pos + 1 + i);
    }
    if (!text.endsWith(" ")) {
      text += " ";
      at.push(pos + node.nodeSize - 1);
    }
    return false;
  });
  return { text, at };
}
const spoken = (quote: string) =>
  parse(quote)
    .map((n) => (n.isTextblock ? plainWordsOf(n) : n.textContent))
    .join(" ")
    .replace(/[\s￼]+/g, " ")
    .trim();
const plainWordsOf = (node: Node) => node.textBetween(0, node.content.size, " ", " ");
function find(doc: Node, list: Marked[]) {
  if (!list.length) return DecorationSet.empty;
  const { text, at } = lettersOf(doc);
  return DecorationSet.create(
    doc,
    list.flatMap(({ id, quote }) => {
      const words = spoken(quote);
      const i = words ? text.indexOf(words) : -1;
      return i < 0 ? [] : [Decoration.inline(at[i], at[i + words.length - 1] + 1, { class: "ne-claim", "data-claim": id }, { id, quote, inclusiveEnd: false })];
    }),
  );
}
export const disputed = () =>
  new Plugin({
    key: claims,
    state: {
      init: () => ({ set: DecorationSet.empty as DecorationSet, list: [] as Marked[] }),
      apply(tr, was) {
        const list = tr.getMeta(claims) as Marked[] | undefined;
        if (list) return { list, set: find(tr.doc, list) };
        if (!tr.docChanged || was.set === DecorationSet.empty) return was;
        // A claim whose words changed waits for the next check.
        const set = was.set.map(tr.mapping, tr.doc);
        const stale = set.find().filter((d) => tr.doc.textBetween(d.from, d.to, " ", " ").replace(/\s+/g, " ").trim() !== spoken(d.spec.quote));
        return { list: was.list, set: stale.length ? set.remove(stale) : set };
      },
    },
    props: { decorations: (state) => claims.getState(state)!.set },
  });
export const markClaims = (state: EditorState, list: Marked[]) => state.tr.setMeta(claims, list).setMeta("addToHistory", false);
export const claimRange = (state: EditorState, id: string) => claims.getState(state)!.set.find(undefined, undefined, (spec) => spec.id === id)[0] ?? null;
