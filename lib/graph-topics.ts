// The names of the graph's topics, each among or beside the dots that have its colour.
// graph-engine.ts draws them under the links and dots.
import type { DrawnTopic } from "./graph-data";

type Point = { x: number; y: number };
type Dot = { key: string; x: number; y: number };
/** A place on the canvas, and how much room it takes. */
type Place = { x: number; y: number; r: number };
/** What a name keeps clear of: a dot, and below it the dot's own name while that shows. */
export type Obstacle = Place & { half?: number; tall?: number };
type Shape<N> = DrawnTopic & {
  /** Its dots, and how far each counts as one of them. */
  dots: Map<string, { n: N; in: number; stays: boolean }>;
  /** It goes once it has faded. */
  gone: boolean;
  alpha: number;
  bright: number;
  /** Where its name is and where it is going, from the middle of its dots and at a zoom of 1. */
  spot?: Point;
  aim?: Point;
};

const SIDES = 48;
const TURN = (2 * Math.PI) / SIDES;
const sides = Array.from({ length: SIDES }, (_, k) => ({ x: Math.cos(k * TURN), y: Math.sin(k * TURN) }));


/**
 * How far a topic reaches in each direction, and where along that side it is
 * furthest out. It is the soft maximum of its dots, so it bends round the outer
 * ones, never cuts through one, and doesn't jump while they move.
 */
export function outline(places: Place[], soft: number) {
  const out = new Float64Array(places.length);
  return sides.map((u) => {
    let most = -Infinity;
    places.forEach((p, i) => (most = Math.max(most, (out[i] = p.x * u.x + p.y * u.y + p.r))));
    let sum = 0,
      along = 0;
    places.forEach((p, i) => {
      const behind = (out[i] - most) / soft;
      if (behind < -9) return;
      const weight = Math.exp(behind);
      sum += weight;
      along += weight * (p.y * u.x - p.x * u.y);
    });
    return { reach: most + soft * Math.log(sum), along: along / sum };
  });
}
type Outline = ReturnType<typeof outline>;

/** Air around the dots at a zoom, in pixels. */
const airAt = (z: number) => Math.max(6, Math.min(16, 14 * Math.sqrt(z)));
const nameSize = (z: number) => Math.max(12, Math.min(17, 7 + 9 * Math.sqrt(z)));
/** The app's font (--font in globals.css), for all names in the graph; a canvas doesn't inherit it. */
export const FONT = 'px "Inter Variable",Inter,system-ui,-apple-system,"Segoe UI","Apple Color Emoji","Segoe UI Emoji","Segoe UI Symbol","Microsoft YaHei Light",sans-serif';

/** Where most of them are: a few far away don't draw it along, as they would the average. */
export function heart(places: (Point & { weight: number })[]): Point {
  const mean = (weigh: (p: (typeof places)[number]) => number) => {
    let [x, y, sum] = [0, 0, 0];
    for (const p of places) {
      const w = weigh(p);
      x += p.x * w;
      y += p.y * w;
      sum += w;
    }
    return { x: x / sum, y: y / sum };
  };
  let at = mean((p) => p.weight);
  for (let i = 0; i < 12; i++) {
    const from = at;
    at = mean((p) => p.weight / (Math.hypot(p.x - from.x, p.y - from.y) + 8));
  }
  return at;
}

/** Half a name's width and height, with a little air. */
type Size = { half: number; high: number };
/** How far two boxes reach into each other, or 0. */
const overlap = (ax: number, ay: number, a: Size, bx: number, by: number, b: Size) => {
  const x = a.half + b.half - Math.abs(ax - bx),
    y = a.high + b.high - Math.abs(ay - by);
  return x > 0 && y > 0 ? Math.min(x, y) : 0;
};
/** How bad a place is for a name: on others, on dots, far from its own dots, near to those of others, out of sight. */
function cost(at: Point, size: Size, own: Point[], others: Obstacle[], names: (Point & Size)[], middle: Point, span: number, view: { w: number; h: number }) {
  let sum = (1.6 * Math.hypot(at.x - middle.x, at.y - middle.y)) / span;
  for (const n of names) {
    const deep = overlap(at.x, at.y, size, n.x, n.y, n);
    if (deep) sum += 30 + deep;
  }
  const away = (p: Point) => Math.hypot(Math.max(0, Math.abs(p.x - at.x) - size.half), Math.max(0, Math.abs(p.y - at.y) - size.high));
  let mine = Infinity,
    theirs = Infinity;
  for (const p of own) mine = Math.min(mine, away(p));
  const their = new Set(own);
  for (const o of others) {
    const far = away(o);
    if (!their.has(o)) theirs = Math.min(theirs, far);
    if (far < o.r + 2) sum += 4;
    if (o.half && overlap(at.x, at.y, size, o.x, o.y + o.r + 5 + o.tall! / 2, { half: o.half, high: o.tall! / 2 })) sum += 3;
  }
  // Nearer to another group's dot than to its own, it would read as that one's name.
  if (theirs < mine) sum += 2 + Math.min(4, (mine - theirs) / 12);
  sum += Math.min(4, mine / 40);
  if (own.some((p) => p.x > 0 && p.y > 0 && p.x < view.w && p.y < view.h)) {
    const out = Math.max(0, size.half - at.x, at.x + size.half - view.w) + Math.max(0, size.high - at.y, at.y + size.high - view.h);
    if (out) sum += 6 + out / 10;
  }
  return sum;
}
/** Places to try for a name: among its dots, and around them on all sides. */
function* candidates(around: Outline, middle: Point, air: number, size: Size): Generator<Point> {
  yield middle;
  for (let k = 0; k < SIDES; k += 2) {
    const u = sides[k],
      { reach, along } = around[k];
    const edge = { x: reach * u.x - along * u.y, y: reach * u.y + along * u.x };
    for (const part of [0.35, 0.7]) yield { x: middle.x + (edge.x - middle.x) * part, y: middle.y + (edge.y - middle.y) * part };
    for (const more of [0, 1.6, 4]) {
      const out = air * 0.6 + size.high * more * 2;
      yield { x: edge.x + u.x * (out + size.half), y: edge.y + u.y * (out + size.high) };
    }
  }
}

export function topicLayer<N extends Dot>() {
  let shapes: Shape<N>[] = [];
  const widths = new Map<string, number>();
  let font: CanvasRenderingContext2D | undefined;
  /** For a size of 1. */
  function widthOf(name: string) {
    let width = widths.get(name);
    if (width === undefined) {
      font ??= document.createElement("canvas").getContext("2d")!;
      font.font = "600 100" + FONT;
      widths.set(name, (width = font.measureText(name).width / 100));
    }
    return width;
  }
  return {
    any: () => shapes.length > 0,
    /** A font has arrived, so names have other widths. */
    remeasure: () => widths.clear(),
    set(topics: DrawnTopic[], nodes: Map<string, N>) {
      const old = new Map(shapes.map((s) => [s.id, s]));
      const next = topics.map((topic): Shape<N> => {
        const was = old.get(topic.id);
        old.delete(topic.id);
        const dots: Shape<N>["dots"] = new Map();
        const stay = new Set(topic.members);
        for (const key of new Set([...topic.members, ...(was?.dots.keys() ?? [])])) {
          const n = nodes.get(key);
          // Dots join a topic that is there; a new one begins with all of its own.
          if (n) dots.set(key, { n, in: was?.dots.get(key)?.in ?? (was?.alpha ? 0 : 1), stays: stay.has(key) });
        }
        return { alpha: 0, bright: 1, ...was, ...topic, dots, gone: false };
      });
      // A removed one fades where it was.
      const leaving = [...old.values()].map((s) => ({ ...s, gone: true, dots: new Map([...s.dots].flatMap(([key, d]) => (nodes.has(key) ? [[key, { ...d, n: nodes.get(key)! }] as const] : []))) }));
      shapes = [...next, ...leaving];
    },
    /** The box around all topics and their names at a zoom, from the graph's origin on the screen. */
    around(z: number, all: { left: number; right: number; top: number; bottom: number }) {
      const margin = airAt(z) * 1.6,
        size = nameSize(z);
      for (const { dots, gone, name } of shapes) {
        const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
        for (const { n, stays } of dots.values()) {
          if (!stays || gone) continue;
          box.left = Math.min(box.left, n.x * z);
          box.right = Math.max(box.right, n.x * z);
          box.top = Math.min(box.top, n.y * z);
          box.bottom = Math.max(box.bottom, n.y * z);
        }
        if (box.left === Infinity) continue;
        const middle = (box.left + box.right) / 2,
          half = (widthOf(name) * size) / 2;
        all.left = Math.min(all.left, box.left - margin, middle - half);
        all.right = Math.max(all.right, box.right + margin, middle + half);
        all.top = Math.min(all.top, box.top - margin - size - 8);
        all.bottom = Math.max(all.bottom, box.bottom + margin + size + 8);
      }
    },
    /** Returns whether something still fades or grows. */
    paint(
      ctx: CanvasRenderingContext2D,
      {
        z,
        at,
        shows,
        lit,
        dots,
        view,
        smoothing,
        ink,
        surface,
      }: {
        z: number;
        /** Where a dot is on the canvas. */
        at: (n: N) => Place;
        /** All dots, for names to keep clear of. */
        dots: Obstacle[];
        /** How large the canvas is. */
        view: { w: number; h: number };
        /** Whether a dot is there: the timelapse adds them one by one. */
        shows: (n: N) => boolean;
        /** Which dots stand out, if some do. */
        lit?: (n: N) => boolean;
        smoothing: number;
        ink: string;
        surface: string;
      },
    ) {
      let busy = false;
      const ease = (from: number, to: number) => {
        const next = from + (to - from) * smoothing;
        if (Math.abs(next - to) < 0.004) return to;
        busy = true;
        return next;
      };
      const air = airAt(z),
        size = nameSize(z);
      const drawn: { shape: Shape<N>; around: Outline; places: (Place & { weight: number })[] }[] = [];
      const shared = new Map<string, number>();
      for (const shape of shapes) if (!shape.gone) for (const [key, dot] of shape.dots) if (dot.stays) shared.set(key, (shared.get(key) ?? 0) + 1);
      for (const shape of shapes) {
        const places: (Place & { in: number; weight: number })[] = [];
        let x = 0,
          y = 0,
          sum = 0,
          stands = !lit;
        for (const [key, dot] of shape.dots) {
          const here = shows(dot.n);
          dot.in = ease(dot.in, Number(dot.stays && here));
          if (!dot.in) {
            if (!dot.stays) shape.dots.delete(key);
            continue;
          }
          stands ||= dot.stays && lit!(dot.n);
          // A dot that others have too says less about where the topic is.
          const place = { ...at(dot.n), in: dot.in, weight: dot.in / (shared.get(key) ?? 1) ** 2 };
          places.push(place);
          x += place.x * dot.in;
          y += place.y * dot.in;
          sum += dot.in;
        }
        shape.alpha = ease(shape.alpha, Number(!shape.gone && [...shape.dots.values()].some((d) => d.stays && shows(d.n))));
        // Faint, too, while nobody knows yet who belongs to it.
        shape.bright = ease(shape.bright, stands && shape.sorted ? 1 : 0.35);
        if (!shape.alpha || !places.length) continue;
        // One that joins or leaves takes the topic's edge along from or to its middle.
        for (const p of places) {
          const f = p.in * p.in * (3 - 2 * p.in);
          p.x = x / sum + (p.x - x / sum) * f;
          p.y = y / sum + (p.y - y / sum) * f;
        }
        const around = outline(places, air * 0.4);
        drawn.push({ shape, around, places });
      }
      shapes = shapes.filter((s) => !s.gone || s.alpha);
      // Names find a place near their dots, the largest group's first, and glide
      // there. They make room for each other, so that all of them always show.
      const names: { shape: Shape<N>; middle: Point; x: number; y: number; half: number; high: number }[] = [];
      const aims: (Point & Size)[] = [];
      for (const { shape, around, places } of [...drawn].sort((a, b) => b.shape.members.length - a.shape.members.length)) {
        const box = { half: (widthOf(shape.name) * size) / 2 + 4, high: size * 0.68 };
        const middle = heart(places);
        const span = 60 + places.reduce((sum, p) => sum + Math.hypot(p.x - middle.x, p.y - middle.y), 0) / places.length;
        const reach = 200 + box.half + 2 * Math.max(...places.map((p) => Math.hypot(p.x - middle.x, p.y - middle.y)));
        const close = dots.filter((d) => Math.abs(d.x - middle.x) < reach && Math.abs(d.y - middle.y) < reach);
        const own = close.filter((d) => places.some((p) => p.x === d.x && p.y === d.y));
        const rate = (at: Point) => cost(at, box, own.length ? own : places, close, aims, middle, span, view);
        // It stays where it was going unless another place is clearly better.
        let aim = shape.aim && { x: middle.x + shape.aim.x * z, y: middle.y + shape.aim.y * z };
        let least = aim ? rate(aim) - 0.8 : Infinity;
        for (const at of candidates(around, middle, air, box)) {
          const here = rate(at);
          if (here < least) [least, aim] = [here, at];
        }
        shape.aim = { x: (aim!.x - middle.x) / z, y: (aim!.y - middle.y) / z };
        aims.push({ ...aim!, ...box });
        const from = shape.spot ?? shape.aim;
        const slow = smoothing === 1 ? 1 : smoothing * 0.7;
        names.push({ shape, middle, x: middle.x + (from.x + (shape.aim.x - from.x) * slow) * z, y: middle.y + (from.y + (shape.aim.y - from.y) * slow) * z, ...box });
      }
      for (let round = 0; round < 6; round++)
        for (const [i, a] of names.entries())
          for (const b of names.slice(i + 1)) {
            if (!overlap(a.x, a.y, a, b.x, b.y, b)) continue;
            const x = a.half + b.half - Math.abs(a.x - b.x),
              y = a.high + b.high - Math.abs(a.y - b.y);
            // Past each other above and below: names are wide and low.
            if (y <= x) {
              const push = ((a.y < b.y ? -1 : 1) * y) / 2;
              a.y += push;
              b.y -= push;
            } else {
              const push = ((a.x < b.x ? -1 : 1) * x) / 2;
              a.x += push;
              b.x -= push;
            }
          }
      ctx.font = "600 " + size + FONT;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      for (const { shape, middle, x, y } of names) {
        const spot = { x: (x - middle.x) / z, y: (y - middle.y) / z };
        if (shape.spot && Math.hypot(spot.x - shape.spot.x, spot.y - shape.spot.y) * z > 0.05) busy = true;
        shape.spot = spot;
        ctx.globalAlpha = shape.alpha * Math.max(0.4, shape.bright);
        ctx.strokeStyle = surface;
        ctx.lineWidth = 4;
        ctx.strokeText(shape.name, x, y);
        ctx.fillStyle = `color-mix(in srgb, ${shape.color} 62%, ${ink})`;
        ctx.fillText(shape.name, x, y);
      }
      ctx.globalAlpha = 1;
      return busy;
    },
  };
}
