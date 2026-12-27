// What is folded away: toggles, and what is below a heading. This is up to the
// device and never changes the text.
import type { Node } from "prosemirror-model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { schema } from "./schema";

const { nodes } = schema;
/** By what it says, since blocks have no names of their own: "h2 Limits", "t More". */
export type Kept = Record<string, boolean>;
type State = { /** Where a toggle or heading isn't as the text says. */ set: DecorationSet; hidden: DecorationSet };
const key = new PluginKey<State>("folds");
export const foldKey = (node: Node) =>
  node.type === nodes.heading ? "h" + node.attrs.level + " " + node.textContent.slice(0, 120) : "t " + node.firstChild!.textContent.slice(0, 120);

const at = (set: DecorationSet, pos: number): boolean | undefined => set.find(pos, pos + 1, (spec) => "open" in spec).find((d) => d.from === pos)?.spec.open;
const mark = (doc: Node, pos: number, open: boolean) => Decoration.node(pos, pos + doc.nodeAt(pos)!.nodeSize, { class: open ? "ne-open" : "ne-folded" }, { open });
/** Hides what follows a folded heading, up to the next of its kind. */
function hiddenBelow(doc: Node, set: DecorationSet) {
  const all: Decoration[] = [];
  for (const { from, spec } of set.find()) {
    const node = doc.nodeAt(from);
    if (node?.type !== nodes.heading || spec.open) continue;
    const $pos = doc.resolve(from);
    let pos = from + node.nodeSize;
    for (let i = $pos.index() + 1; i < $pos.parent.childCount; i++) {
      const next = $pos.parent.child(i);
      if (next.type === nodes.heading && next.attrs.level <= node.attrs.level) break;
      all.push(Decoration.node(pos, pos + next.nodeSize, { class: "ne-hidden" }, { hidden: true }));
      pos += next.nodeSize;
    }
  }
  return DecorationSet.create(doc, all);
}
export function folds(kept: Kept, keep: (kept: Kept) => void) {
  return new Plugin<State>({
    key,
    state: {
      init(_, { doc }) {
        const all: Decoration[] = [];
        if (Object.keys(kept).length)
          doc.descendants((node, pos) => {
            if (node.type === nodes.heading || node.type === nodes.toggle) {
              const open = kept[foldKey(node)];
              if (open !== undefined) all.push(mark(doc, pos, open));
            }
            return !node.isTextblock;
          });
        const set = DecorationSet.create(doc, all);
        return { set, hidden: hiddenBelow(doc, set) };
      },
      apply(tr, was) {
        const asked = tr.getMeta(key) as { pos: number; open: boolean }[] | undefined;
        if (!tr.docChanged && !asked) return was;
        let set = was.set.map(tr.mapping, tr.doc);
        for (const { pos, open } of asked ?? []) {
          set = set.remove(set.find(pos, pos + 1, (spec) => "open" in spec).filter((d) => d.from === pos));
          set = set.add(tr.doc, [mark(tr.doc, pos, open)]);
        }
        return { set, hidden: set.find().length ? hiddenBelow(tr.doc, set) : DecorationSet.empty };
      },
    },
    props: {
      decorations(state) {
        const { set, hidden } = key.getState(state)!;
        return hidden === DecorationSet.empty ? set : set.add(state.doc, hidden.find());
      },
    },
    view: () => ({
      update(view, before) {
        const [now, was] = [key.getState(view.state)!, key.getState(before)!];
        if (now.set === was.set || view.state.doc !== before.doc) return;
        const all: Kept = {};
        for (const { from, spec } of now.set.find()) all[foldKey(view.state.doc.nodeAt(from)!)] = spec.open;
        keep(all);
      },
    }),
  });
}
export const isOpen = (state: EditorState, pos: number): boolean => {
  const node = state.doc.nodeAt(pos)!;
  return at(key.getState(state)?.set ?? DecorationSet.empty, pos) ?? (node.type === nodes.toggle ? node.attrs.open : true);
};
export const fold = (tr: Transaction, ...all: { pos: number; open: boolean }[]) => tr.setMeta(key, all);
/** Opens whatever hides this place. */
export function reveal(state: EditorState, pos: number): Transaction | null {
  const all: { pos: number; open: boolean }[] = [];
  const $pos = state.doc.resolve(pos);
  for (let d = $pos.depth; d >= 0; d--) {
    const node = $pos.node(d);
    if (node.type === nodes.toggle && !isOpen(state, $pos.before(d)) && $pos.pos > $pos.before(d) + 1 + node.firstChild!.nodeSize) all.push({ pos: $pos.before(d), open: true });
    // Headings above it, on the same level.
    let start = d ? $pos.start(d) : 0;
    for (let i = 0; i < Math.min($pos.index(d) + 1, node.childCount); i++) {
      const child = node.child(i);
      if (child.type === nodes.heading && i < $pos.index(d) && !isOpen(state, start)) all.push({ pos: start, open: true });
      start += child.nodeSize;
    }
  }
  return all.length ? fold(state.tr, ...all) : null;
}
