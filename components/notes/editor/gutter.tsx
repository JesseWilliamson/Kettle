"use client";

// Beside a block: "+" for a new one, and a handle to move it and for its menu.
// In the margin one draws a box over blocks to select them.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GripVertical, Plus } from "lucide-react";
import { TextSelection } from "prosemirror-state";
import { moveBlocks } from "@/lib/editor/commands";
import { schema } from "@/lib/editor/schema";
import { BlockSelection, blocksOf } from "@/lib/editor/selection";
import { mod } from "@/lib/keys";
import type { NoteEditor } from "./engine";
import { blockAt, firstLine, type Found } from "./place";
import { useUI } from "./overlays";

const { nodes } = schema;
const WIDTH = 46;
type Drop = { target: number; side?: "left" | "right"; line: { left: number; top: number; width: number; height: number } };
const button = "grid h-7 place-items-center rounded-md text-faint hover:bg-accent hover:text-foreground [&_svg]:size-[18px]";

export function Gutter({ editor }: { editor: NoteEditor }) {
  const [at, setAt] = useState<{ found: Found; left: number; top: number } | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const [box, setBox] = useState<DOMRect | null>(null);
  const menu = useUI(editor, (s) => s.menu);
  const busy = useRef(false);
  const { view } = editor;
  const place = (found: Found | null) => {
    if (!found) return setAt(null);
    setAt({ found, left: found.rect.left - WIDTH - 4, top: firstLine(found).top });
  };

  useEffect(() => {
    const area = view.dom.closest<HTMLElement>(".note-page")!;
    let frame = 0;
    let last = { x: 0, y: 0 };
    const look = () => {
      frame = 0;
      if (busy.current || editor.ui.getState().menu || editor.ui.getState().pressing) return;
      const { left, right, top, bottom } = view.dom.getBoundingClientRect();
      const { x, y } = last;
      if (x < left - 70 || x > right + 40 || y < top || y > bottom + 6) return setAt(null);
      place(blockAt(view, x, y));
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      last = { x: e.clientX, y: e.clientY };
      if ((e.target as HTMLElement).closest?.(".ne-gutter")) return;
      frame ||= requestAnimationFrame(look);
    };
    const away = (e?: Event) => !busy.current && !editor.ui.getState().menu && !((e as PointerEvent)?.relatedTarget as HTMLElement | null)?.closest?.(".ne-gutter") && setAt(null);
    const key = (e: KeyboardEvent) => !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== "Shift" && away();
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerleave", away);
    area.addEventListener("scroll", away, { passive: true });
    view.dom.addEventListener("keydown", key);

    // From the margin.
    const press = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (e.button || e.pointerType === "touch" || view.dom.contains(target) || target.closest("header, button, input, textarea, [role=alert], .ne-gutter") || e.clientX > area.getBoundingClientRect().left + area.clientWidth) return;
      if (target.getAttribute("aria-hidden") === "true" && target !== area) return;
      const from = { x: e.clientX, y: e.clientY + area.scrollTop };
      let to = { x: e.clientX, y: e.clientY };
      let drawing = false;
      let timer = 0;
      const update = () => {
        const y = from.y - area.scrollTop;
        const rect = new DOMRect(Math.min(from.x, to.x), Math.min(y, to.y), Math.abs(to.x - from.x), Math.abs(to.y - y));
        const edge = view.dom.getBoundingClientRect();
        setBox(rect);
        if (rect.right < edge.left || rect.left > edge.right || rect.bottom < edge.top || rect.top > edge.bottom) return;
        const [a, b] = [blockAt(view, edge.left + 1, Math.max(rect.top, edge.top + 1), false), blockAt(view, edge.left + 1, Math.min(rect.bottom, edge.bottom - 1), false)];
        const outer = (f: Found) => f.around[0] ?? f;
        if (!a || !b) return;
        const [first, last] = [outer(a), outer(b)];
        const [start, end] = [first.pos, last.pos + last.node.nodeSize];
        const { selection, doc } = view.state;
        if (end > start && (selection.from !== start || selection.to !== end)) view.dispatch(view.state.tr.setSelection(BlockSelection.between(doc, start, end)));
      };
      const drag = (e: PointerEvent) => {
        to = { x: e.clientX, y: e.clientY };
        if (!drawing && Math.hypot(to.x - from.x, to.y + area.scrollTop - from.y) < 5) return;
        if (!drawing) {
          drawing = busy.current = true;
          setAt(null);
          timer = window.setInterval(() => scrollNear(area, to.y) && update(), 16);
        }
        e.preventDefault();
        update();
      };
      const end = () => {
        window.removeEventListener("pointermove", drag);
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", end);
        window.clearInterval(timer);
        setBox(null);
        busy.current = false;
        if (drawing) view.focus();
      };
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur();
      window.addEventListener("pointermove", drag);
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
    };
    area.addEventListener("pointerdown", press);
    return () => {
      cancelAnimationFrame(frame);
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerleave", away);
      area.removeEventListener("scroll", away);
      area.removeEventListener("pointerdown", press);
      view.dom.removeEventListener("keydown", key);
    };
  }, [editor]);
  // A menu keeps its handle; without one, a changed text may have moved it.
  useEffect(() => void (menu || setAt(null)), [menu]);

  const add = (above: boolean) => {
    const { pos, node } = at!.found;
    const vacant = node.type === nodes.paragraph && !node.content.size;
    editor.change((tr) => {
      const place = vacant ? pos : above ? pos : pos + node.nodeSize;
      if (!vacant) tr.insert(place, nodes.paragraph.create());
      return tr.setSelection(TextSelection.create(tr.doc, place + 1)).scrollIntoView();
    });
    view.focus();
    editor.change((tr) => tr.insertText("/"));
    setAt(null);
  };
  /** The selected blocks when this is one of them, else this one. */
  const mine = () => {
    const { pos, node } = at!.found;
    const { selection } = view.state;
    const range = selection instanceof BlockSelection ? blocksOf(selection) : null;
    return range && pos >= range.from && pos < range.to ? { from: range.from, to: range.to } : { from: pos, to: pos + node.nodeSize };
  };
  const press = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button) return;
    e.preventDefault();
    const handle = e.currentTarget;
    const area = view.dom.closest<HTMLElement>(".note-page")!;
    const start = { x: e.clientX, y: e.clientY };
    const { from, to } = mine();
    let ghost: HTMLElement | undefined;
    let now: Drop | null = null;
    let last = start;
    let timer = 0;
    const update = () => {
      ghost!.style.transform = `translate(${last.x + 12}px, ${last.y + 6}px)`;
      setDrop((now = dropAt(editor, last.x, last.y, from, to)));
    };
    const move = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY };
      if (!ghost && Math.hypot(last.x - start.x, last.y - start.y) < 5) return;
      if (!ghost) {
        busy.current = true;
        view.dispatch(view.state.tr.setSelection(BlockSelection.between(view.state.doc, from, to)));
        view.focus();
        ghost = document.createElement("div");
        ghost.className = "ne ne-ghost";
        const shown: globalThis.Node[] = [];
        for (let pos = from; pos < to && shown.length < 6; pos += view.state.doc.nodeAt(pos)!.nodeSize) {
          const dom = view.nodeDOM(pos);
          if (dom) shown.push(dom.cloneNode(true));
        }
        ghost.append(...shown);
        ghost.style.width = Math.min(520, at!.found.rect.width) + "px";
        document.body.append(ghost);
        document.body.classList.add("ne-dragging");
        timer = window.setInterval(() => scrollNear(area, last.y) && update(), 16);
      }
      update();
    };
    const end = (e?: PointerEvent | KeyboardEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", escape, true);
      window.clearInterval(timer);
      ghost?.remove();
      document.body.classList.remove("ne-dragging");
      setDrop(null);
      busy.current = false;
      if (!ghost) return void (e?.type === "pointerup" && open(handle));
      if (now) {
        const { target, side } = now;
        editor.change((tr) => moveBlocks(tr, from, to, target, side).setMeta("uiEvent", "drop"));
      }
      setAt(null);
      view.focus();
    };
    const cancel = () => ((now = null), (ghost ??= document.createElement("div")), end());
    const escape = (e: KeyboardEvent) => e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), cancel());
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", escape, true);
  };
  const open = (handle: HTMLElement) => {
    const { from, to } = mine();
    view.dispatch(view.state.tr.setSelection(BlockSelection.between(view.state.doc, from, to)));
    editor.openMenu(() => handle.getBoundingClientRect());
  };
  return createPortal(
    <>
      {at && !drop && (
        <div className="ne-gutter fixed top-0 left-0 z-10 flex print:hidden" style={{ transform: `translate(${at.left}px, ${at.top}px)`, width: WIDTH }} onPointerLeave={(e) => !busy.current && !menu && !view.dom.closest(".note-page")!.contains(e.relatedTarget as globalThis.Node | null) && setAt(null)}>
          <button type="button" tabIndex={-1} className={button + " w-6"} aria-label="Add a block below" title={"Add below\n" + (mod === "⌘" ? "⌥" : "Alt") + "+click: above"} onMouseDown={(e) => e.preventDefault()} onClick={(e) => add(e.altKey)}>
            <Plus />
          </button>
          <button type="button" tabIndex={-1} className={button + " w-[22px] cursor-grab"} aria-label="Move, or open the block’s menu" title="Drag to move, click for a menu" onPointerDown={press} onMouseDown={(e) => e.preventDefault()}>
            <GripVertical />
          </button>
        </div>
      )}
      {drop && <div className="pointer-events-none fixed top-0 left-0 z-50 rounded-full bg-brand" style={{ transform: `translate(${drop.line.left}px, ${drop.line.top}px)`, width: drop.line.width, height: drop.line.height }} />}
      {box && <div className="pointer-events-none fixed top-0 left-0 z-50 rounded-[3px] border border-brand/60 bg-brand/10" style={{ transform: `translate(${box.x}px, ${box.y}px)`, width: box.width, height: box.height }} />}
    </>,
    document.body,
  );
}

/** Scrolls while the pointer is near an edge. */
function scrollNear(area: HTMLElement, y: number) {
  const { top, bottom } = area.getBoundingClientRect();
  const by = y < top + 50 ? y - top - 50 : y > bottom - 50 ? y - bottom + 50 : 0;
  if (!by) return false;
  const before = area.scrollTop;
  area.scrollTop += Math.max(-22, Math.min(22, by / 3));
  return area.scrollTop !== before;
}
function dropAt(editor: NoteEditor, x: number, y: number, from: number, to: number): Drop | null {
  const { view } = editor;
  const edge = view.dom.getBoundingClientRect();
  const found = blockAt(view, Math.max(edge.left + 1, Math.min(x, edge.right - 1)), Math.max(edge.top + 1, Math.min(y, edge.bottom - 1)));
  if (!found) return null;
  const { pos, node, rect } = found;
  if (pos >= from && pos < to) return null;
  // Beside a block at the outside, or beside one of the columns.
  const column = found.around.findLast((a) => a.node.type === nodes.column);
  const outer = column ? { pos: found.around.length > found.around.indexOf(column) + 1 ? found.around[found.around.indexOf(column) + 1].pos : pos, dom: column.dom } : (found.around[0] ?? found);
  const wide = outer.dom.getBoundingClientRect();
  const full = !!column && found.around.find((a) => a.node.type === nodes.columns)!.node.childCount >= 5;
  const side = innerWidth > 640 && !full ? (x > wide.right - Math.min(60, wide.width * 0.12) ? "right" : x < wide.left - 14 && x > wide.left - 60 ? "left" : undefined) : undefined;
  const footnotes = view.state.doc.nodeAt(from)!.type === nodes.footnote;
  if (side && !footnotes && !(outer.pos >= from && outer.pos < to)) {
    // The one that is moved doesn't make columns with what it is in.
    if (!(outer.pos < from && outer.pos + view.state.doc.nodeAt(outer.pos)!.nodeSize > from && !column))
      return { target: outer.pos, side, line: { left: (side === "left" ? wide.left - 14 : wide.right + 10) - 1.5, top: wide.top, width: 3, height: wide.height } };
  }
  // Its first line stands for what has more blocks below it.
  const headed = node.type === nodes.item || node.type === nodes.toggle;
  const open = headed && node.childCount > 1 && !(node.type === nodes.toggle && !found.dom.hasAttribute("data-open"));
  const own = open ? found.dom.querySelector(".ne-body > *")!.getBoundingClientRect() : rect;
  const after = y > own.top + own.height / 2;
  const line = (left: number, top: number, right = rect.right) => ({ left, top: top - 1.5, width: right - left, height: 3 });
  // Under an item and further in: into it.
  if (after && headed && (open || x > rect.left + 40)) {
    const first = pos + 1 + node.firstChild!.nodeSize;
    if (!(first >= from && first <= to)) return { target: first, line: line(rect.left + 26, own.bottom) };
  }
  const target = after ? pos + node.nodeSize : pos;
  if (target >= from && target <= to) return null;
  return { target, line: line(rect.left, after ? rect.bottom : rect.top) };
}
