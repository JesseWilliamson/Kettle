"use client";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Maximize2, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { describe, isDone, statusOf } from "@/lib/pathway";
import { draw, shapeOf, type Drawing } from "@/lib/pathway-map";
import type { Pathway } from "@/lib/schema/pathway";
import { PieceList } from "./piece-list";
import { statusGlyph } from "./status-icon";
import "./pathway.css";

const svgNs = "http://www.w3.org/2000/svg";
function el(name: string, attributes: Record<string, string | number>, parent: Element) {
  const node = document.createElementNS(svgNs, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  parent.append(node);
  return node;
}
/** Adds each piece's status badge and "Now" tag. CSS shows the ones that apply. */
function badge(group: SVGGElement) {
  const rect = group.querySelector("rect")!;
  const box = { x: Number(rect.getAttribute("x")), y: Number(rect.getAttribute("y")), width: Number(rect.getAttribute("width")) };
  rect.setAttribute("rx", "10");
  rect.classList.add("pw-box");
  const mark = el("g", { class: "pw-badge", transform: `translate(${box.x + 14} ${box.y})` }, group);
  el("circle", { r: 8 }, mark);
  el("path", { class: "pw-half", d: "M0-4.6a4.6 4.6 0 0 1 0 9.2Z" }, mark);
  for (const status of ["shown", "known", "skipped"] as const)
    el("path", { class: "pw-glyph", "data-for": status, transform: "translate(-8 -8)", d: statusGlyph[status]! }, mark);
  const now = el("g", { class: "pw-now", transform: `translate(${box.x + box.width - 24} ${box.y})` }, group);
  el("rect", { x: -18, y: -9, width: 36, height: 18, rx: 9 }, now);
  el("text", { "text-anchor": "middle", y: 4 }, now).textContent = "Now";
}

type View = { x: number; y: number; k: number };
const MAX_ZOOM = 2;
/** A map opens no smaller than this. If it doesn't fit, it opens around the chosen or current piece. */
const READABLE = 0.59;
const PAD = 14;
/** Kept clear for the zoom buttons. */
const ZOOM_ROOM = 44;

/** Rows times their usual height. */
function roughHeight({ pieces }: Pathway) {
  const row = new Map<string, number>();
  // Pieces come after the ones they need.
  for (const p of pieces) row.set(p.id, 1 + Math.max(0, ...p.needs.map((id) => row.get(id) ?? 0)));
  return Math.max(...row.values()) * 80;
}

/**
 * The pathway drawn as a map. `still` is the copy in the conversation: it
 * doesn't pan or zoom, so it can't catch the page's scrolling.
 */
export function PathwayMap({
  pathway,
  narrow,
  still,
  selected,
  onSelect,
}: {
  pathway: Pathway;
  narrow: boolean;
  still?: boolean;
  selected?: string | null;
  onSelect: (id: string) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [drawing, setDrawing] = useState<Drawing>();
  const [failed, setFailed] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<View>();
  const [gliding, setGliding] = useState(false);
  const moved = useRef(false);
  const latest = useRef({ pathway, onSelect });
  latest.current = { pathway, onSelect };
  const shape = shapeOf(pathway);

  // Draw again only when pieces, titles or prerequisites change.
  useEffect(() => {
    let live = true;
    draw(latest.current.pathway, narrow).then(
      (next) => {
        if (!live) return;
        next.nodes.forEach(badge);
        moved.current = false;
        setFailed(false);
        setDrawing(next);
      },
      (e) => {
        console.warn("The map couldn’t be drawn:", e);
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [shape, narrow]);

  useLayoutEffect(() => {
    if (!drawing || !layer.current) return;
    layer.current.replaceChildren(drawing.svg);
  }, [drawing]);

  // States and names, applied to the drawing in place so that nothing moves.
  useLayoutEffect(() => {
    if (!drawing || drawing.nodes.length !== pathway.pieces.length) return;
    const held = document.activeElement;
    const stop = Math.max(0, pathway.pieces.findIndex((p) => p.id === (selected ?? pathway.current ?? pathway.next)));
    pathway.pieces.forEach((piece, i) => {
      const g = drawing.nodes[i];
      const status = statusOf(piece, pathway);
      g.dataset.status = status;
      g.toggleAttribute("data-selected", piece.id === selected);
      g.setAttribute("role", "button");
      g.setAttribute("aria-label", describe(piece, pathway));
      if (status === "current") g.setAttribute("aria-current", "step");
      else g.removeAttribute("aria-current");
      if (!drawing.nodes.includes(held as unknown as SVGGElement)) g.setAttribute("tabindex", i === stop ? "0" : "-1");
    });
    for (const { from, group } of drawing.edges) group.toggleAttribute("data-open", !!pathway.pieces[from] && isDone(pathway.pieces[from]));
  }, [drawing, pathway, selected]);

  useLayoutEffect(() => {
    const box = frame.current;
    if (!box) return;
    const measure = () => setSize({ width: box.clientWidth, height: box.clientHeight });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => watch.disconnect();
  }, [!!drawing]);

  // The whole map, as large as fits up to its own size; or, where that would be
  // too small to read, the part around the chosen or current piece.
  const fitted = (least: number): View | undefined => {
    if (!drawing || !size.width) return;
    const height = size.height - ZOOM_ROOM;
    const whole = Math.min(1, (size.width - PAD * 2) / drawing.width, still ? 1 : (height - PAD * 2) / drawing.height);
    const k = Math.max(whole, least);
    const at = pathway.pieces.findIndex((p) => p.id === (selected ?? pathway.current ?? pathway.next));
    const centre = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(drawing.nodes[at]?.getAttribute("transform") ?? "");
    const place = (room: number, length: number, focus?: string) => {
      const slack = room - length * k;
      if (slack >= 0 || !focus) return slack / 2;
      return Math.min(PAD, Math.max(slack - PAD, room / 2 - Number(focus) * k));
    };
    return { k, x: place(size.width, drawing.width, centre?.[1]), y: still ? PAD : place(height, drawing.height, centre?.[2]) };
  };
  const fit = fitted(READABLE);
  const fitKey = fit && [fit.k, fit.x, fit.y].join();
  // A new current piece brings the view back to it; until then a view the user
  // chose stays.
  const at = useRef(pathway.current);
  useLayoutEffect(() => {
    if (at.current !== pathway.current) {
      at.current = pathway.current;
      moved.current = false;
      setGliding(true);
    }
    if (fit && !moved.current) setView(fit);
  }, [fitKey, pathway.current]);

  const zoom = (by: number, at = { x: size.width / 2, y: size.height / 2 }) =>
    setView((v) => {
      if (!v || !fit) return v;
      const k = Math.min(MAX_ZOOM, Math.max(0.3, v.k * by));
      moved.current = true;
      return { k, x: at.x - ((at.x - v.x) * k) / v.k, y: at.y - ((at.y - v.y) * k) / v.k };
    });
  const glide = (change: () => void) => {
    setGliding(true);
    change();
  };

  // Drag to pan, pinch or wheel to zoom.
  useEffect(() => {
    const box = frame.current;
    if (!box || still || !drawing) return;
    const touches = new Map<number, { x: number; y: number }>();
    let travelled = 0;
    const local = (e: { clientX: number; clientY: number }) => {
      const r = box.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if (!touches.size) travelled = 0;
      touches.set(e.pointerId, local(e));
      setGliding(false);
    };
    const move = (e: PointerEvent) => {
      const before = touches.get(e.pointerId);
      if (!before) return;
      const now = local(e);
      travelled += Math.hypot(now.x - before.x, now.y - before.y);
      // Keep a drag that leaves the map, without taking clicks from pieces.
      if (travelled > 4 && !box.hasPointerCapture(e.pointerId)) box.setPointerCapture(e.pointerId);
      const other = [...touches].find(([id]) => id !== e.pointerId)?.[1];
      touches.set(e.pointerId, now);
      if (travelled <= 4) return;
      moved.current = true;
      if (other) {
        const by = Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(before.x - other.x, before.y - other.y));
        zoomRef.current(by, { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 });
      } else setView((v) => v && { ...v, x: v.x + now.x - before.x, y: v.y + now.y - before.y });
    };
    const up = (e: PointerEvent) => touches.delete(e.pointerId);
    // The click that ends a drag isn't a choice.
    const click = (e: MouseEvent) => {
      if (travelled > 4) e.stopPropagation();
      travelled = 0;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      setGliding(false);
      zoomRef.current(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.01 : 0.003)), local(e));
    };
    box.addEventListener("pointerdown", down);
    box.addEventListener("pointermove", move);
    box.addEventListener("pointerup", up);
    box.addEventListener("pointercancel", up);
    box.addEventListener("click", click, true);
    box.addEventListener("wheel", wheel, { passive: false });
    return () => {
      box.removeEventListener("pointerdown", down);
      box.removeEventListener("pointermove", move);
      box.removeEventListener("pointerup", up);
      box.removeEventListener("pointercancel", up);
      box.removeEventListener("click", click, true);
      box.removeEventListener("wheel", wheel);
    };
  }, [still, !!drawing]);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const pieceAt = (target: EventTarget) => {
    const g = (target as Element).closest?.("g.node");
    return g && drawing ? drawing.nodes.indexOf(g as SVGGElement) : -1;
  };
  // One tab stop; arrows move through the pieces in order.
  const onKeyDown = (e: KeyboardEvent) => {
    const i = pieceAt(e.target);
    if (i < 0 || !drawing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      return onSelect(pathway.pieces[i].id);
    }
    const last = drawing.nodes.length - 1;
    const to =
      e.key === "ArrowDown" || e.key === "ArrowRight" ? Math.min(last, i + 1)
      : e.key === "ArrowUp" || e.key === "ArrowLeft" ? Math.max(0, i - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : -1;
    if (to < 0) return;
    e.preventDefault();
    drawing.nodes.forEach((g, k) => g.setAttribute("tabindex", k === to ? "0" : "-1"));
    drawing.nodes[to].focus({ preventScroll: !still });
    reveal(to);
  };
  /** Brings a piece that is out of sight into the map. */
  const reveal = (i: number) => {
    if (still || !drawing?.nodes[i] || !frame.current) return;
    const box = frame.current.getBoundingClientRect();
    const r = drawing.nodes[i].getBoundingClientRect();
    if (r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom)
      glide(() => {
        moved.current = true;
        setView((v) => v && { ...v, x: v.x + (box.left + box.right - r.left - r.right) / 2, y: v.y + (box.top + box.bottom - r.top - r.bottom) / 2 });
      });
  };

  // The details of a chosen piece take some of the map's room.
  useEffect(() => {
    if (selected && moved.current) reveal(pathway.pieces.findIndex((p) => p.id === selected));
  }, [selected, size.width, size.height]);

  if (failed || !drawing)
    return (
      <div
        className={failed ? "h-full overflow-y-auto" : "h-full animate-in overflow-hidden fill-mode-backwards delay-700 fade-in-0"}
        // About the height the map will have, so that little moves when it comes.
        style={still && !failed ? { height: roughHeight(pathway) } : undefined}
        aria-busy={!failed}
      >
        <PieceList pathway={pathway} selected={selected} onSelect={onSelect} />
      </div>
    );
  const cropped = still && !!fit && drawing.width * fit.k > size.width;
  return (
    <div
      ref={frame}
      className="pw-map"
      data-still={still || undefined}
      data-cropped={cropped || undefined}
      style={still && fit ? { height: drawing.height * fit.k + PAD * 2 } : undefined}
      role="group"
      aria-label={"Map of " + pathway.topic}
      onKeyDown={onKeyDown}
      onClick={(e) => {
        const i = pieceAt(e.target);
        if (i >= 0) onSelect(pathway.pieces[i].id);
      }}
    >
      <div
        ref={layer}
        className="pw-layer"
        data-gliding={gliding || undefined}
        style={{ width: drawing.width, height: drawing.height, transform: view && `translate(${view.x}px, ${view.y}px) scale(${view.k})`, visibility: view ? undefined : "hidden" }}
      />
      {!still && (
        <div className="absolute right-2 bottom-2 flex rounded-lg border bg-raised" role="group" aria-label="Zoom">
          <Button variant="ghost" size="icon" aria-label="Zoom in" title="Zoom in" onClick={() => glide(() => zoom(1.3))}>
            <Plus />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Zoom out" title="Zoom out" onClick={() => glide(() => zoom(1 / 1.3))}>
            <Minus />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Fit the map"
            title="Fit the map"
            onClick={() =>
              glide(() => {
                moved.current = true;
                setView(fitted(0));
              })
            }
          >
            <Maximize2 />
          </Button>
        </div>
      )}
    </div>
  );
}
