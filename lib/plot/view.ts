// What the flat plot shows, on a canvas that the list and the buttons cover in
// part. A plot keeps what its free part shows; a canvas of another size keeps
// the width of that and its middle, so that nothing has to be stored for it.
import type { View } from "./curves";
import { START, type Plot, type Settings, type Span } from "./state";

export type Sides = { top: number; right: number; bottom: number; left: number };
export type Size = { w: number; h: number };
/** The whole canvas: the units at its left and top edge, and how many a pixel is. */
export type Shown = Size & { left: number; top: number; px: number; py: number };

const free = ({ w, h }: Size, c: Sides) => ({ w: Math.max(40, w - c.left - c.right), h: Math.max(40, h - c.top - c.bottom) });

export function shown({ x, y, ratio }: Plot["view"], size: Size, covered: Sides): Shown {
  const inside = free(size, covered);
  const px = (x[1] - x[0]) / inside.w;
  const py = px * ratio;
  return { ...size, px, py, left: (x[0] + x[1]) / 2 - px * (covered.left + inside.w / 2), top: (y[0] + y[1]) / 2 + py * (covered.top + inside.h / 2) };
}
/** As it is kept. */
export function kept({ px, py, left, top, w, h }: Shown, covered: Sides): Plot["view"] {
  const inside = free({ w, h }, covered);
  const [x, y] = [left + covered.left * px, top - covered.top * py];
  return { x: [x, x + inside.w * px], y: [y - inside.h * py, y], ratio: py / px };
}
/** For the worker. */
export const viewOf = ({ w, h, px, py, left, top }: Shown): View => ({ x: [left, left + w * px], y: [top - h * py, top], px, py });
export const across = (s: Shown, x: number) => (x - s.left) / s.px;
export const down = (s: Shown, y: number) => (s.top - y) / s.py;
export const unitsAt = (s: Shown, X: number, Y: number): [number, number] => [s.left + X * s.px, s.top - Y * s.py];

/** Numbers this large, or steps this small beside them, can't be told apart any more. */
const possible = (s: Shown) => {
  const far = Math.max(Math.abs(s.left), Math.abs(s.left + s.w * s.px));
  const high = Math.max(Math.abs(s.top), Math.abs(s.top - s.h * s.py));
  return [s.px, s.py].every((p) => p > 1e-15 && p < 1e12) && s.px > far * 1e-12 && s.py > high * 1e-12;
};
/** `by` above 1 shows more. The point under (X, Y) stays there; `only` one axis if asked. */
export function zoomed(s: Shown, X: number, Y: number, by: number, only?: "x" | "y"): Shown {
  const [x, y] = unitsAt(s, X, Y);
  const px = only === "y" ? s.px : s.px * by;
  const py = only === "x" ? s.py : s.py * by;
  const next = { ...s, px, py, left: x - X * px, top: y + Y * py };
  return possible(next) ? next : s;
}
/** What a button or a key zooms by. Less than Desmos' 2 on purpose: presses that follow each other add up. */
export const STEP = 1.3;
/** What stays where it is while an axis is stretched: 0, or the edge nearest to it when that is out of sight. */
export const anchorOf = (s: Shown, c: Sides) => ({ X: Math.min(s.w - c.right, Math.max(c.left, across(s, 0))), Y: Math.min(s.h - c.bottom, Math.max(c.top, down(s, 0))) });
/** Which axis is meant at a place: the one whose numbers are near, or both. Two fingers mean one if both are by it. */
export type Axes = "x" | "y" | "both";
export function axesAt(s: Shown, c: Sides, ...places: { X: number; Y: number }[]): Axes {
  const zero = anchorOf(s, c);
  const by = (k: "X" | "Y") => places.every((p) => Math.abs(p[k] - zero[k]) <= 35);
  return by("X") ? "y" : by("Y") ? "x" : "both";
}
/** Stretched by hand from one place to another: the number that was taken stays under the pointer. */
export function stretched(s: Shown, c: Sides, axes: Axes, [X0, Y0]: readonly [number, number], [X1, Y1]: readonly [number, number]): Shown {
  const { X, Y } = anchorOf(s, c);
  // Not past the place that stays, where it would grow without end and turn over.
  const LEAST = 6;
  const along = (from: number, to: number) => Math.max(LEAST, Math.abs(from) < LEAST ? Math.abs(to) : to * Math.sign(from)) / Math.max(LEAST, Math.abs(from));
  const by = axes === "x" ? along(X0 - X, X1 - X) : axes === "y" ? along(Y0 - Y, Y1 - Y) : along(Math.hypot(X0 - X, Y0 - Y), Math.hypot(X1 - X, Y1 - Y));
  return zoomed(s, X, Y, 1 / by, axes === "both" ? undefined : axes);
}
export const panned = (s: Shown, dx: number, dy: number): Shown => {
  const next = { ...s, left: s.left - dx * s.px, top: s.top + dy * s.py };
  return possible(next) ? next : s;
};

/** Part of the way from one view to another: zooming feels even when each step is the same share. */
export function between(a: Plot["view"], b: Plot["view"], share: number): Plot["view"] {
  const span = ([a0, a1]: Span, [b0, b1]: Span): Span => {
    const [wa, wb] = [a1 - a0, b1 - b0];
    const w = wa * (wb / wa) ** share;
    // The middle goes along with the size, so that the point zoomed at stays put.
    const along = Math.abs(wb / wa - 1) < 1e-6 ? share : (w - wa) / (wb - wa);
    const middle = (a0 + a1) / 2 + ((b0 + b1) / 2 - (a0 + a1) / 2) * along;
    return [middle - w / 2, middle + w / 2];
  };
  return share >= 1 ? b : { x: span(a.x, b.x), y: span(a.y, b.y), ratio: a.ratio * (b.ratio / a.ratio) ** share };
}

// Axes that go up by times ten. All the canvas and the worker know of one are the powers.
export type Logs = { x: boolean; y: boolean };
export const logsOf = ({ axis }: Settings): Logs => ({ x: !!axis?.x?.log, y: !!axis?.y?.log });
/** The number at a place on an axis. */
export const numberAt = (log: boolean, u: number) => (log ? 10 ** u : u);
export const powerOf = (log: boolean, v: number) => (log ? Math.log10(v) : v);

/** The same view, once an axis has become one of powers, or a plain one again. */
export function rescaled(view: Plot["view"], from: Logs, to: Logs): Plot["view"] {
  const span = (k: "x" | "y"): Span => {
    const [a, b] = view[k];
    if (from[k] === to[k]) return view[k];
    if (!to[k]) return [10 ** a, 10 ** b].every(Number.isFinite) && 10 ** b > 10 ** a ? [10 ** a, 10 ** b] : START[k];
    const high = b > 0 ? b : 10;
    return [Math.log10(a > 0 ? a : high / 1000), Math.log10(high)];
  };
  const [x, y] = [span("x"), span("y")];
  const by = (now: Span, was: Span) => (now[1] - now[0]) / (was[1] - was[0]);
  return x === view.x && y === view.y ? view : { x, y, ratio: (view.ratio * by(y, view.y)) / by(x, view.x) };
}
/** What a plot shows at first. */
export function homeOf(settings: Settings): Plot["view"] {
  const { x, y } = logsOf(settings);
  const powers: Span = [-1, 3];
  return x || y ? { x: x ? powers : START.x, y: y ? powers : START.y, ratio: x === y ? 1 : x ? 5 : 0.2 } : START;
}
export function isHome({ x, y, ratio }: Plot["view"], settings: Settings) {
  const home = homeOf(settings);
  return Math.abs(ratio / home.ratio - 1) < 1e-9 && x[0] === home.x[0] && x[1] === home.x[1] && Math.abs(y[0] + y[1] - home.y[0] - home.y[1]) < 1e-9 * (y[1] - y[0]);
}
