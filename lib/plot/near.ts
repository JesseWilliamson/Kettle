// What is under the pointer on the flat plot.
import { end, start } from "./curves";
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
};

/** The point nearest to (X, Y) that is at most `within` pixels away. */
export function nearPoint(layers: readonly Layer[], s: Shown, X: number, Y: number, within: number): Near | undefined {
  let best: Near | undefined;
  for (const layer of layers) {
    const { shape } = layer;
    if (shape.as !== "points") continue;
    shape.at.forEach(([x, y], point) => {
      const away = Math.hypot(across(s, x) - X, down(s, y) - Y);
      if (away <= within && away < (best?.away ?? Infinity)) best = { row: layer.row, layer, x, y, away, point };
    });
  }
  return best;
}
/** The nearest place on a line. With `row`, only on that row's; `any` distance will do. */
export function nearLine(layers: readonly Layer[], s: Shown, X: number, Y: number, within: number, row?: string): Near | undefined {
  let best: Near | undefined;
  let least = within;
  for (const layer of layers) {
    const { shape } = layer;
    if ((shape.as !== "line" && shape.as !== "lines") || (row !== undefined && layer.row !== row)) continue;
    const { at } = shape.path;
    for (let k = 0; k < shape.path.starts.length; k++)
      for (let i = start(shape.path, k); i < end(shape.path, k) - 1; i++) {
        const [x0, y0, x1, y1] = [across(s, at[2 * i]) - X, down(s, at[2 * i + 1]) - Y, across(s, at[2 * i + 2]) - X, down(s, at[2 * i + 3]) - Y];
        if (Math.min(x0, x1) > least || Math.max(x0, x1) < -least || Math.min(y0, y1) > least || Math.max(y0, y1) < -least) continue;
        const [dx, dy] = [x1 - x0, y1 - y0];
        const long = dx * dx + dy * dy;
        const t = long ? Math.min(1, Math.max(0, -(x0 * dx + y0 * dy) / long)) : 0;
        const away = Math.hypot(x0 + t * dx, y0 + t * dy);
        if (away > least) continue;
        least = away;
        const [x, y] = unitsAt(s, X + x0 + t * dx, Y + y0 + t * dy);
        best = { row: layer.row, layer, x, y, away };
      }
  }
  return best;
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
