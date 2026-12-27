// Where things are in the view in 3D: how the box is fitted and turned, what a
// drag or a zoom makes of it, and where its numbers go. Nothing here draws.
//
// The box goes from −1 to 1 along each side, whatever it holds. Seen from the
// front, x goes to the right, y away and z up.
import { axisStep, told } from "./numbers";
import type { Box } from "./solids";
import type { Plot, Settings, Span } from "./state";

export type V3 = [number, number, number];
export type Turned = Plot["box"];
export type Edges = { top: number; right: number; bottom: number; left: number };
/**
 * It is turned about `pivot`, a place in the box, which is at `x` and `y` on the screen from every
 * side. `unit` is how many pixels 1 is there, and `away` how far from there the eye is.
 */
export type Eye = { w: number; h: number; pivot: V3; away: number; unit: number; x: number; y: number; right: V3; up: V3; towards: V3 };

/** How far away the eye is from a box turned about its middle. Near enough to see what is in front, far enough to keep lines nearly parallel. */
const AWAY = 9;
/** How deep all of the box is at most, before and behind what it is turned about, as a share of how far away the eye is. */
export const DEEP = 2.6 / AWAY;
/** Kept free around it for the numbers and names, in pixels. */
const ROOM = { across: 44, up: 38 };
const BARE = 14;

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** What the box is turned about: 0 of all three axes, or the place in the box that is nearest to it. */
export const pivotOf = (box: Box): V3 => SIDES.map((k) => Math.min(1, Math.max(-1, -middle(box[k]) / half(box[k]))) || 0) as V3;
/** How far the box gets from its pivot to the side, up and down, whichever way it is turned, in its own units. */
function reachOf(pivot: V3, away: number) {
  const wide = Math.hypot(1 + Math.abs(pivot[0]), 1 + Math.abs(pivot[1]));
  let [across, up, down] = [0, 0, 0];
  for (let i = -24; i <= 24; i++) {
    const [su, cu] = [Math.sin((i * STEEPEST) / 24), Math.cos((i * STEEPEST) / 24)];
    for (const z of [-1 - pivot[2], 1 - pivot[2]]) {
      across = Math.max(across, (wide * away) / Math.sqrt((away - z * su) ** 2 - (wide * cu) ** 2));
      for (const near of [-wide, wide]) {
        const high = ((z * cu - near * su) * away) / (away - z * su - near * cu);
        [up, down] = [Math.max(up, high), Math.max(down, -high)];
      }
    }
  }
  return { across, up, down };
}

/**
 * The box as large as it can be without leaving what isn't covered, however it is turned. So its
 * size and the place of its pivot depend on what it holds, but not on the turn.
 */
export function eyeOf({ turn, tilt, ...box }: Turned, size: { w: number; h: number }, covered: Edges, numbers: boolean): Eye {
  const [w, h] = [size.w - covered.left - covered.right, size.h - covered.top - covered.bottom];
  // On a small canvas the numbers take a smaller part of it than on a large one.
  const room = (side: number, most: number) => 2 * Math.min(numbers ? most : BARE, side * 0.13);
  const pivot = pivotOf(box);
  // Seen from further away when it is turned about a corner, or what comes near would be huge.
  const away = (AWAY * Math.hypot(...pivot.map((v) => 1 + Math.abs(v)))) / Math.sqrt(3);
  const reach = reachOf(pivot, away);
  const unit = Math.max(1, Math.min((w - room(w, ROOM.across)) / (2 * reach.across), (h - room(h, ROOM.up)) / (reach.up + reach.down)));
  const [st, ct, su, cu] = [Math.sin(turn), Math.cos(turn), Math.sin(tilt), Math.cos(tilt)];
  const y = covered.top + h / 2 + ((reach.up - reach.down) / 2) * unit;
  return { ...size, pivot, away, unit, x: covered.left + w / 2, y, right: [ct, -st, 0], up: [st * su, ct * su, cu], towards: [-st * cu, -ct * cu, su] };
}
/** Where a place in the box is on the screen, and how far towards the eye. */
export function seen(eye: Eye, p: V3) {
  const from = p.map((v, k) => v - eye.pivot[k]) as V3;
  const near = dot(from, eye.towards);
  const by = (eye.unit * eye.away) / (eye.away - near);
  return { x: eye.x + dot(from, eye.right) * by, y: eye.y - dot(from, eye.up) * by, near };
}
/** The line of sight through a place on the screen: `from` is the eye. */
export function sight(eye: Eye, x: number, y: number): { from: V3; to: V3 } {
  const [across, up] = [(x - eye.x) / eye.unit, (eye.y - y) / eye.unit];
  const back = eye.towards.map((v) => v * eye.away) as V3;
  return { from: back.map((v, k) => eye.pivot[k] + v) as V3, to: back.map((v, k) => eye.right[k] * across + eye.up[k] * up - v) as V3 };
}

const middle = ([a, b]: Span) => (a + b) / 2;
const half = ([a, b]: Span) => (b - a) / 2;
const SIDES = ["x", "y", "z"] as const;
/** What was made for one box, put into another: times `scale` and then plus `shift`. */
export function moved(from: Box, to: Box): { scale: V3; shift: V3 } {
  return {
    scale: SIDES.map((k) => half(from[k]) / half(to[k])) as V3,
    shift: SIDES.map((k) => (middle(from[k]) - middle(to[k])) / half(to[k])) as V3,
  };
}
/** A place in the box as what it is in the plot. */
export const placeIn = (box: Box, p: V3): V3 => SIDES.map((k, i) => middle(box[k]) + p[i] * half(box[k])) as V3;

// Turning and zooming --------------------------------------------------------------

/** Straight from above and from below: further, and the box would tip over. */
export const STEEPEST = Math.PI / 2;
const ROUND = 2 * Math.PI;
export function turnedBy(box: Turned, round: number, up: number): Turned {
  // Kept within half a turn, so that it doesn't grow for ever.
  const turn = box.turn + round;
  return { ...box, turn: turn - ROUND * Math.round(turn / ROUND), tilt: Math.min(STEEPEST, Math.max(-STEEPEST, box.tilt + up)) };
}

const LEAST = 1e-6;
const MOST = 1e9;
/**
 * Holds `factor` times as much on every side. What it is turned about stays where it is: 0, or the
 * place in the box that is nearest to it. So does the share of each side that is on either side of 0.
 */
export function zoomedBy(box: Turned, factor: number): Turned {
  const sizes = SIDES.map((k) => half(box[k]));
  // Far from 0 there are no numbers left between two that are very close.
  const least = SIDES.map((k, i) => Math.max(LEAST, Math.abs(middle(box[k])) * 1e-7) / sizes[i]);
  const by = Math.min(Math.max(factor, ...least), ...sizes.map((s) => MOST / s));
  // It can't get any nearer, but is always let out again.
  if (!(by > 0) || !Number.isFinite(by) || (factor > 1 && by <= 1) || (factor < 1 && by >= 1)) return box;
  const side = (k: (typeof SIDES)[number], i: number): Span => {
    // What it holds is stored and told to the teacher: 3.8462, not 3.846153846153.
    const grain = 10 ** (Math.floor(Math.log10(sizes[i] * by)) - 5);
    // Below 0 as above it: rounded always upwards, a box around 0 would leave it, and what is little far out is a lot near by.
    const round = (v: number) => Math.sign(v) * Number((Math.round(Math.abs(v) / grain) * grain).toPrecision(15)) || 0;
    const [a, b] = box[k];
    const stays = Math.min(b, Math.max(a, 0));
    return [a === stays ? a : round(stays + (a - stays) * by), b === stays ? b : round(stays + (b - stays) * by)];
  };
  return { ...box, x: side("x", 0), y: side("y", 1), z: side("z", 2) };
}
export const sameBox = (a: Turned, b: Turned) => a === b || (a.turn === b.turn && a.tilt === b.tilt && SIDES.every((k) => a[k][0] === b[k][0] && a[k][1] === b[k][1]));

// The sides of the box ------------------------------------------------------------

/** How much a face is turned away from the eye: above 0 its inside is seen, as the back wall of a room is. */
export const away = (eye: Eye, axis: number, end: number) => 1 - (eye.pivot[axis] + eye.towards[axis] * eye.away) * end;
export type Edge = { axis: number; from: V3; to: V3; /** The faces that meet at it, as axis and end. */ faces: [axis: number, end: number][] };
export const EDGES: Edge[] = [0, 1, 2].flatMap((axis) => {
  const [b, c] = [0, 1, 2].filter((k) => k !== axis);
  return [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([p, q]): Edge => {
    const at = (end: number) => {
      const v: V3 = [0, 0, 0];
      return (v[axis] = end), (v[b] = p), (v[c] = q), v;
    };
    return { axis, from: at(-1), to: at(1), faces: [[b, p], [c, q]] };
  });
});
/** As in solids.ts, which would bring all of the maths along; space.test.ts keeps the two the same. */
export const steps = (box: Box, axis?: Settings["axis"]) => SIDES.map((k) => axisStep((box[k][1] - box[k][0]) / 7, axis?.[k]).step);
/** The round numbers along each side. */
export function stops(box: Box, axis?: Settings["axis"]): { value: number; at: number; index: number }[][] {
  const by = steps(box, axis);
  return SIDES.map((k, i) => {
    const [step, to, size] = [by[i], middle(box[k]), half(box[k])];
    const [first, last] = [Math.ceil(box[k][0] / step - 1e-9), Math.floor(box[k][1] / step + 1e-9)];
    return Array.from({ length: Math.min(60, Math.max(0, last - first + 1)) }, (_, n) => ({ value: (first + n) * step, at: ((first + n) * step - to) / size, index: first + n }));
  });
}

// Numbers and names ------------------------------------------------------------------

export type Written = { text: string; /** Its middle. */ x: number; y: number; w: number; h: number; name: boolean; /** Written upwards, along the side. */ upwards?: boolean };
export type Tick = { x: number; y: number; toX: number; toY: number };
export type Around = { texts: Written[]; ticks: Tick[] };

const TICK = 4;
/** From the box to a number, and from there to the name. */
const GAP = 7;
const NAME_GAP = 3;
/** Texts are at least this far apart, side by side and one above the other. */
const APART = [7, 1] as const;
const HEIGHT = { number: 13, name: 16 };
/** Moved onto the canvas, if it would leave it. */
const kept = (at: number, long: number, side: number) => Math.min(Math.max(at, long / 2 + 2), Math.max(side - long / 2 - 2, long / 2 + 2));
const overlap = (a: Written, b: Written) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + APART[0] && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + APART[1];

/**
 * The numbers and names around the box. They go along its outline, where
 * nothing in the box can be behind them: x and y along the lowest edges and z
 * up the left. As many numbers as fit; a side that is seen from its end has none.
 */
export function around(eye: Eye, box: Box, settings: Pick<Settings, "names" | "numbers" | "axis">, width: (text: string, name: boolean) => number): Around {
  const all = stops(box, settings.axis);
  const by = steps(box, settings.axis);
  const heart = seen(eye, [0, 0, 0]);
  const names: Written[] = [];
  const numbers: Written[] = [];
  const ticks: (Tick & { of: Written })[] = [];
  const outline = EDGES.filter(({ faces: [[a, p], [b, q]] }) => away(eye, a, p) > 0 !== away(eye, b, q) > 0);
  for (const axis of [2, 0, 1]) {
    const edges = outline
      .filter((e) => e.axis === axis)
      .map((e) => ({ from: seen(eye, e.from), to: seen(eye, e.to), e }))
      .map((e) => ({ ...e, x: (e.from.x + e.to.x) / 2, y: (e.from.y + e.to.y) / 2 }));
    // Two that are as low as each other: the left one, always.
    const edge = edges.sort((a, b) => (axis === 2 ? a.x - b.x : b.y - a.y + (a.x - b.x) * 1e-3))[0];
    if (!edge) continue;
    const [dx, dy] = [edge.to.x - edge.from.x, edge.to.y - edge.from.y];
    const size = Math.hypot(dx, dy);
    if (size < 18) continue;
    // Away from the box.
    let [nx, ny] = [dy / size, -dx / size];
    if (nx * (edge.x - heart.x) + ny * (edge.y - heart.y) < 0) [nx, ny] = [-nx, -ny];
    const beside = (x: number, y: number, text: string, name: boolean, gap: number): Written => {
      const long = width(text, name);
      const upwards = name && Math.abs(nx) > 0.8 && long > 34;
      const [w, h] = upwards ? [HEIGHT.name, long] : [long, name ? HEIGHT.name : HEIGHT.number];
      const out = gap + (Math.abs(nx) * w + Math.abs(ny) * h) / 2;
      // A very long one stays on the canvas, whatever that costs.
      return { text, w, h, name, ...(upwards ? { upwards } : {}), x: kept(x + nx * out, w, eye.w), y: kept(y + ny * out, h, eye.h) };
    };
    const own: (Written & { index: number; tick: Tick })[] = [];
    if (settings.numbers) {
      const made = all[axis].map((s) => {
        const p: V3 = [...edge.e.from];
        p[axis] = s.at;
        const { x, y } = seen(eye, p);
        return { ...beside(x, y, told(s.value, by[axis], settings.axis?.[SIDES[axis]]), false, GAP), index: s.index, tick: { x, y, toX: x + nx * TICK, toY: y + ny * TICK } };
      });
      // Every one, or every second, fifth or tenth, so that they stay evenly spaced.
      const every = [1, 2, 5, 10, 20].find((n) => made.filter((s) => !(s.index % n)).every((s, i, kept) => !i || !overlap(kept[i - 1], s)));
      if (every) own.push(...made.filter((s) => !(s.index % every)));
    }
    const wide = own.length ? Math.max(...own.map((n) => Math.abs(nx) * n.w + Math.abs(ny) * n.h)) + GAP + NAME_GAP : GAP;
    names.push(beside(edge.x, edge.y, settings.names[axis].trim() || SIDES[axis], true, wide));
    for (const { index: _, tick, ...n } of own) {
      numbers.push(n);
      ticks.push({ ...tick, of: n });
    }
  }
  // Where two sides meet, the first keeps its number.
  const texts: Written[] = [];
  for (const t of [...names, ...numbers]) if (texts.every((other) => !overlap(other, t))) texts.push(t);
  return { texts, ticks: ticks.filter((t) => texts.includes(t.of)).map(({ of: _, ...t }) => t) };
}
