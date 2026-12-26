"use client";

// The drawing itself: lines in SVG, labels and the points one can drag in HTML
// above it. Labels are placed after each change, once their size is known.
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { dragTo, nudge, spotOf, type Spot } from "@/lib/diagram/drag";
import { countsInPi, fit, isEqual, ticks, trace, type Bounds, type Fit, type Pad } from "@/lib/diagram/frame";
import { placeLabels, type Line, type Wanted } from "@/lib/diagram/labels";
import type { Dot, Drawn, Model, State, XY } from "@/lib/diagram/model";
import { typeset, type Filled } from "@/lib/diagram/text";

const HEAD = 9;
const MARK = 22;
const HANDLE = 8;
const xy = ([x, y]: XY) => x.toFixed(1) + " " + y.toFixed(1);
const path = (points: XY[], closed = false) => "M" + points.map(xy).join("L") + (closed ? "Z" : "");
const unit = (a: XY, b: XY): XY => {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
};

/** A shape in pixels: paths to draw, lines to keep labels off, and where its label can go. */
type Laid = { shape: Drawn; stroke?: string; area?: string; head?: string; lines: Line[]; spots: (w: number, h: number) => { x: number; y: number; cost?: number }[] };
const joined = (points: XY[], closed = false): Line[] => points.flatMap((p, i) => (i ? [[...points[i - 1], ...p] as Line] : closed ? [[...points.at(-1)!, ...p] as Line] : []));

function lay(shape: Drawn, view: Fit, middle: Spot): Laid | undefined {
  const at = ([x, y]: XY): XY => [view.x(x), view.y(y)];
  const far = 4 * (view.width + view.height);
  const sane = (points: XY[]) => points.every((p) => Math.abs(p[0]) < far && Math.abs(p[1]) < far);
  /** Beside a place, on the side given by a direction. */
  const beside = ([x, y]: XY, [dx, dy]: XY, w: number, h: number, gap: number, cost = 0) => ({ x: x + dx * gap + dx * (w / 2), y: y + dy * gap + dy * (h / 2), cost });
  const around = (c: XY, r: number, turns: number[]) => (w: number, h: number) =>
    turns.map((t, i) => beside([c[0] + r * Math.cos(t), c[1] - r * Math.sin(t)], [Math.cos(t), -Math.sin(t)], w, h, 6, i * 2));

  if (shape.type === "curve") {
    const pieces = trace(shape, view.bounds.y[1] - view.bounds.y[0], Math.min(320, Math.ceil(view.width / 2.5))).map((piece) => piece.map(([x, y]): XY => at([x, Math.max(-1e6, Math.min(1e6, y))])).map(([x, y]): XY => [x, Math.max(-far, Math.min(far, y))]));
    if (!pieces.length) return;
    const floor = Math.max(0, Math.min(view.height, view.y(0)));
    const inside = pieces.flat().filter(([x, y]) => x > 4 && x < view.width - 4 && y > 4 && y < view.height - 4);
    return {
      shape,
      stroke: pieces.map((p) => path(p)).join(""),
      ...(shape.style.fill ? { area: pieces.map((p) => path(shape.plain ? [[p[0][0], floor], ...p, [p.at(-1)![0], floor]] : p, true)).join("") } : {}),
      lines: pieces.flatMap((p) => joined(p.filter((_, i) => i % 5 === 0 || i === p.length - 1))),
      spots: (w, h) =>
        [0.97, 0.88, 0.78, 0.66, 0.5, 0.35, 0.2, 0.06].flatMap((k, i) => {
          const n = Math.round(k * (inside.length - 1));
          const [p, a, b] = [inside[n], inside[Math.max(0, n - 4)], inside[Math.min(inside.length - 1, n + 4)]];
          if (!p) return [];
          const [ux, uy] = unit(a, b);
          return [beside(p, [uy, -ux], w, h, 7, i * 3), beside(p, [-uy, ux], w, h, 7, i * 3 + 2)];
        }),
    };
  }
  if (shape.type === "text") {
    const p = at(shape.at);
    return sane([p]) ? { shape, lines: [], spots: () => [[0, 0], [0, -10], [0, 10], [12, 0], [-12, 0]].map(([dx, dy], i) => ({ x: p[0] + dx, y: p[1] + dy, cost: i * 8 })) } : undefined;
  }
  if (shape.type === "circle" || shape.type === "arc") {
    const c = at(shape.center);
    if (!sane([c]) || !Number.isFinite(shape.r)) return;
    const [from, to] = shape.type === "arc" ? [shape.from, shape.to] : [0, 2 * Math.PI];
    const n = Math.max(12, Math.min(180, Math.ceil(Math.abs(to - from) * 24)));
    // As points, since the two scales may differ.
    const points = Array.from({ length: n + 1 }, (_, i): XY => {
      const t = from + ((to - from) * i) / n;
      return at([shape.center[0] + shape.r * Math.cos(t), shape.center[1] + shape.r * Math.sin(t)]);
    });
    const r = shape.r * view.unit[0];
    const turns = shape.type === "arc" ? [0.5, 0.3, 0.7].map((k) => from + (to - from) * k) : [1, 3, 5, 7, 2, 6].map((k) => (k * Math.PI) / 4);
    const whole = shape.type === "circle";
    return { shape, stroke: path(points, whole), ...(shape.style.fill ? { area: path(whole ? points : [c, ...points], true) } : {}), lines: joined(points.filter((_, i) => i % 3 === 0 || i === n)), spots: around(c, r, turns) };
  }

  let points = shape.points.map(at);
  if (!sane(points)) return;
  if (shape.type === "angle") {
    const [a, v, b] = points;
    const [ua, ub] = [unit(v, a), unit(v, b)];
    const cos = ua[0] * ub[0] + ua[1] * ub[1];
    const legs = Math.min(Math.hypot(a[0] - v[0], a[1] - v[1]), Math.hypot(b[0] - v[0], b[1] - v[1]));
    if (legs < 4) return;
    const right = Math.abs(cos) < 2e-3;
    const size = Math.min(right ? 12 : MARK, legs * 0.6);
    const out = (u: XY, r = size): XY => [v[0] + u[0] * r, v[1] + u[1] * r];
    const sweep = ua[0] * ub[1] - ua[1] * ub[0] > 0 ? 1 : 0;
    const across: XY = [ua[0] + ub[0], ua[1] + ub[1]];
    const length = Math.hypot(...across);
    const way: XY = length < 1e-6 ? [ua[1], -ua[0]] : [across[0] / length, across[1] / length];
    return {
      shape,
      stroke: right ? path([out(ua), [v[0] + (ua[0] + ub[0]) * size, v[1] + (ua[1] + ub[1]) * size], out(ub)]) : `M${xy(out(ua))}A${size} ${size} 0 0 ${sweep} ${xy(out(ub))}`,
      ...(shape.style.fill ? { area: `M${xy(v)}L${xy(out(ua))}A${size} ${size} 0 0 ${sweep} ${xy(out(ub))}Z` } : {}),
      lines: [],
      spots: (w, h) => [size + 5, size + 16, size + 30].map((d, i) => beside(out(way, d), way, w, h, 0, i * 4)).concat(beside(v, [-way[0], -way[1]], w, h, 8, 14)),
    };
  }
  if (shape.type === "polygon") {
    const c: XY = [points.reduce((t, p) => t + p[0], 0) / points.length, points.reduce((t, p) => t + p[1], 0) / points.length];
    const top = Math.min(...points.map((p) => p[1]));
    return { shape, stroke: path(points, true), ...(shape.style.fill ? { area: path(points, true) } : {}), lines: joined(points, true), spots: (_, h) => [{ x: c[0], y: c[1] }, { x: c[0], y: top - h / 2 - 5, cost: 4 }, { x: c[0], y: c[1] + 14, cost: 4 }] };
  }
  const middleLeg = Math.floor((points.length - 1) / 2);
  const [a, b] = [points[middleLeg], points[middleLeg + 1]];
  let head: string | undefined;
  if (shape.arrow) {
    const tip = points.at(-1)!;
    const [ux, uy] = unit(points.at(-2)!, tip);
    const back: XY = [tip[0] - ux * HEAD, tip[1] - uy * HEAD];
    if (Math.hypot(tip[0] - points.at(-2)![0], tip[1] - points.at(-2)![1]) > 2) head = path([tip, [back[0] - uy * 4.2, back[1] + ux * 4.2], [back[0] + uy * 4.2, back[1] - ux * 4.2]], true);
    points = [...points.slice(0, -1), [tip[0] - ux * (HEAD - 1), tip[1] - uy * (HEAD - 1)]];
  }
  if (shape.extend) {
    const [u, w] = [unit(points[1], points[0]), unit(points.at(-2)!, points.at(-1)!)];
    points = [[points[0][0] + u[0] * far, points[0][1] + u[1] * far], ...points.slice(1, -1), [points.at(-1)![0] + w[0] * far, points.at(-1)![1] + w[1] * far]];
  }
  const [ux, uy] = unit(a, b);
  const outward = (uy * (a[0] + b[0] - 2 * middle.x) - ux * (a[1] + b[1] - 2 * middle.y)) >= 0 ? 1 : -1;
  return {
    shape, stroke: path(points), head, lines: joined(points),
    spots: (w, h) =>
      [0.5, 0.38, 0.62, 0.25, 0.75].flatMap((k, i) => {
        const p: XY = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
        // Beyond the box's own reach towards the line.
        const gap = (Math.abs(uy) * w + Math.abs(ux) * h) / 2 + 5;
        return [1, -1].map((side) => ({ x: p[0] + uy * outward * side * gap, y: p[1] - ux * outward * side * gap, cost: i * 3 + (side < 0 ? 5 : 0) }));
      }),
  };
}

type Label = { key: string; html: string; color: string; order: number; spots: Laid["spots"] };
const ORDER = { text: 0, angle: 2, arc: 3, line: 4, curve: 5, polygon: 6, circle: 7 };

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

  const scene = model.evaluate(state);
  const pad = useMemo((): Pad => {
    if (axes) return { left: bounds.x[0] >= 0 ? 38 : 16, right: 16, top: 16, bottom: bounds.y[0] >= 0 ? 28 : 16 };
    // Room for the longest label beside the outermost point.
    const longest = Math.max(0, ...scene.dots.map((d) => d.label?.plain.length ?? 0), ...scene.shapes.map((s) => (s.type === "line" ? (s.label?.plain.length ?? 0) : 0)));
    const side = Math.min(64, Math.max(22, longest * 7 + 10));
    return { left: side, right: side, top: 28, bottom: 28 };
  }, [model, bounds, axes]);
  const high = tallest(width);
  const view = useMemo(() => fit(bounds, width || 600, high, isEqual(model), pad), [bounds, width, high, model, pad]);

  const spot = (p: XY): Spot => ({ x: view.x(p[0]), y: view.y(p[1]) });
  const dots = scene.dots.map((d) => ({ ...d, spot: spot(d.at) })).filter((d) => Number.isFinite(d.spot.x) && Number.isFinite(d.spot.y));
  // Curves read the model as it was just evaluated, so they are laid out now.
  const corners = scene.shapes.flatMap((s) => (s.type === "line" || s.type === "polygon" ? s.points : [])).map(spot).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const middle = corners.length ? { x: corners.reduce((t, p) => t + p.x, 0) / corners.length, y: corners.reduce((t, p) => t + p.y, 0) / corners.length } : { x: view.width / 2, y: view.height / 2 };
  const laid = scene.shapes.map((s) => lay(s, view, middle)).filter((l): l is Laid => !!l);

  const labels: Label[] = [
    ...laid.flatMap((l) => (l.shape.label ? [{ key: l.shape.key, html: l.shape.label.html, color: l.shape.style.color, order: ORDER[l.shape.type], spots: l.spots }] : [])),
    ...dots.flatMap((d) => (d.label ? [{ key: "." + d.name, html: d.label.html, color: "ink", order: 1, spots: dotSpots(d, middle) }] : [])),
  ];
  const chosen = useRef(new Map<string, number>());
  const sizes = useRef(new Map<string, { w: number; h: number }>());
  const lastWidth = useRef(0);
  useLayoutEffect(() => {
    if (!width) return;
    if (lastWidth.current !== width) chosen.current.clear();
    lastWidth.current = width;
    const nodes = new Map([...layer.current!.children].map((n) => [(n as HTMLElement).dataset.key!, n as HTMLElement]));
    if (sizes.current.size > 400) sizes.current.clear();
    const wanted: Wanted[] = [...labels]
      .sort((a, b) => a.order - b.order)
      .map((l) => {
        let size = sizes.current.get(l.html);
        if (!size) sizes.current.set(l.html, (size = { w: nodes.get(l.key)!.offsetWidth, h: nodes.get(l.key)!.offsetHeight }));
        return { key: l.key, ...size, spots: l.spots(size.w, size.h) };
      });
    const placed = placeLabels(wanted, laid.flatMap((l) => l.lines), dots.filter((d) => d.dot).map((d) => ({ ...d.spot, r: d.drag ? HANDLE + 3 : 5 })), view, chosen.current);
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
          {(axes || grid) && <Axes view={view} axes={!!axes} grid={!!grid} pi={[countsInPi(diagram.view.x), countsInPi(diagram.view.y)]} />}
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
      {axes && diagram.view.xlabel && <AxisName side="x" text={typeset(diagram.view.xlabel)} />}
      {axes && diagram.view.ylabel && <AxisName side="y" text={typeset(diagram.view.ylabel)} />}
      <div ref={layer} aria-hidden="true">
        {labels.map((l) => (
          <span key={l.key} data-key={l.key} className="dg-label" data-color={l.color} dangerouslySetInnerHTML={{ __html: l.html }} />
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

function dotSpots({ spot, drag, dot }: { spot: Spot; drag?: string[]; dot: boolean }, middle: Spot): Laid["spots"] {
  const length = Math.hypot(spot.x - middle.x, spot.y - middle.y) || 1;
  const away = [(spot.x - middle.x) / length, (spot.y - middle.y) / length];
  const gap = drag ? HANDLE + 6 : dot ? 7 : 3;
  const ways = Array.from({ length: 8 }, (_, i) => [Math.round(Math.cos((i * Math.PI) / 4) * 1.4) , Math.round(Math.sin((i * Math.PI) / 4) * 1.4)]);
  return (w, h) =>
    ways.map(([dx, dy]) => {
      const slant = dx && dy ? 0.75 : 1;
      return { x: spot.x + dx * (w / 2 + gap) * slant + (slant < 1 ? dx * 2 : 0), y: spot.y + dy * (h / 2 + gap) * slant, cost: 8 * (1 - (dx * away[0] + dy * away[1]) / Math.hypot(dx, dy)) };
    });
}

function AxisName({ side, text }: { side: "x" | "y"; text: Filled }): ReactNode {
  return <span className="dg-axis-name" data-side={side} aria-hidden="true" dangerouslySetInnerHTML={{ __html: text.html }} />;
}

function Axes({ view, axes, grid, pi }: { view: Fit; axes: boolean; grid: boolean; pi: [boolean, boolean] }) {
  const { width, height, bounds } = view;
  const xs = ticks(bounds.x, 56 / view.unit[0], pi[0]);
  const ys = ticks(bounds.y, 40 / view.unit[1], pi[1]);
  // The axes go through 0, or along the edge nearest to it.
  const x0 = Math.min(width - 14, Math.max(34, view.x(0)));
  const y0 = Math.min(height - 22, Math.max(14, view.y(0)));
  const outside = view.x(0) < 34;
  return (
    <g aria-hidden="true">
      {grid && (
        <path className="dg-grid" d={xs.map((t) => `M${view.x(t.at).toFixed(1)} 0V${height}`).join("") + ys.map((t) => `M0 ${view.y(t.at).toFixed(1)}H${width}`).join("")} />
      )}
      {axes && (
        <>
          <path className="dg-axis" d={`M${outside ? x0 : 0} ${y0}H${width}M${x0} 0V${view.y(0) > height - 22 ? y0 : height}`} />
          {xs.map((t) => view.x(t.at) > 12 && view.x(t.at) < width - 12 && Math.abs(view.x(t.at) - x0) > 10 && (
            <text key={"x" + t.at} className="dg-tick" x={view.x(t.at)} y={y0 + 16} textAnchor="middle">{t.label}</text>
          ))}
          {ys.map((t) => view.y(t.at) > 10 && view.y(t.at) < height - 8 && Math.abs(view.y(t.at) - y0) > 10 && (
            <text key={"y" + t.at} className="dg-tick" x={x0 - 7} y={view.y(t.at) + 4} textAnchor="end">{t.label}</text>
          ))}
        </>
      )}
    </g>
  );
}
