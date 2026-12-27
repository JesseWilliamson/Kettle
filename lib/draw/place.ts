// Room on the whiteboard: where something of a size fits beside, under or in
// something else without covering what is there.
export type Box = { x: number; y: number; w: number; h: number };

export function around(boxes: readonly Box[]): Box | undefined {
  if (!boxes.length) return;
  const [x, y] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))];
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}
export const grown = ({ x, y, w, h }: Box, by: number): Box => ({ x: x - by, y: y - by, w: w + 2 * by, h: h + 2 * by });
export const holds = (out: Box, box: Box, slack = 0) => box.x >= out.x - slack && box.y >= out.y - slack && box.x + box.w <= out.x + out.w + slack && box.y + box.h <= out.y + out.h + slack;
export const meets = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const centre = ({ x, y, w, h }: Box): [number, number] => [x + w / 2, y + h / 2];
type Point = readonly [number, number];
/** Whether a stretch between two points goes through a box. */
export function crosses([ax, ay]: Point, [bx, by]: Point, { x, y, w, h }: Box) {
  let [from, to] = [0, 1];
  for (const [p, d, low, high] of [[ax, bx - ax, x, x + w], [ay, by - ay, y, y + h]]) {
    if (Math.abs(d) < 1e-9) {
      if (p < low || p > high) return false;
      continue;
    }
    const [a, b] = [(low - p) / d, (high - p) / d].sort((m, n) => m - n);
    [from, to] = [Math.max(from, a), Math.min(to, b)];
  }
  return from <= to;
}
type Way = Box & { t: string; p?: number[]; fill?: string };
/** Whether a line goes through a box. */
export const across = ({ x, y, p = [] }: Way, box: Box) => {
  for (let i = 2; i < p.length; i += 2) if (crosses([x + p[i - 2], y + p[i - 1]], [x + p[i], y + p[i + 1]], box)) return true;
  return false;
};
/** Whether something covers part of a box: a line or an empty shape only where its stroke is. */
export function covers(thing: Way, box: Box) {
  if (!meets(thing, box)) return false;
  if (thing.p) return across(thing, box);
  if (thing.fill || !["rectangle", "ellipse", "diamond"].includes(thing.t)) return true;
  return !holds(grown(thing, thing.t === "rectangle" ? -4 : -0.15 * Math.min(thing.w, thing.h)), box);
}

const GAP = 18;
/** How far something may land from where it was asked for before it goes past everything instead. */
const FAR = 420;
export type Side = "right" | "left" | "above" | "below" | "in" | "free";

/**
 * The nearest free place for something this large on a side of a box. Undefined
 * only when it was to go in the box and there is no room.
 */
export function placeFor({ w, h }: Pick<Box, "w" | "h">, side: Side, of: Box | undefined, things: readonly Way[], seen?: Box): Box | undefined {
  const free = (x: number, y: number) => !things.some((t) => covers(t, grown({ x, y, w, h }, 6)));
  const all = around(things);
  if (side === "in" && of) {
    const room = grown(of, -8);
    if (room.w < w || room.h < h) return;
    const [mx, my] = [of.x + (of.w - w) / 2, of.y + (of.h - h) / 2];
    return best(grid({ ...room, w: room.w - w, h: room.h - h }, 8, [mx, my]), ([x, y]) => (free(x, y) ? Math.hypot(x - mx, y - my) : undefined), { w, h });
  }
  if (side === "free" || !of) {
    if (!all) return { x: seen ? seen.x + Math.min(40, Math.max(0, seen.w - w) / 2) : 0, y: seen ? seen.y + Math.min(60, Math.max(0, seen.h - h) / 2) : 0, w, h };
    // In sight if there is room, near what was done last.
    const from: Point = [all.x, all.y + all.h + GAP];
    const room = seen ?? { x: all.x, y: all.y, w: Math.max(all.w, 700), h: all.h + h + 60 };
    const found = room.w >= w && room.h >= h ? best(grid({ ...room, w: room.w - w, h: room.h - h }, 20, from), ([x, y]) => (free(x, y) ? Math.hypot((x - from[0]) * 0.6, y - from[1]) : undefined), { w, h }) : undefined;
    return found ?? { x: all.x, y: all.y + all.h + 2 * GAP, w, h };
  }
  const flat = side === "right" || side === "left";
  const spots: { at: Point; cost: number }[] = [];
  for (let out = GAP; out <= FAR; out += 14)
    for (let along = 0; along <= FAR / 2; along += 14)
      for (const s of along ? [along, -along] : [0]) {
        const [x, y] = flat ? [side === "right" ? of.x + of.w + out : of.x - w - out, of.y + (of.h - h) / 2 + s] : [of.x + s, side === "below" ? of.y + of.h + out : of.y - h - out];
        spots.push({ at: [x, y], cost: out + 1.3 * along });
      }
  const near = spots.sort((a, b) => a.cost - b.cost).find(({ at: [x, y] }) => free(x, y));
  if (near) return { x: near.at[0], y: near.at[1], w, h };
  const end = all ?? of;
  if (flat) return { x: side === "right" ? end.x + end.w + GAP : end.x - w - GAP, y: of.y + (of.h - h) / 2, w, h };
  return { x: of.x, y: side === "below" ? end.y + end.h + GAP : end.y - h - GAP, w, h };
}
const grid = ({ x, y, w, h }: Box, step: number, first: Point): Point[] => {
  const out: Point[] = first[0] >= x && first[0] <= x + w && first[1] >= y && first[1] <= y + h ? [first] : [];
  for (let a = 0; a <= w; a += step) for (let b = 0; b <= h; b += step) out.push([x + a, y + b]);
  return out;
};
function best(spots: Point[], cost: (at: Point) => number | undefined, size: Pick<Box, "w" | "h">): Box | undefined {
  let found: { at: Point; cost: number } | undefined;
  for (const at of spots) {
    const c = cost(at);
    if (c !== undefined && (!found || c < found.cost)) found = { at, cost: c };
  }
  return found && { x: found.at[0], y: found.at[1], ...size };
}

/** Where a few words go that point at a box, and the arrow from them to it. */
export function pointFrom({ w, h }: Pick<Box, "w" | "h">, to: Box, things: readonly Way[], seen?: Box, from?: Box): { box: Box; arrow: [Point, Point] } {
  const [cx, cy] = centre(to);
  let found: { box: Box; arrow: [Point, Point]; cost: number } | undefined;
  const consider = (box: Box, extra: number) => {
    const arrow = between(box, to);
    const long = Math.hypot(arrow[1][0] - arrow[0][0], arrow[1][1] - arrow[0][1]);
    const under = things.filter((t) => covers(t, grown(box, 6))).length;
    const over = things.filter((t) => !holds(grown(to, 8), t) && !holds(t, to) && (t.p ? false : crosses(arrow[0], arrow[1], t))).length;
    const cost = extra + long + under * 400 + over * 90 + (seen && !holds(seen, box) ? 220 : 0) + (long < 24 ? 200 : 0);
    if (!found || cost < found.cost) found = { box, arrow, cost };
  };
  if (from) consider(from, 0);
  else
    for (const out of [44, 70, 110, 170, 250])
      for (let k = 0; k < 16; k++) {
        const angle = (k * Math.PI) / 8;
        const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
        // The words begin beyond the box, whichever way they lie.
        const [x, y] = [cx + dx * (to.w / 2 + out + w / 2), cy + dy * (to.h / 2 + out + h / 2)];
        consider({ x: x - w / 2, y: y - h / 2, w, h }, k % 2 ? 12 : 0);
      }
  return found!;
}
/** From the edge of one box to just before the edge of another. */
export function between(a: Box, b: Box, gap = 7): [Point, Point] {
  const [from, to] = [centre(a), centre(b)];
  const edge = (box: Box, [cx, cy]: Point, [tx, ty]: Point): Point => {
    const [dx, dy] = [tx - cx, ty - cy];
    const long = Math.hypot(dx, dy) || 1;
    const k = Math.min(dx ? (box.w / 2 + gap) / Math.abs(dx) : Infinity, dy ? (box.h / 2 + gap) / Math.abs(dy) : Infinity, 1);
    return long < 1.01 ? [cx, cy] : [cx + dx * k, cy + dy * k];
  };
  return [edge(a, from, to), edge(b, to, from)];
}
