// Moving a point: the controls it is tied to are given the values that bring it
// nearest to where the pointer is. That one rule covers a free point, one on an
// axis or a line, and one on any curve.
import type { Control } from "@/lib/schema/diagram";
import type { Fit } from "./frame";
import { settle, type Model, type State } from "./model";

export type Spot = { x: number; y: number };
export const spotOf = (model: Model, name: string, state: State, view: Fit): Spot => {
  const [x, y] = model.where(name, state);
  return { x: view.x(x), y: view.y(y) };
};
const TRIES = 48;

export function dragTo(model: Model, name: string, drag: string[], state: State, view: Fit, target: Spot): State {
  const controls = drag.map((n) => model.diagram.controls.find((c) => c.name === n)!).filter(Boolean);
  const off = (s: State) => {
    const at = spotOf(model, name, s, view);
    const d = (at.x - target.x) ** 2 + (at.y - target.y) ** 2;
    return Number.isFinite(d) ? d : Infinity;
  };
  /** The best value of one control, with the others as they are. */
  const along = (s: State, c: Control): State => {
    const span = c.max - c.min;
    // Among equally near values, as where a circle closes, the nearest to now.
    const score = (v: number) => off({ ...s, [c.name]: v }) + (1e-3 * Math.abs(v - state[c.name])) / span;
    let best = s[c.name];
    let least = score(best);
    const consider = (v: number) => {
      const d = score(v);
      if (d < least) [best, least] = [v, d];
    };
    for (let i = 0; i <= TRIES; i++) consider(c.min + (span * i) / TRIES);
    for (let reach = span / TRIES; reach > c.step / 4 && reach > span / 1e6; reach /= 2) {
      consider(Math.max(c.min, best - reach));
      consider(Math.min(c.max, best + reach));
    }
    return { ...s, [c.name]: best };
  };
  let next = state;
  // Two controls that each move the point their own way settle in one round.
  for (let round = 0; round < (controls.length > 1 ? 4 : 1); round++) for (const c of controls) next = along(next, c);
  return { ...next, ...Object.fromEntries(controls.map((c) => [c.name, settle(c, next[c.name])])) };
}

/** One press of an arrow key: the step that moves the point most nearly that way. */
export function nudge(model: Model, name: string, drag: string[], state: State, view: Fit, way: Spot, steps = 1): State {
  const from = spotOf(model, name, state, view);
  let best: { state: State; toward: number } | undefined;
  for (const n of drag) {
    const c = model.diagram.controls.find((c) => c.name === n)!;
    for (const by of [1, -1]) {
      const next = { ...state, [n]: settle(c, state[n] + by * c.step * steps) };
      if (next[n] === state[n]) continue;
      const to = spotOf(model, name, next, view);
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      const toward = length ? ((to.x - from.x) * way.x + (to.y - from.y) * way.y) / length : 0;
      if (toward > (best?.toward ?? 0.05)) best = { state: next, toward };
    }
  }
  return best?.state ?? state;
}
