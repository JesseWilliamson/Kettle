// A diagram in pixels: the paths to draw, and where its labels can go. The
// browser draws from this, and the server uses it to see whether the labels fit
// on a phone.
import { frameOf, isEqual, fit, trace, type Bounds, type Fit, type Pad } from "./frame";
import type { Spot } from "./drag";
import { crowdedLabels, type Line } from "./labels";
import type { Drawn, Model, State, XY } from "./model";
import type { Filled } from "./text";

const HEAD = 9;
const MARK = 22;
const HANDLE = 8;
const xy = ([x, y]: XY) => x.toFixed(1) + " " + y.toFixed(1);
const path = (points: XY[], closed = false) => "M" + points.map(xy).join("L") + (closed ? "Z" : "");
export const unit = (a: XY, b: XY): XY => {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
};
/** Centres for a label of this size, the best first. */
export type Spots = (w: number, h: number) => { x: number; y: number; cost?: number }[];
/** Beside a place, on the side given by a direction. */
export const beside = ([x, y]: XY, [dx, dy]: XY, w: number, h: number, gap: number, cost = 0) => ({ x: x + dx * gap + dx * (w / 2), y: y + dy * gap + dy * (h / 2), cost });
/** Beside a line, first on the side away from the middle of the drawing. */
export function alongLine(a: XY, b: XY, middle: Spot, room = 5): Spots {
  const [ux, uy] = unit(a, b);
  const outward = uy * (a[0] + b[0] - 2 * middle.x) - ux * (a[1] + b[1] - 2 * middle.y) >= 0 ? 1 : -1;
  return (w, h) =>
    [0.5, 0.38, 0.62, 0.25, 0.75].flatMap((k, i) => {
      const p: XY = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
      // Beyond the box's own reach towards the line.
      const gap = (Math.abs(uy) * w + Math.abs(ux) * h) / 2 + room;
      return [1, -1].map((side) => ({ x: p[0] + uy * outward * side * gap, y: p[1] - ux * outward * side * gap, cost: i * 3 + (side < 0 ? 5 : 0) }));
    });
}

/** A shape in pixels: paths to draw, lines to keep labels off, and where its label can go. */
type Laid = { shape: Drawn; stroke?: string; area?: string; head?: string; lines: Line[]; spots: Spots };
const joined = (points: XY[], closed = false): Line[] => points.flatMap((p, i) => (i ? [[...points[i - 1], ...p] as Line] : closed ? [[...points.at(-1)!, ...p] as Line] : []));

function lay(shape: Drawn, view: Fit, middle: Spot): Laid | undefined {
  const at = ([x, y]: XY): XY => [view.x(x), view.y(y)];
  const far = 4 * (view.width + view.height);
  const sane = (points: XY[]) => points.every((p) => Math.abs(p[0]) < far && Math.abs(p[1]) < far);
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
  return { shape, stroke: path(points), head, lines: joined(points), spots: alongLine(a, b, middle) };
}

export type Label = { key: string; text: Filled; color: string; order: number; spots: Laid["spots"] };
const ORDER = { text: 0, angle: 2, arc: 3, line: 4, curve: 5, polygon: 6, circle: 7 };

/** Room around the drawing for labels. The same whatever the controls say, so that the view stays still. */
export function paddingOf(model: Model, bounds: Bounds, width: number): Pad {
  const { diagram } = model;
  const { axes } = diagram.view;
  const { xlabel, ylabel } = diagram.view;
  // The names of the axes have strips of their own, clear of the curves.
  if (axes) return { left: bounds.x[0] >= 0 ? 38 : 16, right: 16, top: ylabel ? 30 : 16, bottom: (bounds.y[0] >= 0 ? 28 : 16) + (xlabel ? 18 : 0) };
  // Room beside the drawing for labels that can be at its edge.
  const sides = { left: 22, right: 22 };
  const [from, to] = bounds.x;
  for (const at of [model.start, ...diagram.controls.flatMap((c) => [c.min, c.max].map((v) => ({ ...model.start, [c.name]: v })))]) {
    const { dots, shapes } = model.evaluate(at);
    const labelled: [number, string][] = [
      ...dots.flatMap((d): [number, string][] => (d.label ? [[d.at[0], d.label.plain]] : [])),
      ...shapes.flatMap((s): [number, string][] => (s.type === "line" && s.label ? [[(s.points[0][0] + s.points.at(-1)![0]) / 2, s.label.plain]] : [])),
    ];
    for (const [x, words] of labelled) {
      const room = Math.min(width * 0.18, words.length * 7 + 14);
      if (x < from + (to - from) * 0.12) sides.left = Math.max(sides.left, room);
      if (x > to - (to - from) * 0.12) sides.right = Math.max(sides.right, room);
    }
  }
  return { ...sides, top: 28, bottom: 28 };
}

/** Everything about one state of a diagram. Curves are traced here, as they read the model as it was last evaluated. */
export function layOut(model: Model, state: State, view: Fit) {
  const { axes } = model.diagram.view;
  const scene = model.evaluate(state);
  const spot = (p: XY): Spot => ({ x: view.x(p[0]), y: view.y(p[1]) });
  const dots = scene.dots.map((d) => ({ ...d, spot: spot(d.at) })).filter((d) => Number.isFinite(d.spot.x) && Number.isFinite(d.spot.y));
  // Curves read the model as it was just evaluated, so they are laid out now.
  const corners = scene.shapes.flatMap((s) => (s.type === "line" || s.type === "polygon" ? s.points : [])).map(spot).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const middle = corners.length ? { x: corners.reduce((t, p) => t + p.x, 0) / corners.length, y: corners.reduce((t, p) => t + p.y, 0) / corners.length } : { x: view.width / 2, y: view.height / 2 };
  const laid = scene.shapes.map((s) => lay(s, view, middle)).filter((l): l is Laid => !!l);

  const labels: Label[] = [
    ...laid.flatMap((l) => (l.shape.label ? [{ key: l.shape.key, text: l.shape.label, color: l.shape.style.color, order: ORDER[l.shape.type], spots: l.spots }] : [])),
    ...dots.flatMap((d) => (d.label ? [{ key: "." + d.name, text: d.label, color: "ink", order: 1, spots: dotSpots(d, middle) }] : [])),
  ];
  labels.sort((a, b) => a.order - b.order);
  const lines = laid.flatMap((l) => l.lines);
  if (axes) lines.push([0, view.y(0), view.width, view.y(0)], [view.x(0), 0, view.x(0), view.height]);
  const blocks = dots.filter((d) => d.dot).map((d) => ({ ...d.spot, r: d.drag ? HANDLE + 3 : 5 }));
  return { view, laid, dots, labels, lines, blocks };
}

/** Labels without room on a narrow phone, in any of these states, by their text. */
export function crowded(model: Model, states: State[]): string[] {
  const bounds = frameOf(model);
  const width = 308;
  const view = fit(bounds, width, 293, isEqual(model), paddingOf(model, bounds, width));
  let worst: string[] = [];
  for (const state of states) {
    const { labels, lines, blocks } = layOut(model, state, view);
    const wanted = labels.map((l) => {
      const [w, h] = [l.text.plain.length * 7.2 + 6, 19];
      return { key: l.key, w, h, spots: l.spots(w, h) };
    });
    const keys = crowdedLabels(wanted, lines, blocks, view);
    if (keys.length > worst.length) worst = labels.filter((l) => keys.includes(l.key)).map((l) => l.text.plain);
  }
  return worst;
}

export function dotSpots({ spot, drag, dot }: { spot: Spot; drag?: string[]; dot: boolean }, middle: Spot): Spots {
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

