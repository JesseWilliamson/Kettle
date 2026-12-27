// The clouds behind the groups of the graph: a soft area around a group's dots,
// with its name. graph-engine.ts draws them under the links and dots.
import type { Cloud } from "./graph-data";

type Dot = { key: string; x: number; y: number };
/** A place on the canvas, and how much room it takes. */
type Place = { x: number; y: number; r: number };
type Shape<N> = Cloud & {
  /** Its dots, and how far each has come into the cloud. */
  dots: Map<string, { n: N; in: number; stays: boolean }>;
  /** It goes once it has faded. */
  gone: boolean;
  alpha: number;
  bright: number;
  /** Where its name is and how clearly it shows. It changes sides unseen. */
  below: boolean;
  shown: number;
};

const SIDES = 48;
const TURN = (2 * Math.PI) / SIDES;
const sides = Array.from({ length: SIDES }, (_, k) => ({ x: Math.cos(k * TURN), y: Math.sin(k * TURN) }));
/** The side that looks up, and the one that looks down. */
const [TOP, BOTTOM] = [(SIDES * 3) / 4, SIDES / 4];

/**
 * How far a cloud reaches in each direction, and where along that side it is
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
/** The outline, `air` further out. */
function trace(ctx: CanvasRenderingContext2D, around: Outline, air: number) {
  ctx.beginPath();
  for (let k = 0; k <= SIDES; k++) {
    const u = sides[k % SIDES],
      { reach, along } = around[k % SIDES];
    const h = reach + air;
    if (!k) ctx.moveTo(h * u.x - along * u.y, h * u.y + along * u.x);
    if (k === SIDES) break;
    // The curve touches both sides; it bends where their lines meet.
    const v = sides[(k + 1) % SIDES],
      next = around[(k + 1) % SIDES];
    const bend = (next.reach + air - h * Math.cos(TURN)) / Math.sin(TURN);
    ctx.quadraticCurveTo(
      h * u.x - bend * u.y,
      h * u.y + bend * u.x,
      (next.reach + air) * v.x - next.along * v.y,
      (next.reach + air) * v.y + next.along * v.x,
    );
  }
}

/** Air around the dots at a zoom, in pixels. */
const airAt = (z: number) => Math.max(9, Math.min(38, 34 * Math.sqrt(z)));
const nameSize = (z: number) => Math.max(12, Math.min(17, 7 + 9 * Math.sqrt(z)));
/** The app's font (--font in globals.css), for all names in the graph; a canvas doesn't inherit it. */
export const FONT = 'px "Inter Variable",Inter,system-ui,-apple-system,"Segoe UI","Apple Color Emoji","Segoe UI Emoji","Segoe UI Symbol","Microsoft YaHei Light",sans-serif';
/** From the inside out: layers of one tint, so that the edge is soft. */
const LAYERS = [0.42, 0.51, 0.6, 0.69, 0.78, 0.87, 0.96, 1.05];

export function cloudLayer<N extends Dot>() {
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
    set(clouds: Cloud[], nodes: Map<string, N>) {
      const old = new Map(shapes.map((s) => [s.id, s]));
      const next = clouds.map((cloud): Shape<N> => {
        const was = old.get(cloud.id);
        old.delete(cloud.id);
        const dots: Shape<N>["dots"] = new Map();
        const stay = new Set(cloud.members);
        for (const key of new Set([...cloud.members, ...(was?.dots.keys() ?? [])])) {
          const n = nodes.get(key);
          // Dots join a cloud that is there; a new one begins with all of its own.
          if (n) dots.set(key, { n, in: was?.dots.get(key)?.in ?? (was?.alpha ? 0 : 1), stays: stay.has(key) });
        }
        return { alpha: 0, bright: 1, below: false, shown: 0, ...was, ...cloud, dots, gone: false };
      });
      // A removed one fades where it was.
      const leaving = [...old.values()].map((s) => ({ ...s, gone: true, dots: new Map([...s.dots].flatMap(([key, d]) => (nodes.has(key) ? [[key, { ...d, n: nodes.get(key)! }] as const] : []))) }));
      shapes = [...next, ...leaving];
    },
    /** The box around all clouds and their names at a zoom, from the graph's origin on the screen. */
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
        tint,
      }: {
        z: number;
        /** Where a dot is on the canvas. */
        at: (n: N) => Place;
        /** All dots, for names to keep clear of. */
        dots: Place[];
        /** Whether a dot is there: the timelapse adds them one by one. */
        shows: (n: N) => boolean;
        /** Which dots stand out, if some do. */
        lit?: (n: N) => boolean;
        smoothing: number;
        ink: string;
        surface: string;
        /** How strong the colour is where all layers lie on each other. */
        tint: number;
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
      const drawn: { shape: Shape<N>; around: Outline }[] = [];
      for (const shape of shapes) {
        const places: (Place & { in: number })[] = [];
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
          const place = { ...at(dot.n), in: dot.in };
          places.push(place);
          x += place.x * dot.in;
          y += place.y * dot.in;
          sum += dot.in;
        }
        shape.alpha = ease(shape.alpha, Number(!shape.gone && [...shape.dots.values()].some((d) => d.stays && shows(d.n))));
        // Faint, too, while nobody knows yet who belongs to it.
        shape.bright = ease(shape.bright, stands && shape.sorted ? 1 : 0.35);
        if (!shape.alpha || !places.length) continue;
        // One that joins or leaves takes the cloud's edge along from or to its middle.
        for (const p of places) {
          const f = p.in * p.in * (3 - 2 * p.in);
          p.x = x / sum + (p.x - x / sum) * f;
          p.y = y / sum + (p.y - y / sum) * f;
        }
        const around = outline(places, air * 0.4);
        drawn.push({ shape, around });
        ctx.fillStyle = shape.color;
        ctx.globalAlpha = 1 - (1 - tint * shape.alpha * shape.bright) ** (1 / LAYERS.length);
        for (const layer of LAYERS) {
          trace(ctx, around, air * layer);
          ctx.fill();
        }
      }
      shapes = shapes.filter((s) => !s.gone || s.alpha);
      // Names, the largest group's first, above their cloud, or below it where
      // another name or a dot is in the way. Rather on a dot than on a name:
      // with room neither above nor below, it doesn't show.
      const taken: { x: number; y: number; half: number }[] = [];
      ctx.font = "600 " + size + FONT;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      for (const { shape, around } of [...drawn].sort((a, b) => b.shape.members.length - a.shape.members.length)) {
        const half = (widthOf(shape.name) * size) / 2;
        const spot = (below: boolean) => {
          const { reach, along } = around[below ? BOTTOM : TOP];
          const off = reach + air * LAYERS.at(-1)! + size * 0.75;
          return { x: below ? -along : along, y: below ? off : -off, half };
        };
        const free = (a: ReturnType<typeof spot>) => taken.every((b) => Math.abs(a.x - b.x) > a.half + b.half + 8 || Math.abs(a.y - b.y) > size * 1.3);
        const clear = (a: ReturnType<typeof spot>) => dots.every((d) => Math.abs(a.x - d.x) > a.half + d.r + 2 || Math.abs(a.y - d.y) > size * 0.6 + d.r + 2);
        const open = [shape.below, !shape.below].filter((side) => free(spot(side)));
        const below = open.find((side) => clear(spot(side))) ?? open[0];
        const stays = below === shape.below;
        shape.shown = ease(shape.shown, Number(stays));
        if (!shape.shown && below !== undefined) {
          shape.below = below;
          busy = true;
        }
        const place = spot(shape.below);
        if (stays) taken.push(place);
        const alpha = shape.shown * shape.alpha;
        if (!alpha) continue;
        ctx.globalAlpha = alpha * Math.max(0.4, shape.bright);
        ctx.strokeStyle = surface;
        ctx.lineWidth = 4;
        ctx.strokeText(shape.name, place.x, place.y);
        ctx.fillStyle = `color-mix(in srgb, ${shape.color} 62%, ${ink})`;
        ctx.fillText(shape.name, place.x, place.y);
      }
      ctx.globalAlpha = 1;
      return busy;
    },
  };
}
