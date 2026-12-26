"use client";

import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Waypoints, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { inside, placeOf, resized, setMapWindow, type Layout, type Rect, type Size } from "@/lib/pathway-window";

type Edge = { x: -1 | 0 | 1; y: -1 | 0 | 1 };
const edges: [Edge, string][] = [
  [{ x: 0, y: -1 }, "inset-x-0 top-0 h-1.5 cursor-ns-resize"],
  [{ x: 0, y: 1 }, "inset-x-0 bottom-0 h-1.5 cursor-ns-resize"],
  [{ x: -1, y: 0 }, "inset-y-0 left-0 w-1.5 cursor-ew-resize"],
  [{ x: 1, y: 0 }, "inset-y-0 right-0 w-1.5 cursor-ew-resize"],
  [{ x: -1, y: -1 }, "top-0 left-0 size-3 cursor-nwse-resize"],
  [{ x: 1, y: 1 }, "right-0 bottom-0 size-3 cursor-nwse-resize"],
  [{ x: 1, y: -1 }, "top-0 right-0 size-3 cursor-nesw-resize"],
  [{ x: -1, y: 1 }, "bottom-0 left-0 size-3 cursor-nesw-resize"],
];
const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** The map's floating window. Its title is the handle: drag it, or use the arrow keys. */
export function PathwayWindow({
  title,
  folded,
  style,
  area,
  tools,
  onClose,
  onEscape,
  children,
}: {
  title: string;
  folded: boolean;
  style: Layout["style"];
  area: Size;
  tools?: ReactNode;
  onClose: () => void;
  onEscape: () => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLElement>(null);
  // Where it is during a drag. Afterwards `style` says.
  const [held, setHeld] = useState<Rect>();
  const rect = (): Rect => {
    const el = box.current!;
    return { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
  };
  const keep = (r: Rect, sized: boolean) => setMapWindow({ place: placeOf(r, area), ...(sized && { size: { w: r.w, h: r.h } }) });
  const reset = () => setMapWindow({ place: undefined, size: undefined });

  const drag = (e: PointerEvent<HTMLElement>, edge?: Edge) => {
    if (e.button !== 0) return;
    const handle = e.currentTarget;
    const from = rect();
    const start = { x: e.clientX, y: e.clientY };
    let now: Rect | undefined;
    handle.setPointerCapture(e.pointerId);
    handle.onpointermove = (m) => {
      const dx = m.clientX - start.x;
      const dy = m.clientY - start.y;
      if (!now && Math.hypot(dx, dy) < 3) return;
      now = edge ? resized(from, edge, dx, dy, area) : inside({ ...from, x: from.x + dx, y: from.y + dy }, area);
      setHeld(now);
    };
    handle.onlostpointercapture = () => {
      handle.onpointermove = handle.onlostpointercapture = null;
      if (now) keep(now, !!edge);
      setHeld(undefined);
    };
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Home") {
      e.preventDefault();
      return reset();
    }
    const by = arrows[e.key];
    if (!by || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    const [dx, dy] = [by[0] * 20, by[1] * 20];
    const from = rect();
    if (!e.shiftKey) return keep(inside({ ...from, x: from.x + dx, y: from.y + dy }, area), false);
    if (folded) return;
    // The edges away from the nearest corner move, so it grows into free space.
    const near = placeOf(from, area);
    const edge: Edge = { x: near.left === undefined ? -1 : 1, y: near.top === undefined ? -1 : 1 };
    // Right and down make it larger, whichever edges those are.
    keep(resized(from, edge, dx * edge.x, dy * edge.y, area), true);
  };

  const position: CSSProperties = held ? { left: held.x, top: held.y, width: held.w, height: held.h } : style;
  return (
    <aside
      ref={box}
      aria-label="Map"
      className="absolute z-4 flex animate-in flex-col overflow-hidden rounded-[13px] border border-input bg-sidebar shadow-[0_9px_28px_#0002,0_1px_5px_#0002] transition-none duration-200 fade-in-0 motion-reduce:animate-none print:hidden"
      style={position}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        e.preventDefault();
        onEscape();
      }}
    >
      <div className="flex h-[34px] flex-none items-center gap-[3px] pr-[5px] text-muted-foreground pointer-coarse:h-11 [&_[data-slot=button]]:size-[25px] pointer-coarse:[&_[data-slot=button]]:size-9 [&_[data-slot=button]_svg]:size-3.5!">
        <button
          className="flex h-full min-w-0 flex-1 cursor-grab touch-none items-center gap-2 rounded-tl-[12px] pl-[11px] text-left text-xs font-[540] select-none focus-visible:-outline-offset-2 active:cursor-grabbing"
          aria-label={"Move the map of " + title}
          aria-description="Arrow keys move it. With Shift they change its size. Home puts it back."
          title="Drag to move. Double-click to put it back."
          onPointerDown={(e) => drag(e)}
          onDoubleClick={reset}
          onKeyDown={onKeyDown}
        >
          <Waypoints className="size-3.5 flex-none" />
          <span className="truncate">{title}</span>
        </button>
        {!folded && tools}
        <Button
          variant="ghost"
          size="icon"
          aria-label={folded ? "Expand map" : "Collapse map"}
          aria-expanded={!folded}
          title={folded ? "Expand map" : "Collapse map"}
          onClick={() => setMapWindow({ folded: !folded })}
        >
          {folded ? <ChevronUp /> : <ChevronDown />}
        </Button>
        <Button variant="ghost" size="icon" aria-label="Close map" title="Close map" onClick={onClose}>
          <X />
        </Button>
      </div>
      {/* Kept while collapsed, so that the map needn't be drawn again. */}
      <div className={folded ? "hidden" : "contents"}>{children}</div>
      {!folded && edges.map(([edge, at]) => <span key={at} aria-hidden="true" className={"absolute touch-none " + at} onPointerDown={(e) => drag(e, edge)} />)}
    </aside>
  );
}
