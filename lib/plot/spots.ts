// The points of a curve worth knowing: where it meets the axes and the other
// curves, and where it turns. They are found on the lines that are drawn, and
// then moved to where they really are.
import { spend, within, type Run, type Scope } from "./compile";
import { end, start, type Path, type View } from "./curves";
import { Mistake } from "./read";
import { PLACE } from "./sheet";
import type { Logs } from "./view";

export type Spot = { x: number; y: number; kind: "axis" | "turn" | "meet" };
/** A curve as it is drawn, and a function that is 0 on it, if there is one. */
export type Curve = { path: Path; f?: Run; /** y = f(x) or x = f(y), whose turns can be told. */ graph?: { f: Run; across: "x" | "y" } };

const MOST = 400;
const BUDGET = 6e6;
const BINS = 96;
/** Halves, thirds, quarters, sixths, eighths and twelfths of π are whole numbers of these. */
const PART = Math.PI / 24;

/** Of the curves of one row, among themselves and with `others`. */
export function spots(own: readonly Curve[], others: readonly Curve[], view: View, scope: Scope, logs: Logs = { x: false, y: false }): Spot[] {
  const found: Spot[] = [];
  const add = (x: number, y: number, kind: Spot["kind"]) => {
    if (!(x >= view.x[0] && x <= view.x[1] && y >= view.y[0] && y <= view.y[1]) || found.length >= MOST) return;
    // Nothing is a billionth of a pixel off by intent.
    if (Math.abs(x) < view.px * 1e-6) x = 0;
    if (Math.abs(y) < view.py * 1e-6) y = 0;
    if (!found.some((s) => Math.abs(s.x - x) < 3 * view.px && Math.abs(s.y - y) < 3 * view.py)) found.push({ x, y, kind });
  };
  const at = (f: Run, x: number, y: number) => {
    spend(1);
    scope[PLACE.x] = x;
    scope[PLACE.y] = y;
    return f(scope);
  };
  /** Newton's way to where both are 0, from close by. */
  const polished = (f: Run, g: Run, x: number, y: number): [number, number] => {
    const [x0, y0] = [x, y];
    const [hx, hy] = [view.px * 0.01, view.py * 0.01];
    for (let turn = 0; turn < 12; turn++) {
      const [a, b] = [at(f, x, y), at(g, x, y)];
      const [ax, ay] = [(at(f, x + hx, y) - at(f, x - hx, y)) / (2 * hx), (at(f, x, y + hy) - at(f, x, y - hy)) / (2 * hy)];
      const [bx, by] = [(at(g, x + hx, y) - at(g, x - hx, y)) / (2 * hx), (at(g, x, y + hy) - at(g, x, y - hy)) / (2 * hy)];
      const under = ax * by - ay * bx;
      const [dx, dy] = [(ay * b - by * a) / under, (bx * a - ax * b) / under];
      if (!Number.isFinite(dx + dy)) break;
      [x, y] = [x + dx, y + dy];
      if (Math.abs(x - x0) > 4 * view.px || Math.abs(y - y0) > 4 * view.py) return [x0, y0];
      if (Math.abs(dx) < view.px * 1e-9 && Math.abs(dy) < view.py * 1e-9) break;
    }
    return [x, y];
  };

  /** Every place where two of the lines drawn cross. */
  function cross(a: Curve, b: Curve, kind: Spot["kind"]) {
    const [from, to] = view.x;
    const bin = (x: number) => Math.min(BINS - 1, Math.max(0, Math.floor(((x - from) / (to - from)) * BINS)));
    const bins: number[][] = Array.from({ length: BINS }, () => []);
    const each = (path: Path, run: (i: number) => void) => {
      for (let k = 0; k < path.starts.length; k++) for (let i = start(path, k); i < end(path, k) - 1; i++) run(i);
    };
    spend(a.path.at.length + b.path.at.length);
    each(b.path, (i) => {
      const [p, q] = [bin(b.path.at[2 * i]), bin(b.path.at[2 * i + 2])];
      for (let k = Math.min(p, q); k <= Math.max(p, q); k++) bins[k].push(i);
    });
    each(a.path, (i) => {
      const [x0, y0, x1, y1] = a.path.at.subarray(2 * i, 2 * i + 4);
      const [p, q] = [bin(x0), bin(x1)];
      for (let k = Math.min(p, q); k <= Math.max(p, q); k++) {
        spend(bins[k].length / 8);
        for (const j of bins[k]) {
          const [u0, v0, u1, v1] = b.path.at.subarray(2 * j, 2 * j + 4);
          if (Math.max(v0, v1) < Math.min(y0, y1) || Math.min(v0, v1) > Math.max(y0, y1)) continue;
          const [dx, dy, du, dv] = [x1 - x0, y1 - y0, u1 - u0, v1 - v0];
          const under = dx * dv - dy * du;
          if (!under) continue;
          const s = ((u0 - x0) * dv - (v0 - y0) * du) / under;
          const t = ((u0 - x0) * dy - (v0 - y0) * dx) / under;
          if (s < -1e-9 || s > 1 + 1e-9 || t < -1e-9 || t > 1 + 1e-9) continue;
          const [x, y] = [x0 + s * dx, y0 + s * dy];
          add(...(a.f && b.f ? polished(a.f, b.f, x, y) : ([x, y] as const)), kind);
        }
      }
    });
  }

  /** Where a graph goes from rising to falling, or back. */
  function turns({ f, across }: NonNullable<Curve["graph"]>, path: Path) {
    const k = across === "x" ? 0 : 1;
    const value = (u: number) => {
      spend(1);
      scope[PLACE[across]] = u;
      return f(scope);
    };
    for (let line = 0; line < path.starts.length; line++)
      for (let i = start(path, line) + 1; i < end(path, line) - 1; i++) {
        const [a, b, c] = [i - 1, i, i + 1].map((p) => ({ u: path.at[2 * p + k], w: path.at[2 * p + 1 - k] }));
        const up = b.w > a.w && b.w >= c.w ? 1 : b.w < a.w && b.w <= c.w ? -1 : 0;
        if (!up) continue;
        // Golden cuts towards the top.
        let [low, high] = [a.u, c.u];
        const share = (Math.sqrt(5) - 1) / 2;
        for (let turn = 0; turn < 60 && high - low > 1e-9 * Math.max(1e-3 * (view[across][1] - view[across][0]), Math.abs(low)); turn++) {
          const [p, q] = [high - share * (high - low), low + share * (high - low)];
          if (value(p) * up >= value(q) * up) high = q;
          else low = p;
        }
        const found = (low + high) / 2;
        // As exact as a turn can be found: a rounder number close by that is as high is the one meant, or a part of π. Of two the higher one.
        const least = value(found) * up - Math.abs(value(found)) * 1e-12 - 1e-15;
        const [u = found] = [Math.round(found / PART) * PART, Number(found.toPrecision(6))]
          .filter((v) => Math.abs(v - found) < 1e-5 * (view[across][1] - view[across][0]) && value(v) * up >= least)
          .sort((p, q) => (value(q) - value(p)) * up);
        const w = value(u);
        if (Number.isFinite(w)) k ? add(w, u, "turn") : add(u, w, "turn");
      }
  }

  try {
    within(BUDGET, () => {
      const straight = (x0: number, y0: number, x1: number, y1: number): Path => ({ at: Float64Array.of(x0, y0, x1, y1), starts: Uint32Array.of(0) });
      const across: Curve = { path: straight(view.x[0], 0, view.x[1], 0), f: (s) => s[PLACE.y] };
      const up: Curve = { path: straight(0, view.y[0], 0, view.y[1]), f: (s) => s[PLACE.x] };
      own.forEach((curve, i) => {
        if (curve.graph) turns(curve.graph, curve.path);
        // There is no 0 on an axis of powers.
        if (!logs.y) cross(curve, across, "axis");
        if (!logs.x) cross(curve, up, "axis");
        for (const other of [...own.slice(i + 1), ...others]) cross(curve, other, "meet");
      });
    });
  } catch (e) {
    // What was found before it took too long is still right.
    if (!(e instanceof Mistake)) throw e;
  }
  return found;
}
