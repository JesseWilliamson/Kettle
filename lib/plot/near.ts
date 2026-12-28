// What is under the pointer on the flat plot.
import { end, start, type Path } from "./curves";
import type { Layer } from "./paint";
import { across, down, unitsAt, type Shown } from "./view";

export type Near = {
  row: string;
  layer: Layer;
  /** In the plot's units. */
  x: number;
  y: number;
  /** In pixels. */
  away: number;
  /** Which of the points it is. */
  point?: number;
  /** Which way a line goes there: pixels to the right and down. */
  way?: [number, number];
};

/** The point nearest to (X, Y) that is at most `within` pixels away. Of several at one place it is the last, which is drawn over the others. */
export function nearPoint(layers: readonly Layer[], s: Shown, X: number, Y: number, within: number): Near | undefined {
  let best: Near | undefined;
  for (const layer of layers) {
    const { shape } = layer;
    if (shape.as !== "points") continue;
    shape.at.forEach(([x, y], point) => {
      const away = Math.hypot(across(s, x) - X, down(s, y) - Y);
      if (away <= within && away <= (best?.away ?? Infinity)) best = { row: layer.row, layer, x, y, away, point };
    });
  }
  return best;
}
type Place = { /** The piece from this point to the next. */ piece: number; X: number; Y: number; away: number; way: [number, number] };
/** The place of a line on the canvas that is nearest to (X, Y), at most `within` away. A pixel to the side counts `wide` times and one up or down `high` times; `only` some pieces if asked. */
function closest(path: Path, s: Shown, X: number, Y: number, within: number, [wide, high] = [1, 1], only?: [first: number, last: number]): Place | undefined {
  const { at } = path;
  // All of it by how far from the pointer.
  const [left, right, top, bottom] = [-X * wide, (s.w - X) * wide, -Y * high, (s.h - Y) * high];
  let best: Place | undefined;
  let least = within;
  for (let k = 0; k < path.starts.length; k++)
    for (let i = start(path, k); i < end(path, k) - 1; i++) {
      if (only && (i < only[0] || i > only[1])) continue;
      const [x0, y0, x1, y1] = [(across(s, at[2 * i]) - X) * wide, (down(s, at[2 * i + 1]) - Y) * high, (across(s, at[2 * i + 2]) - X) * wide, (down(s, at[2 * i + 3]) - Y) * high];
      // Nothing is near a place that isn't one, and no comparison would say so.
      if (!Number.isFinite(x0 + y0 + x1 + y1)) continue;
      if (Math.min(x0, x1) > least || Math.max(x0, x1) < -least || Math.min(y0, y1) > least || Math.max(y0, y1) < -least) continue;
      const [dx, dy] = [x1 - x0, y1 - y0];
      // More is drawn than is seen: the part of the piece between the canvas's edges.
      const [from, to] = between(x0, dx, left, right, ...between(y0, dy, top, bottom, 0, 1));
      if (from > to) continue;
      const long = dx * dx + dy * dy;
      const t = long ? Math.min(to, Math.max(from, -(x0 * dx + y0 * dy) / long)) : 0;
      const away = Math.hypot(x0 + t * dx, y0 + t * dy);
      if (away > least) continue;
      least = away;
      best = { piece: i, X: X + (x0 + t * dx) / wide, Y: Y + (y0 + t * dy) / high, away, way: [dx / wide, dy / high] };
    }
  return best;
}
/** Which part of the way from `a` on by `d` lies between two edges. Nothing if the first is more than the last. */
function between(a: number, d: number, low: number, high: number, from: number, to: number): [from: number, to: number] {
  if (!d) return a < low || a > high ? [1, 0] : [from, to];
  const [p, q] = [(low - a) / d, (high - a) / d];
  return [Math.max(from, Math.min(p, q)), Math.min(to, Math.max(p, q))];
}
const near = (layer: Layer, s: Shown, { X, Y, away, way }: Place): Near & { way: [number, number] } => {
  const [x, y] = unitsAt(s, X, Y);
  return { row: layer.row, layer, x, y, away, way };
};
/** The nearest place on a line. With `row`, only on that row's; `any` distance will do. */
export function nearLine(layers: readonly Layer[], s: Shown, X: number, Y: number, within: number, row?: string) {
  let best: ReturnType<typeof near> | undefined;
  for (const layer of layers) {
    const { shape } = layer;
    if ((shape.as !== "line" && shape.as !== "lines") || (row !== undefined && layer.row !== row)) continue;
    const found = closest(shape.path, s, X, Y, best?.away ?? within);
    if (found) best = near(layer, s, found);
  }
  return best;
}

/** On a graph a pixel to the side counts so many times one up or down: then the dot keeps up with a pointer that leaves a steep curve, and stays low in a bend, about as in Desmos. */
const SIDEWAYS = 1.5;
/** Where a line is read off with the pointer at (X, Y): near it, and not straight above or below, or a steep curve would take the dot out of sight. */
export function traced(layer: Layer, s: Shown, X: number, Y: number) {
  const { shape } = layer;
  if (shape.as !== "line" || !shape.graph) return nearLine([layer], s, X, Y, Infinity);
  const found = closest(shape.path, s, X, Y, Infinity, shape.graph.across === "x" ? [SIDEWAYS, 1] : [1, SIDEWAYS]);
  if (!found) return;
  const only = straight(shape.path, found.piece, s);
  return near(layer, s, (only && closest(shape.path, s, X, Y, Infinity, undefined, only)) || found);
}
/** The pieces that go on in the same direction as this one, if that is a long way on the screen. */
function straight(path: Path, piece: number, s: Shown): [first: number, last: number] | undefined {
  const { at } = path;
  const line = path.starts.findLastIndex((first) => first <= piece);
  const way = (i: number) => [(at[2 * i + 2] - at[2 * i]) / s.px, (at[2 * i + 3] - at[2 * i + 1]) / s.py];
  const [dx, dy] = way(piece);
  const same = (i: number) => {
    const [ex, ey] = way(i);
    return Math.abs(dx * ey - dy * ex) <= 1e-3 * Math.hypot(dx, dy) * Math.hypot(ex, ey);
  };
  let [first, last] = [piece, piece];
  while (first > start(path, line) && same(first - 1)) first--;
  while (last < end(path, line) - 2 && same(last + 1)) last++;
  return Math.hypot((at[2 * last + 2] - at[2 * first]) / s.px, (at[2 * last + 3] - at[2 * first + 1]) / s.py) > 40 ? [first, last] : undefined;
}
/** Where a graph is at the pointer's x (or y, for x = f(y)), however far above or below. */
export function onGraph({ shape }: Layer, u: number): { x: number; y: number } | undefined {
  if (shape.as !== "line" || !shape.graph) return;
  const k = shape.graph.across === "x" ? 0 : 1;
  const { path } = shape;
  for (let line = 0; line < path.starts.length; line++) {
    let [low, high] = [start(path, line), end(path, line) - 1];
    if (!(path.at[2 * low + k] <= u && path.at[2 * high + k] >= u)) continue;
    while (high - low > 1) {
      const m = (low + high) >> 1;
      if (path.at[2 * m + k] <= u) low = m;
      else high = m;
    }
    const [u0, w0, u1, w1] = [path.at[2 * low + k], path.at[2 * low + 1 - k], path.at[2 * high + k], path.at[2 * high + 1 - k]];
    const w = u1 > u0 ? w0 + ((w1 - w0) * (u - u0)) / (u1 - u0) : w0;
    return k ? { x: w, y: u } : { x: u, y: w };
  }
}
