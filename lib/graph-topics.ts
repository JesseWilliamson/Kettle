// The names of the graph's topics, each among or beside the dots that have its colour.
// graph-engine.ts draws them under the links and dots.
import type { DrawnTopic } from "./graph-data";

type Point = { x: number; y: number };
type Dot = { key: string; x: number; y: number };
/** A place on the canvas, and how much room it takes. */
type Place = { x: number; y: number; r: number };
/** What a name keeps clear of: a dot, and below it the dot's own name while that shows. */
export type Obstacle = Place & { half?: number; tall?: number; /** How clearly its name shows, from 0 to 1. */ shown?: number };
type Shape<N> = DrawnTopic & {
  /** Its dots, and how far each counts as one of them. */
  dots: Map<string, { n: N; in: number; stays: boolean }>;
  /** It goes once it has faded. */
  gone: boolean;
  alpha: number;
  bright: number;
  /** Where its name is, from the middle of its dots and at a zoom of 1. */
  spot?: Point;
};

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

/** A name that floats: where it is, and half its width and height with a little air. */
export type Floating = Point & { half: number; high: number; home: Point };
/** How firmly a name is held at the middle of its dots, and how firmly it is kept off a dot and off another name. */
const [HOLD, DOT, NAME] = [0.035, 0.3, 2.5];
/**
 * One small step of all names towards rest. Each hangs on a soft spring at the
 * middle of its dots, and dots and other names press it aside, the more the
 * nearer. All of that changes evenly with the places, so a name can only drift:
 * it never picks another place and goes there. Returns the longest way one went.
 */
export function drift(names: Floating[], obstacles: Obstacle[], rate: number, most = Infinity) {
  let longest = 0;
  const steps = names.map((n, i) => {
    let [x, y, firm] = [(n.home.x - n.x) * HOLD, (n.home.y - n.y) * HOLD, HOLD];
    // Within an oval of this size something presses. Names are wide and low, so it is mostly up or down.
    const press = (px: number, py: number, wide: number, high: number, force: number) => {
      const [dx, dy] = [n.x - px, n.y - py];
      const near = 1 - (dx / wide) ** 2 - (dy / high) ** 2;
      if (near <= 0) return;
      x += force * near * dx * (high / wide) ** 2;
      y += force * near * dy;
      // With what the pressure loses as it is pushed out, and twice for a name, as both go.
      firm += force * (near + 2 * (dy / high) ** 2) * (force === NAME ? 2 : 1);
    };
    for (const o of obstacles) {
      press(o.x, o.y, n.half + o.r + 4, n.high + o.r + 4, DOT);
      if (o.half) press(o.x, o.y + o.r + 5 + o.tall! / 2, n.half + o.half, n.high + o.tall! / 2 + 2, DOT * (o.shown ?? 1));
    }
    // Each leans a little to its own side of the others, so that two in one place come apart.
    names.forEach((m, j) => m !== n && press(m.x, m.y + (j < i ? -2 : 2), (n.half + m.half) * 1.15, (n.high + m.high) * 1.35, NAME));
    // As far as the pressures would take it, which keeps it from swinging.
    const go = { x: (x / firm) * rate, y: (y / firm) * rate };
    const far = Math.hypot(go.x, go.y);
    const part = far > most ? most / far : 1;
    longest = Math.max(longest, far * part);
    return { x: go.x * part, y: go.y * part };
  });
  names.forEach((n, i) => {
    n.x += steps[i].x;
    n.y += steps[i].y;
  });
  return longest;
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
        smoothing,
        ink,
        surface,
      }: {
        z: number;
        /** Where a dot is on the canvas. */
        at: (n: N) => Place;
        /** All dots, for names to keep clear of. */
        dots: Obstacle[];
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
      const size = nameSize(z);
      const drawn: { shape: Shape<N>; places: (Place & { weight: number })[] }[] = [];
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
        drawn.push({ shape, places });
      }
      shapes = shapes.filter((s) => !s.gone || s.alpha);
      // The names float among their dots. New ones are at rest at once.
      const names = [...drawn]
        .sort((a, b) => (a.shape.id < b.shape.id ? -1 : 1))
        .map(({ shape, places }) => {
          const home = heart(places);
          const from = shape.spot ?? { x: 0, y: 0 };
          return { shape, home, x: home.x + from.x * z, y: home.y + from.y * z, half: (widthOf(shape.name) * size) / 2 + 4, high: size * 0.62 };
        });
      const [left, right] = [Math.min(...names.map((n) => n.home.x)) - 400, Math.max(...names.map((n) => n.home.x)) + 400];
      const close = dots.filter((d) => d.x > left && d.x < right);
      if (smoothing === 1 || names.some((n) => !n.shape.spot)) for (let i = 0; i < 160 && drift(names, close, 0.4) > 0.05; i++);
      else if (drift(names, close, smoothing, 5) > 0.03) busy = true;
      ctx.font = "600 " + size + FONT;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      for (const { shape, home, x, y } of names) {
        shape.spot = { x: (x - home.x) / z, y: (y - home.y) / z };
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
