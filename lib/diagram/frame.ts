// What part of the plane a diagram shows, and how it maps to the screen. The
// frame holds everything the controls can reach, so it stays still while
// something is dragged.
import type { Drawn, Model, Scene, XY } from "./model";
import { samples } from "./model";
import { parse } from "./expression";

export type Range = [number, number];
export type Bounds = { x: Range; y: Range };
type Curve = Extract<Drawn, { type: "curve" }>;

/** A curve as pieces of line, broken where it has no value or jumps. `tall` is
    the height of the frame. */
export function trace(curve: Curve, tall: number, steps = 240, finest = 7): XY[][] {
  const { from, to, at } = curve;
  if (!(Number.isFinite(from) && Number.isFinite(to)) || from === to) return [];
  const out: XY[][] = [];
  let piece: XY[] = [];
  const close = () => {
    if (piece.length > 1) out.push(piece);
    piece = [];
  };
  const ok = (p: XY) => Number.isFinite(p[0]) && Number.isFinite(p[1]);
  const big = (a: XY, b: XY) => Math.abs(a[1] - b[1]) > tall / 12;
  // Goes on halving where the curve is steep; what stays far apart is a jump.
  const walk = (a: number, pa: XY, b: number, pb: XY, left: number) => {
    const missing = !ok(pa) || !ok(pb);
    if (left > 0 && (missing ? ok(pa) !== ok(pb) : big(pa, pb))) {
      const m = (a + b) / 2;
      const pm = at(m);
      walk(a, pa, m, pm, left - 1);
      walk(m, pm, b, pb, left - 1);
      return;
    }
    if (missing || (left === 0 && Math.abs(pa[1] - pb[1]) > tall / 4)) {
      if (ok(pa) && !piece.length) piece.push(pa);
      close();
      if (ok(pb)) piece = [pb];
      return;
    }
    if (!piece.length) piece.push(pa);
    piece.push(pb);
  };
  let v = from;
  let p = at(v);
  if (ok(p)) piece.push(p);
  for (let i = 1; i <= steps; i++) {
    const next = i === steps ? to : from + ((to - from) * i) / steps;
    const q = at(next);
    walk(v, p, next, q, finest);
    [v, p] = [next, q];
  }
  close();
  return out;
}

const join = (a: Range, v: number): Range => (Number.isFinite(v) ? [Math.min(a[0], v), Math.max(a[1], v)] : a);
const NONE: Range = [Infinity, -Infinity];
const isSet = (r: Range) => Number.isFinite(r[0]) && Number.isFinite(r[1]);
const middle = (values: number[], share: number) => values[Math.min(values.length - 1, Math.max(0, Math.round(share * (values.length - 1))))];

/** The places a scene's shapes need, without its curves. */
export function extent(scene: Scene): Bounds {
  let [x, y] = [NONE, NONE];
  const add = ([px, py]: XY) => {
    if (!Number.isFinite(px) || !Number.isFinite(py)) return;
    x = join(x, px);
    y = join(y, py);
  };
  for (const d of scene.dots) add(d.at);
  for (const s of scene.shapes) {
    if (s.type === "line" || s.type === "polygon" || s.type === "angle") s.points.forEach(add);
    else if (s.type === "text") add(s.at);
    else if (s.type === "circle") [-1, 1].forEach((k) => add([s.center[0] + k * s.r, s.center[1] + k * s.r]));
    else if (s.type === "arc") for (let i = 0; i <= 8; i++) add([s.center[0] + s.r * Math.cos(s.from + ((s.to - s.from) * i) / 8), s.center[1] + s.r * Math.sin(s.from + ((s.to - s.from) * i) / 8)]);
  }
  return { x, y };
}
const merge = (a: Bounds, b: Bounds): Bounds => ({ x: join(join(a.x, b.x[0]), b.x[1]), y: join(join(a.y, b.y[0]), b.y[1]) });

/** The frame for a diagram. Shapes are never cut off; curves may be. */
export function frameOf(model: Model): Bounds {
  let shapes: Bounds = { x: NONE, y: NONE };
  let given: Bounds = { x: NONE, y: NONE };
  const ys: number[] = [];
  let across: Range = NONE;
  samples(model.diagram.controls, 90).forEach((state, i) => {
    const scene = model.evaluate(state);
    shapes = merge(shapes, extent(scene));
    const view = model.view();
    given = merge(given, { x: view.x, y: view.y });
    if (i % 6) return;
    for (const s of scene.shapes)
      if (s.type === "curve")
        for (let k = 0; k <= 60; k++) {
          const [px, py] = s.at(s.from + ((s.to - s.from) * k) / 60);
          if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
          across = join(across, px);
          ys.push(py);
        }
  });
  ys.sort((a, b) => a - b);
  const settle = (asked: Range, shape: Range, curve: Range): Range => {
    let r: Range = isSet(asked) ? asked : curve;
    // A shape that would leave the range asked for widens it, within reason.
    const room = isSet(asked) ? asked[1] - asked[0] : Infinity;
    if (isSet(shape)) r = [Math.max(Math.min(r[0], shape[0]), isSet(asked) ? asked[0] - room : -Infinity), Math.min(Math.max(r[1], shape[1]), isSet(asked) ? asked[1] + room : Infinity)];
    if (!isSet(r)) r = [-1, 1];
    return r[1] - r[0] > 1e-9 * Math.max(1, Math.abs(r[0])) ? r : [r[0] - 1, r[1] + 1];
  };
  // The few highest and lowest places of a curve may be an asymptote.
  const usual: Range = ys.length ? [middle(ys, 0.03), middle(ys, 0.97)] : NONE;
  const out = { x: settle(given.x, shapes.x, across), y: settle(given.y, shapes.y, usual) };
  model.evaluate(model.start);
  return out;
}

/** One scale both ways, so that circles are round and right angles right. */
export function isEqual({ diagram }: Model) {
  return diagram.view.equal ?? (!diagram.view.axes || diagram.shapes.some((s) => s.type === "circle" || s.type === "arc" || s.type === "angle"));
}

export type Pad = { left: number; right: number; top: number; bottom: number };
export type Fit = { width: number; height: number; x: (v: number) => number; y: (v: number) => number; back: (px: number, py: number) => XY; bounds: Bounds; unit: XY };
/** Maps the frame to a drawing of this width, no higher than `tallest`. */
export function fit({ x, y }: Bounds, width: number, tallest: number, equal: boolean, pad: Pad): Fit {
  const [w, h] = [x[1] - x[0], y[1] - y[0]];
  const across = Math.max(40, width - pad.left - pad.right);
  const most = Math.max(80, tallest - pad.top - pad.bottom);
  let kx = across / w;
  let ky = Math.min(most, Math.max(130, across * 0.6)) / h;
  if (equal) kx = ky = Math.min(kx, most / h);
  const height = Math.round(Math.max(equal ? 120 : 0, ky * h + pad.top + pad.bottom));
  const left = pad.left + (across - kx * w) / 2;
  const top = pad.top + (height - pad.top - pad.bottom - ky * h) / 2;
  const [fx, fy] = [(v: number) => left + (v - x[0]) * kx, (v: number) => top + (y[1] - v) * ky];
  const back = (px: number, py: number): XY => [x[0] + (px - left) / kx, y[1] - (py - top) / ky];
  return { width, height, x: fx, y: fy, back, unit: [kx, ky], bounds: { x: [back(0, 0)[0], back(width, 0)[0]], y: [back(0, height)[1], back(0, 0)[1]] } };
}

// --- axes ----------------------------------------------------------------
export type Tick = { at: number; label: string };
const written = (v: number, step: number) => (Math.abs(v) < step / 1e6 ? "0" : v.toFixed(Math.max(0, -Math.floor(Math.log10(step) + 1e-9)))).replace("-", "−");
/** Round numbers through a range, at least `gap` apart. */
export function ticks([from, to]: Range, gap: number, inPi = false): Tick[] {
  const unit = inPi ? Math.PI : 1;
  const want = gap / unit;
  const power = 10 ** Math.floor(Math.log10(want));
  const step = inPi && want <= 2 ? [1 / 6, 0.25, 0.5, 1, 2].find((s) => s >= want)! : [1, 2, 5, 10].map((k) => k * power).find((s) => s >= want * 0.999)!;
  const out: Tick[] = [];
  for (let n = Math.ceil(from / unit / step - 1e-9); n * step * unit <= to + 1e-9 * Math.abs(to); n++) {
    out.push({ at: n * step * unit, label: inPi ? piLabel(n * step) : written(n * step, step) });
    if (out.length > 60) break;
  }
  return out;
}
function piLabel(v: number) {
  const under = [1, 2, 3, 4, 6].find((d) => Math.abs(v * d - Math.round(v * d)) < 1e-6) ?? 1;
  const over = Math.round(v * under);
  if (!over) return "0";
  return (over < 0 ? "−" : "") + (Math.abs(over) === 1 ? "" : Math.abs(over)) + "π" + (under > 1 ? "/" + under : "");
}
/** Whether an axis was given in multiples of π. */
export const countsInPi = (range?: [string, string]) => !!range?.some((e) => JSON.stringify(parse(e)).includes('"name":"pi"'));
