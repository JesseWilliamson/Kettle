// Which block is at a place of the window, going down its elements, since a
// long note is only laid out near the window.
import type { Node } from "prosemirror-model";
import type { EditorView } from "prosemirror-view";
import { schema } from "@/lib/editor/schema";
import { isContainer, isHeaded } from "@/lib/editor/selection";

const { nodes } = schema;
export type Found = { pos: number; node: Node; dom: HTMLElement; rect: DOMRect; /** The blocks it is in, from the outside. */ around: { pos: number; node: Node; dom: HTMLElement }[] };
const inside = (dom: HTMLElement) => dom.querySelector<HTMLElement>(":scope > .ne-body") ?? dom;

/** The children that show, with where they begin. */
function shown(holder: HTMLElement, parent: Node, start: number) {
  const all: { pos: number; node: Node; dom: HTMLElement }[] = [];
  let i = 0;
  let pos = start;
  for (const dom of holder.children as Iterable<Element> as Iterable<HTMLElement>) {
    if (dom.classList.contains("ProseMirror-widget") || dom.classList.contains("ProseMirror-separator")) continue;
    if (i >= parent.childCount) break;
    const node = parent.child(i++);
    if (!dom.classList.contains("ne-hidden")) all.push({ pos, node, dom });
    pos += node.nodeSize;
  }
  return all;
}
/** The one at a height, or the nearest to it. */
function near<T extends { dom: HTMLElement }>(all: T[], y: number): T | undefined {
  let [low, high] = [0, all.length - 1];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (all[middle].dom.getBoundingClientRect().bottom + 1 < y) low = middle + 1;
    else high = middle;
  }
  const found = all[low];
  if (found && low && all[low - 1].dom.getBoundingClientRect().bottom > y - 1) return all[low - 1];
  return found;
}
export function blockAt(view: EditorView, x: number, y: number, deep = true): Found | null {
  let [holder, parent, start] = [view.dom as HTMLElement, view.state.doc, 0];
  const around: Found["around"] = [];
  for (;;) {
    const all = shown(holder, parent, start);
    const found =
      parent.type === nodes.columns
        ? (all.find(({ dom }) => (({ left, right, top, bottom }) => x < right + 23 && x >= left - 46 && y >= top - 4 && y <= bottom + 4)(dom.getBoundingClientRect())) ?? near(all, y))
        : near(all, y);
    if (!found) return null;
    const { dom, node, pos } = found;
    if (node.type === nodes.columns || node.type === nodes.column) {
      around.push(found);
      [holder, parent, start] = [dom, node, pos + 1];
      continue;
    }
    if (deep && isContainer(node)) {
      const body = inside(dom);
      const blocks = shown(body, node, pos + 1);
      const first = blocks[0]?.dom.getBoundingClientRect();
      // Its own first line belongs to it, and so does the edge of a box.
      if (first && blocks.length > (isHeaded(node) ? 1 : 0) && y > (isHeaded(node) ? first.bottom : first.top - 1) && y <= blocks.at(-1)!.dom.getBoundingClientRect().bottom + 1) {
        around.push(found);
        [holder, parent, start] = [body, node, pos + 1];
        continue;
      }
    }
    return { pos, node, dom, rect: dom.getBoundingClientRect(), around };
  }
}
/** The height of its first line, for what stands beside it. */
export function firstLine({ dom, node, rect }: Found) {
  const words = node.isTextblock ? dom : (dom.querySelector<HTMLElement>("p, h1, h2, h3, h4, h5, h6, pre") ?? dom);
  if (node.type === nodes.table || node.isAtom || node.type === nodes.rule) return { top: rect.top + (node.type === nodes.rule ? rect.height / 2 - 14 : 3), height: 28 };
  if (node.type === nodes.code) return { top: rect.top + 5, height: 28 };
  const style = getComputedStyle(words);
  const line = parseFloat(style.lineHeight) || 26;
  const top = words.getBoundingClientRect().top + parseFloat(style.paddingTop);
  return { top: top + line / 2 - 14, height: 28 };
}
