"use client";

// The drawing itself: lines in SVG, labels and the points one can drag in HTML
// above it. Labels are placed after each change, once their size is known.
import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { dragTo, nudge, type Spot } from "@/lib/diagram/drag";
import { countsInPi, fit, isEqual, ticks, type Bounds, type Fit } from "@/lib/diagram/frame";
import { placeLabels, type Wanted } from "@/lib/diagram/labels";
import { layOut, paddingOf } from "@/lib/diagram/lay";
import type { Dot, Model, State } from "@/lib/diagram/model";
import { typeset, type Filled } from "@/lib/diagram/text";

export function Figure({
  model, bounds, state, alt, tallest, describedBy, onChange,
}: {
  model: Model;
  bounds: Bounds;
  state: State;
  alt: string;
  /** The most room there is, for a drawing of this width. */
  tallest: (width: number) => number;
  describedBy: string;
  onChange: (state: State) => void;
}) {
  const { diagram } = model;
  const { axes, grid } = diagram.view;
  const stage = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const clip = useId();
  const [width, setWidth] = useState(0);
  const [held, setHeld] = useState<string>();
  useLayoutEffect(() => {
    const el = stage.current!;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const padding = useMemo(() => paddingOf(model, bounds, width || 600), [model, bounds, width]);
  const high = tallest(width);
  const { view, laid, dots, labels, lines, blocks } = layOut(model, state, fit(bounds, width || 600, high, isEqual(model), padding));
  const chosen = useRef(new Map<string, number>());
  const sizes = useRef(new Map<string, { w: number; h: number }>());
  const lastWidth = useRef(0);
  useLayoutEffect(() => {
    if (!width) return;
    if (lastWidth.current !== width) chosen.current.clear();
    lastWidth.current = width;
    const nodes = new Map([...layer.current!.children].map((n) => [(n as HTMLElement).dataset.key!, n as HTMLElement]));
    if (sizes.current.size > 400) sizes.current.clear();
    const wanted: Wanted[] = labels.map((l) => {
        let size = sizes.current.get(l.text.html);
        if (!size) sizes.current.set(l.text.html, (size = { w: nodes.get(l.key)!.offsetWidth, h: nodes.get(l.key)!.offsetHeight }));
        return { key: l.key, ...size, spots: l.spots(size.w, size.h) };
    });
    const placed = placeLabels(wanted, lines, blocks, view, chosen.current);
    chosen.current = new Map([...placed].map(([key, p]) => [key, p.choice]));
    for (const { key, w, h } of wanted) {
      const p = placed.get(key);
      const node = nodes.get(key)!;
      node.style.visibility = p ? "visible" : "hidden";
      if (p) node.style.transform = `translate(${(p.x - w / 2).toFixed(1)}px, ${(p.y - h / 2).toFixed(1)}px)`;
    }
  });
  // The fonts of formulas change the labels' sizes when they arrive.
  const [, redraw] = useState(0);
  useLayoutEffect(() => {
    let live = true;
    void document.fonts?.ready.then(() => {
      sizes.current.clear();
      if (live) redraw((n) => n + 1);
    });
    return () => void (live = false);
  }, [width > 0]);

  // --- dragging ---
  const handles = dots.filter((d) => d.drag);
  const grab = useRef<{ name: string; drag: string[]; dx: number; dy: number; id: number }>(null);
  const here = (e: PointerEvent): Spot => {
    const box = stage.current!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || grab.current) return;
    const p = here(e);
    // Where two points' areas overlap, the nearer one is meant.
    const nearest = [...handles].sort((a, b) => Math.hypot(a.spot.x - p.x, a.spot.y - p.y) - Math.hypot(b.spot.x - p.x, b.spot.y - p.y))[0];
    e.currentTarget.setPointerCapture(e.pointerId);
    grab.current = { name: nearest.name, drag: nearest.drag!, dx: nearest.spot.x - p.x, dy: nearest.spot.y - p.y, id: e.pointerId };
    setHeld(nearest.name);
  };
  const move = (e: PointerEvent) => {
    const g = grab.current;
    if (!g || g.id !== e.pointerId) return;
    const p = here(e);
    const next = dragTo(model, g.name, g.drag, state, view, { x: p.x + g.dx, y: p.y + g.dy });
    if (g.drag.some((n) => next[n] !== state[n])) onChange(next);
  };
  const up = (e: PointerEvent) => {
    if (grab.current?.id !== e.pointerId) return;
    grab.current = null;
    setHeld(undefined);
  };
  const key = (e: KeyboardEvent, d: Dot) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const way = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } }[e.key];
    const end = e.key === "Home" ? "min" : e.key === "End" ? "max" : undefined;
    if (!way && !(end && d.drag!.length === 1)) return;
    e.preventDefault();
    if (way) return onChange(nudge(model, d.name, d.drag!, state, view, way, e.shiftKey ? 10 : 1));
    const c = diagram.controls.find((c) => c.name === d.drag![0])!;
    onChange({ ...state, [c.name]: c[end!] });
  };

  return (
    <div ref={stage} className="dg-stage" style={{ height: view.height }} data-held={held ? "" : undefined}>
      {width > 0 && (
        <svg width={view.width} height={view.height} role="img" aria-label={alt}>
          <clipPath id={clip}>
            <rect width={view.width} height={view.height} />
          </clipPath>
          {(axes || grid) && <Axes view={view} axes={!!axes} named={!!diagram.view.xlabel} titled={!!diagram.view.ylabel} grid={!!grid} pi={[countsInPi(diagram.view.x), countsInPi(diagram.view.y)]} />}
          <g clipPath={`url(#${clip})`}>
            {laid.map((l) => l.area && <path key={l.shape.key} className="dg-area" data-color={l.shape.style.color} d={l.area} />)}
            {laid.map((l) => (
              <g key={l.shape.key} data-color={l.shape.style.color} data-type={l.shape.type}>
                {l.stroke && !(l.shape.type === "polygon" && l.shape.box && l.shape.style.fill && l.shape.key.includes(":")) && <path className="dg-line" data-dashed={l.shape.style.dashed} d={l.stroke} />}
                {l.head && <path className="dg-head" d={l.head} />}
              </g>
            ))}
            {dots.map((d) => d.dot && !d.drag && <circle key={d.name} className="dg-dot" data-color={d.color} cx={d.spot.x} cy={d.spot.y} r={4.5} />)}
          </g>
        </svg>
      )}
      {axes && diagram.view.xlabel && <AxisName at={{ right: 10, top: Math.min(view.height - 21, Math.max(4, view.y(0) + 19)) }} text={typeset(diagram.view.xlabel)} />}
      {axes && diagram.view.ylabel && <AxisName at={{ left: view.x(0) < 60 ? 10 : Math.min(view.width - 80, view.x(0) - 8), top: 5 }} text={typeset(diagram.view.ylabel)} />}
      <div ref={layer} aria-hidden="true">
        {labels.map((l) => (
          <span key={l.key} data-key={l.key} className="dg-label" data-color={l.color} dangerouslySetInnerHTML={{ __html: l.text.html }} />
        ))}
      </div>
      {width > 0 &&
        handles.map((d) => {
          const [first] = d.drag!.map((n) => diagram.controls.find((c) => c.name === n)!);
          const said = d.drag!.map((n) => {
            const c = diagram.controls.find((c) => c.name === n)!;
            return (d.drag!.length > 1 ? n + " " : "") + Number(state[n].toPrecision(6)) + (c.unit ? " " + typeset(c.unit).plain : "");
          });
          return (
            <div
              key={d.name}
              className="dg-handle"
              data-color={d.color}
              data-held={held === d.name || undefined}
              style={{ transform: `translate(${d.spot.x}px, ${d.spot.y}px)` }}
              role="slider"
              tabIndex={0}
              aria-label={"Move " + (d.label?.plain || "point " + d.name)}
              aria-valuemin={first.min}
              aria-valuemax={first.max}
              aria-valuenow={state[first.name]}
              aria-valuetext={said.join(", ")}
              aria-describedby={describedBy}
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
              onLostPointerCapture={up}
              onKeyDown={(e) => key(e, d)}
            />
          );
        })}
    </div>
  );
}

function AxisName({ at, text }: { at: CSSProperties; text: Filled }): ReactNode {
  return <span className="dg-axis-name" style={at} aria-hidden="true" dangerouslySetInnerHTML={{ __html: text.html }} />;
}

function Axes({ view, axes, named, titled, grid, pi }: { /** The y axis has a name above it. */ titled: boolean; view: Fit; axes: boolean; /** The x axis has a name under it. */ named: boolean; grid: boolean; pi: [boolean, boolean] }) {
  const { width, height, bounds } = view;
  const xs = ticks(bounds.x, 56 / view.unit[0], pi[0]);
  const ys = ticks(bounds.y, 40 / view.unit[1], pi[1]);
  // The axes go through 0, or along the edge nearest to it.
  const x0 = Math.min(width - 14, Math.max(34, view.x(0)));
  const y0 = Math.min(height - (named ? 40 : 22), Math.max(14, view.y(0)));
  const outside = view.x(0) < 34;
  const top = titled ? 26 : 0;
  return (
    <g aria-hidden="true">
      {grid && (
        <path className="dg-grid" d={xs.map((t) => `M${view.x(t.at).toFixed(1)} 0V${height}`).join("") + ys.map((t) => `M0 ${view.y(t.at).toFixed(1)}H${width}`).join("")} />
      )}
      {axes && (
        <>
          <path className="dg-axis" d={`M${outside ? x0 : 0} ${y0}H${width}M${x0} ${top}V${view.y(0) > height - (named ? 40 : 22) ? y0 : height}`} />
          {xs.map((t) => view.x(t.at) > 12 && view.x(t.at) < width - 12 && Math.abs(view.x(t.at) - x0) > 10 && (
            <text key={"x" + t.at} className="dg-tick" x={view.x(t.at)} y={y0 + 16} textAnchor="middle">{t.label}</text>
          ))}
          {ys.map((t) => view.y(t.at) > top + 10 && view.y(t.at) < height - 8 && Math.abs(view.y(t.at) - y0) > 10 && (
            <text key={"y" + t.at} className="dg-tick" x={x0 - 7} y={view.y(t.at) + 4} textAnchor="end">{t.label}</text>
          ))}
        </>
      )}
    </g>
  );
}
