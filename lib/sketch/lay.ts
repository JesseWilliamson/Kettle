// A sketch in pixels. The teacher gives places in the subject's units; the
// scale, the sizes, the frame and the sides of labels are chosen here, for a
// width. What comes out is a list of marks that lib/sketch/paint.ts draws.
import { placeLabels, type Line, type Rect, type Word } from "@/lib/diagram/labels";
import { alongLine, beside, dotSpots, unit, type Spots } from "@/lib/diagram/lay";
import type { Style as Look } from "@/lib/figures/style";
import type { Head, Mark, Picture } from "@/lib/schema/sketch";
import { widthOf as letters } from "./font";
import { cut, type Box, type Curve, type Item, type Scene, type Side, type Spot, type Style, type XY } from "./read";
import { typeset, type Laid } from "./text";

export type Size = { width: number; height: number; text: number; /** Where the words of a box wrap. */ wrap: number; /** Names with a line to what they name stand beside it, or above and below. */ beside: boolean; look: Look["sketch"] };
/** For a reply on a computer, and for a phone. */
export const sizes = (look: Look["sketch"]): { wide: Size; narrow: Size } => ({
  wide: { width: look.width, height: look.height, text: look.text, wrap: look.wrap, beside: true, look },
  narrow: { width: 320, height: look.phoneHeight, text: look.phoneText, wrap: Math.round((look.wrap * 112) / 170), beside: false, look },
});
const PAD = 10;
/** Marks are drawn in this order: areas, faint lines, lines, dots, words. */
const enum Layer { Area, Faint, Line, Box, Dot, Words }

const inkOf = (s: Style, usual = "$ink") => s.color ?? (s.muted ? "$ink-half" : usual);
/** Words are a little stronger than faint lines, to be read. */
const wordsOf = (s: Style) => s.color ?? (s.muted ? "$ink-strong" : "$ink");
const softOf = (s: Style) => (s.color ?? "$ink") + (s.muted || !s.color ? "-faint" : "-soft");
const widthOf = (s: Style, usual = 2) => (s.weight === "thick" ? 4 : s.weight === "thin" ? 1 : usual);
const round = (v: number) => Math.round(v * 10) / 10;

/** The marks of laid-out words, centred on a place, and turned around it by so many degrees. */
export function wordMarks(text: Laid, x: number, y: number, color: string, turn = 0): Mark[] {
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  return text.runs.map((r): Mark => {
    const at = { x: x + r.x * cos - r.y * sin, y: y + r.x * sin + r.y * cos, size: round(r.size), ...(turn ? { turn } : {}), color };
    return "text" in r ? { type: "text", ...at, text: r.text.trim() } : { type: "maths", ...at, ...r.formula };
  });
}
const extentOf = (m: Mark): [number, number, number, number] => {
  if (m.type === "path") {
    const [xs, ys] = [m.points.filter((_, i) => i % 2 === 0), m.points.filter((_, i) => i % 2)];
    const edge = m.ends?.some(Boolean) ? 5 : 0;
    return [Math.min(...xs) - edge, Math.min(...ys) - edge, Math.max(...xs) + edge, Math.max(...ys) + edge];
  }
  if (m.type === "text" || m.type === "maths") {
    const [w, h] = roomOf(m);
    const [half, high] = m.turn ? [h / 2, w / 2] : [w / 2, h / 2];
    return [m.x - half, m.y - high, m.x + half, m.y + high];
  }
  return [m.x, m.y, m.x + m.w, m.y + m.h];
};
/** How wide and high words or a formula are, before they are turned. */
export const roomOf = (m: Extract<Mark, { type: "text" | "maths" }>): [number, number] => (m.type === "text" ? [letters(m.text, m.size), m.size * 1.2] : [(m.w * m.size) / 1000, ((m.up + m.down) * m.size) / 1000]);
/** Where the frame around marks begins, with a little room. */
const cornerOf = (all: number[][]): XY => [Math.min(...all.map((e) => e[0])) - PAD, Math.min(...all.map((e) => e[1])) - PAD];
/** Marks moved so that they start at the edge. */
export function framed(marks: Mark[]): Picture {
  const all = marks.map(extentOf);
  const [left, top] = cornerOf(all);
  const [right, bottom] = [Math.max(...all.map((e) => e[2])) + PAD, Math.max(...all.map((e) => e[3])) + PAD];
  return {
    w: Math.ceil(right - left),
    h: Math.ceil(bottom - top),
    marks: marks.map((m): Mark =>
      m.type === "path"
        ? { ...m, points: m.points.map((v, i) => round(v - (i % 2 ? top : left))) }
        : m.type === "text" || m.type === "maths"
          ? { ...m, x: round(m.x - left), y: round(m.y - top) }
          : { ...m, x: round(m.x - left), y: round(m.y - top), w: round(m.w), h: round(m.h) },
    ),
  };
}

const flat = (points: XY[]) => points.flat();
const joined = (points: XY[], close = false): Line[] => points.flatMap((p, i) => (i ? [[...points[i - 1], ...p] as Line] : close ? [[...points.at(-1)!, ...p] as Line] : []));
const lerp = (a: XY, b: XY, k: number): XY => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
/** Steps of 1, 2 or 5 that give about this many. */
export function stepFor(range: number, about: number) {
  const power = 10 ** Math.floor(Math.log10(range / about));
  return [1, 2, 5, 10].map((k) => k * power).find((s) => range / s <= about) ?? 10 * power;
}
const WAYS: Record<Exclude<Side, "inside">, XY> = { left: [-1, 0], right: [1, 0], above: [0, -1], below: [0, 1] };

/** What ended up where, for finding what can't be read (lib/figures/issues.ts). */
export type Placed = { words: Word[]; lines: Line[]; dots: { x: number; y: number; r: number }[] };
const wordAt = (text: Laid, x: number, y: number): Word => ({ text: text.read, x: x - text.w / 2, y: y - text.h / 2, w: text.w, h: text.h, size: Math.max(...text.runs.map((r) => r.size)) });

type Laying = {
  marks: { layer: Layer; mark: Mark }[];
  /** Those that have their place already. */
  words: Word[];
  lines: Line[];
  taken: Rect[];
  dots: { x: number; y: number; r: number }[];
  wanted: { text: Laid; color: string; order: number; spots: Spots }[];
  callouts: { at: XY; text: Laid; color: string }[];
};
type PlacedBox = Box & { x: number; y: number; w: number; h: number; text: Laid };

/** Everything at one scale. */
function at(scene: Scene, size: Size, sx: number, sy: number) {
  const out: Laying = { marks: [], words: [], lines: [], taken: [], dots: [], wanted: [], callouts: [] };
  const { look } = size;
  /** Room around labels. */
  const air = look.gap;
  const px = ([x, y]: XY): XY => [x * sx, -y * sy];
  const put = (layer: Layer, ...marks: Mark[]) => marks.forEach((mark) => out.marks.push({ layer, mark }));
  const words = (label: string, scale = 1, most?: number) => typeset(label, size.text * scale, most);
  const say = (text: Laid, x: number, y: number, color: string) => {
    put(Layer.Words, ...wordMarks(text, x, y, color));
    out.words.push(wordAt(text, x, y));
  };
  const boxes = scene.boxes.map((b): PlacedBox => ({ ...b, ...boxSize(b, size), x: b.at[0] * sx, y: -b.at[1] * sy }));
  const boxOf = new Map(boxes.map((b) => [b.name, b]));

  const places = [...scene.items.flatMap((i) => (i.kind === "curve" ? [] : i.spots.map((s) => px(s.at)))), ...boxes.map((b): XY => [b.x, b.y])];
  // Each place once: where the drawing has its weight, for labels to point away from.
  const each = [...new Map(places.map((p) => [String(p.map(Math.round)), p])).values()];
  const middle = each.length ? { x: each.reduce((t, p) => t + p[0], 0) / each.length, y: each.reduce((t, p) => t + p[1], 0) / each.length } : { x: 0, y: 0 };
  const polygons = scene.items.flatMap((i) => (i.kind === "polygon" ? [i.spots.map((s) => px(s.at))] : []));
  /** The middle of the polygon that these are corners of, or else of everything. */
  const middleBy = (...corners: XY[]) => {
    const of = polygons.filter((p) => corners.every((c) => p.some((q) => Math.hypot(q[0] - c[0], q[1] - c[1]) < 1)));
    return of.length === 1 ? { x: of[0].reduce((t, p) => t + p[0], 0) / of[0].length, y: of[0].reduce((t, p) => t + p[1], 0) / of[0].length } : middle;
  };
  const want = (item: { label?: string; style: Style }, order: number, spots: Spots, scale = 1) => {
    if (!item.label) return;
    const text = words(item.label, scale, size.wrap * 1.6);
    out.wanted.push({ text, color: wordsOf(item.style), order, spots });
  };
  /** The side the teacher asked for, and else the best there is. */
  const sided = (side: Side | undefined, p: XY, gap: number, spots: Spots): Spots =>
    !side ? spots : (w, h) => (side === "inside" ? [{ x: middle.x, y: middle.y }] : [0, 8, 18, 30].map((more) => beside(p, WAYS[side], w, h, gap + more, more)));

  for (const b of boxes) {
    const color = inkOf(b.style);
    const look = { color, width: widthOf(b.style), ...(b.style.dash ? { dash: b.style.dash } : {}), ...(b.style.fill || b.style.color ? { fill: softOf(b.style) } : {}) };
    const rect = { x: b.x - b.w / 2, y: b.y - b.h / 2, w: b.w, h: b.h };
    put(Layer.Box, b.oval ? { type: "ellipse", ...rect, ...look } : { type: "rect", round: true, ...rect, ...look });
    say(b.text, b.x, b.y, "$ink");
    out.taken.push(rect);
  }

  /** Where a line leaves or reaches a box. */
  const outside = (path: XY[], spot: Spot, end: "first" | "last") => {
    const b = spot.box && boxOf.get(spot.box);
    if (!b) return path;
    const [hw, hh] = [b.w / 2 + 5, b.h / 2 + 5];
    const inside = ([x, y]: XY) => (b.oval ? ((x - b.x) / hw) ** 2 + ((y - b.y) / hh) ** 2 < 1 : Math.abs(x - b.x) < hw && Math.abs(y - b.y) < hh);
    const from = end === "first" ? path : [...path].reverse();
    let i = 1;
    while (i < from.length - 1 && inside(from[i])) i++;
    let [low, high] = [0, 1];
    for (let n = 0; n < 24; n++) {
      const k = (low + high) / 2;
      if (inside(lerp(from[i - 1], from[i], k))) low = k;
      else high = k;
    }
    const rest = [lerp(from[i - 1], from[i], high), ...from.slice(i)];
    return end === "first" ? rest : rest.reverse();
  };
  const pairs = new Set(scene.items.flatMap((i) => (i.kind === "arrow" && !i.style.curved && i.spots.length === 2 ? [i.spots.map((s) => String(s.at)).join(">")] : [])));

  function lineOf(item: Item) {
    const { spots, style, kind } = item;
    let points = spots.map((s) => px(s.at));
    const [first, last] = [points[0], points.at(-1)!];
    if (style.curved && points.length === 2) {
      const [ux, uy] = unit(first, last);
      const long = Math.hypot(last[0] - first[0], last[1] - first[1]);
      // Away from the middle; over a number line, always above.
      const off = uy * ((first[0] + last[0]) / 2 - middle.x) - ux * ((first[1] + last[1]) / 2 - middle.y);
      const side = plane === "numberline" ? (ux >= 0 ? 1 : -1) : off < -4 ? -1 : 1;
      const bend: XY = [(first[0] + last[0]) / 2 + uy * side * long * 0.5, (first[1] + last[1]) / 2 - ux * side * long * 0.5];
      points = Array.from({ length: 9 }, (_, i) => lerp(lerp(first, bend, i / 8), lerp(bend, last, i / 8), i / 8));
      // Jumps start and land just above the marks.
      if (plane === "numberline") points = points.map(([x, y]) => [x, y - 9]);
    } else if (kind === "arrow" && points.length === 2 && pairs.has(`${spots[1].at}>${spots[0].at}`)) {
      // There and back again: side by side.
      const [ux, uy] = unit(first, last);
      points = points.map(([x, y]): XY => [x + uy * 9, y - ux * 9]);
    }
    if (kind === "arrow" || spots.some((s) => s.box)) points = outside(outside(points, spots[0], "first"), spots.at(-1)!, "last");
    if (style.extend) {
      const [u, w] = [unit(points[1], points[0]), unit(points.at(-2)!, points.at(-1)!)];
      const more = Math.min(34, size.width * 0.07);
      points = [[points[0][0] + u[0] * more, points[0][1] + u[1] * more], ...points.slice(1, -1), [points.at(-1)![0] + w[0] * more, points.at(-1)![1] + w[1] * more]];
    }
    const ends: [Head, Head] = [style.both ? "arrow" : null, kind === "arrow" || style.both ? "arrow" : null];
    put(style.muted || style.extend ? Layer.Faint : Layer.Line, {
      type: "path", points: flat(points), color: inkOf(style), width: widthOf(style, style.muted ? 1 : 2),
      ...(style.curved ? { curve: true } : {}), ...(style.dash ? { dash: style.dash } : {}), ...(ends.some(Boolean) ? { ends } : {}),
    });
    out.lines.push(...joined(points));
    ends.forEach((end, i) => {
      if (!end) return;
      // The head, about as big as it is drawn.
      const [tip, back] = i ? [points.at(-1)!, points.at(-2)!] : [points[0], points[1]];
      const [ux, uy] = unit(tip, back);
      const long = Math.min(24, Math.hypot(tip[0] - back[0], tip[1] - back[1]) / 2);
      for (const side of [-0.36, 0.36]) out.lines.push([...tip, tip[0] + (ux - uy * side) * long, tip[1] + (uy + ux * side) * long]);
    });
    const leg = Math.floor((points.length - 1) / 2);
    const [a, b] = style.curved ? [points[3] ?? points[0], points[5] ?? points.at(-1)!] : [points[leg], points[leg + 1]];
    if (style.ticks) ticksOn(a, b, style.ticks, style);
    const centre = lerp(a, b, 0.5);
    // Beside a short arrow the words would touch its head.
    const gap = (style.ticks ? 11 : kind === "arrow" && Math.hypot(b[0] - a[0], b[1] - a[1]) < 70 ? 14 : 8) * air;
    want(item, 4, sided(style.side, centre, gap, alongLine(a, b, middleBy(a, b), gap)));
  }
  function ticksOn(a: XY, b: XY, many: number, style: Style) {
    const [ux, uy] = unit(a, b);
    const [cx, cy] = lerp(a, b, 0.5);
    for (let i = 0; i < many; i++) {
      const k = (i - (many - 1) / 2) * 6;
      const stroke: XY[] = [[cx + ux * k + uy * 7, cy + uy * k - ux * 7], [cx + ux * k - uy * 7, cy + uy * k + ux * 7]];
      put(Layer.Line, { type: "path", points: flat(stroke), color: inkOf(style), width: 2 });
      out.lines.push(...joined(stroke));
    }
  }
  const around = (c: XY, rx: number, ry: number, turns: number[]): Spots => (w, h) =>
    turns.map((t, i) => beside([c[0] + rx * Math.cos(t), c[1] - ry * Math.sin(t)], [Math.cos(t), -Math.sin(t)], w, h, 6 * air, i * 2));
  const areaOf = (style: Style) => ({ color: inkOf(style), width: widthOf(style, style.muted ? 1 : 2), ...(style.dash ? { dash: style.dash } : {}), ...(style.fill ? { fill: softOf(style) } : {}) });

  function shape(item: Item) {
    const { spots, numbers, style, kind } = item;
    const points = spots.map((s) => px(s.at));
    const [p] = points;
    const layer = style.fill ? Layer.Area : style.muted ? Layer.Faint : Layer.Line;
    if (kind === "polygon" || kind === "rect") {
      const corners: XY[] = kind === "rect" ? [p, [points[1][0], p[1]], points[1], [p[0], points[1][1]]] : points;
      put(layer, { type: "path", close: true, points: flat(corners), ...areaOf(style) });
      out.lines.push(...joined(corners, true));
      const [xs, ys] = [corners.map((c) => c[0]), corners.map((c) => c[1])];
      const centre: XY = kind === "rect" ? [(xs[0] + xs[1]) / 2, (ys[0] + ys[2]) / 2] : [xs.reduce((t, x) => t + x, 0) / xs.length, ys.reduce((t, y) => t + y, 0) / ys.length];
      const edge: Record<string, XY> = { left: [Math.min(...xs), centre[1]], right: [Math.max(...xs), centre[1]], above: [centre[0], Math.min(...ys)], below: [centre[0], Math.max(...ys)] };
      const inside = (w: number, h: number) => (w < Math.max(...xs) - Math.min(...xs) - 6 && h < Math.max(...ys) - Math.min(...ys) - 4 ? 0 : 60);
      want(item, 1, style.side && style.side !== "inside" ? sided(style.side, edge[style.side], 6 * air, () => []) : (w, h) => [{ x: centre[0], y: centre[1], cost: inside(w, h) }, beside(edge.above, WAYS.above, w, h, 5 * air, 14), beside(edge.below, WAYS.below, w, h, 5 * air, 16), beside(edge.right, WAYS.right, w, h, 6 * air, 18)]);
    } else if (kind === "circle" || kind === "ellipse") {
      const [rx, ry] = [numbers[0] * sx, (numbers[1] ?? numbers[0]) * sy];
      put(layer, { type: "ellipse", x: p[0] - rx, y: p[1] - ry, w: 2 * rx, h: 2 * ry, ...areaOf(style) });
      const rim = Array.from({ length: 25 }, (_, i): XY => [p[0] + rx * Math.cos((i * Math.PI) / 12), p[1] + ry * Math.sin((i * Math.PI) / 12)]);
      out.lines.push(...joined(rim));
      const edge: Record<string, XY> = { left: [p[0] - rx, p[1]], right: [p[0] + rx, p[1]], above: [p[0], p[1] - ry], below: [p[0], p[1] + ry] };
      const outer = around(p, rx, ry, [1, 3, 5, 7, 2, 6].map((k) => (k * Math.PI) / 4));
      // A filled one is a thing with a name in it; an outline is named beside it.
      const within: Spots = (w, h) => (Math.hypot(w / 2 / rx, h / 2 / ry) < 0.95 ? [{ x: p[0], y: p[1] }, { x: p[0], y: p[1] + ry * 0.55, cost: 4 }, { x: p[0], y: p[1] - ry * 0.55, cost: 4 }] : []);
      want(item, style.fill ? 2 : 5, style.side && style.side !== "inside" ? sided(style.side, edge[style.side], 6 * air, () => []) : style.fill || style.side === "inside" ? (w, h) => [...within(w, h), ...outer(w, h).map((s) => ({ ...s, cost: (s.cost ?? 0) + 12 }))] : outer);
    } else if (kind === "arc") {
      const [r, from, to] = [numbers[0], (numbers[1] * Math.PI) / 180, (numbers[2] * Math.PI) / 180];
      const n = Math.max(4, Math.min(24, Math.ceil(Math.abs(to - from) / 0.26)));
      const arc = Array.from({ length: n + 1 }, (_, i): XY => {
        const t = from + ((to - from) * i) / n;
        return [p[0] + r * sx * Math.cos(t), p[1] - r * sy * Math.sin(t)];
      });
      if (style.fill) put(Layer.Area, { type: "path", close: true, points: flat([p, ...arc]), ...areaOf(style) });
      else put(layer, { type: "path", curve: true, points: flat(arc), ...areaOf(style), ...(style.both ? { ends: ["arrow", "arrow"] as [Head, Head] } : {}) });
      out.lines.push(...joined(arc));
      want(item, 3, around(p, r * sx, r * sy, [0.5, 0.3, 0.7].map((k) => from + (to - from) * k)));
    } else angle(item, points);
  }
  function angle(item: Item, [a, v, b]: XY[]) {
    const { style } = item;
    const [ua, ub] = [unit(v, a), unit(v, b)];
    const legs = Math.min(Math.hypot(a[0] - v[0], a[1] - v[1]), Math.hypot(b[0] - v[0], b[1] - v[1]));
    const cos = ua[0] * ub[0] + ua[1] * ub[1];
    const right = Math.abs(cos) < 2e-3;
    const narrow = Math.acos(Math.max(-1, Math.min(1, cos)));
    // A sharp corner gets its arc further out, where there is room between its sides.
    const r = Math.min(right ? 15 : Math.max(26, Math.min(56, 15 / Math.max(0.1, narrow))), legs * 0.6);
    const usual = right ? "$ink-half" : "$ink";
    const look = { color: inkOf(style, usual), width: widthOf(style, right ? 1 : 2) };
    const across: XY = [ua[0] + ub[0], ua[1] + ub[1]];
    const way = Math.hypot(...across) < 1e-6 ? ([ua[1], -ua[0]] as XY) : unit([0, 0], across);
    if (right) {
      const mark: XY[] = [[v[0] + ua[0] * r, v[1] + ua[1] * r], [v[0] + across[0] * r, v[1] + across[1] * r], [v[0] + ub[0] * r, v[1] + ub[1] * r]];
      put(Layer.Faint, { type: "path", points: flat(mark), ...look });
      out.lines.push(...joined(mark));
    } else {
      const start = Math.atan2(ua[1], ua[0]);
      const turn = Math.atan2(ua[0] * ub[1] - ua[1] * ub[0], cos);
      const arc = Array.from({ length: 7 }, (_, i): XY => [v[0] + r * Math.cos(start + (turn * i) / 6), v[1] + r * Math.sin(start + (turn * i) / 6)]);
      if (style.fill) put(Layer.Area, { type: "path", close: true, points: flat([v, ...arc]), color: softOf(style), width: 1, fill: softOf(style) });
      put(Layer.Line, { type: "path", curve: true, points: flat(arc), ...look });
      out.lines.push(...joined(arc));
      if (style.ticks) for (let i = 0; i < style.ticks; i++) {
        const t = start + turn / 2 + (i - (style.ticks - 1) / 2) * 0.16;
        put(Layer.Line, { type: "path", points: [v[0] + (r - 5) * Math.cos(t), v[1] + (r - 5) * Math.sin(t), v[0] + (r + 5) * Math.cos(t), v[1] + (r + 5) * Math.sin(t)], ...look });
      }
    }
    want(item, 2, (w, h) => [...[4, 14, 28, 44].map((d) => r + d * air).map((d, i) => beside([v[0] + way[0] * d, v[1] + way[1] * d], way, w, h, 0, i * 4)), beside(v, [-way[0], -way[1]], w, h, 8 * air, 14)], 0.92);
  }
  /** A battery, a lamp and so on, in the middle of a wire. */
  function part(item: Item) {
    const [a, b] = item.spots.map((s) => px(s.at));
    const [ux, uy] = unit(a, b);
    const c = lerp(a, b, 0.5);
    const to = (u: number, v: number): XY => [c[0] + ux * u - uy * v, c[1] + uy * u + ux * v];
    const look = { color: inkOf(item.style), width: widthOf(item.style) };
    const stroke = (points: XY[], more: Partial<Extract<Mark, { type: "path" }>> = {}) => put(Layer.Line, { type: "path", points: flat(points), ...look, ...more });
    const half = { battery: 5, resistor: 22, lamp: 14, switch: 18 }[item.kind as "lamp"];
    stroke([a, to(-half, 0)]);
    stroke([to(half, 0), b]);
    if (item.kind === "battery") {
      stroke([to(-5, -17), to(-5, 17)]);
      stroke([to(5, -8), to(5, 8)], { width: 4 });
    } else if (item.kind === "resistor") stroke([to(-22, -9), to(22, -9), to(22, 9), to(-22, 9)], { close: true });
    else if (item.kind === "lamp") {
      put(Layer.Line, { type: "ellipse", x: c[0] - 14, y: c[1] - 14, w: 28, h: 28, ...look });
      stroke([to(-10, -10), to(10, 10)]);
      stroke([to(-10, 10), to(10, -10)]);
    } else {
      stroke([to(-18, 0), item.style.open ? to(13, -17) : to(18, -2)]);
      for (const u of [-18, 18]) put(Layer.Dot, { type: "ellipse", x: to(u, 0)[0] - 3, y: to(u, 0)[1] - 3, w: 6, h: 6, color: look.color, fill: look.color, width: 1 });
    }
    out.lines.push([...a, ...b] as Line);
    const reach = { battery: 19, resistor: 11, lamp: 16, switch: item.style.open ? 19 : 6 }[item.kind as "lamp"];
    out.taken.push({ x: c[0] - reach, y: c[1] - reach, w: 2 * reach, h: 2 * reach });
    want(item, 1, sided(item.style.side, c, reach + 5 * air, alongLine(a, b, middle, reach + 5 * air)));
  }

  const plane = scene.items.find((i) => i.kind === "axes" || i.kind === "numberline")?.kind;
  let view: { x: [number, number]; y: [number, number] } | undefined;
  const faint = { color: "$ink-half", width: 1 };
  /** Numbers on an axis are part of it: other words keep off them. */
  const numberAt = (v: number, x: number, y: number, side: "below" | "left", scale: number) => {
    const text = words(String(Number(v.toPrecision(6))).replace("-", "−"), scale);
    const spot = side === "below" ? { x, y: y + text.h / 2 + 7 } : { x: x - text.w / 2 - 8, y };
    say(text, spot.x, spot.y, "$ink-strong");
    out.taken.push({ x: spot.x - text.w / 2, y: spot.y - text.h / 2, w: text.w, h: text.h });
  };
  function axes(item: Item) {
    const [x0, x1, y0, y1] = item.numbers;
    view = { x: [x0, x1], y: [y0, y1] };
    const [cx, cy] = [Math.min(x1, Math.max(x0, 0)), Math.min(y1, Math.max(y0, 0))];
    const [left, right] = [px([x0, cy]), px([x1, cy])];
    const [bottom, top] = [px([cx, y0]), px([cx, y1])];
    const ends: [Head, Head] = [null, "arrow"];
    const [rx, ty]: [XY, XY] = [[right[0] + 34, right[1]], [top[0], top[1] - 34]];
    put(Layer.Faint, { type: "path", points: [...left, ...rx], ends, ...faint, color: "$ink-strong" }, { type: "path", points: [...bottom, ...ty], ends, ...faint, color: "$ink-strong" });
    out.lines.push([...left, ...rx] as Line, [...bottom, ...ty] as Line);
    const [stepX, stepY] = [stepFor(x1 - x0, Math.max(2, ((x1 - x0) * sx) / look.apart)), stepFor(y1 - y0, Math.max(2, ((y1 - y0) * sy) / (look.apart - 6)))];
    for (let v = Math.ceil(x0 / stepX) * stepX; v <= x1 + 1e-9; v += stepX) {
      if (Math.abs(v - cx) < stepX / 1e3 && y0 < 0) continue;
      const [x, y] = px([v, cy]);
      put(Layer.Faint, { type: "path", points: [x, y - 4, x, y + 4], ...faint });
      numberAt(Math.abs(v) < stepX / 1e6 ? 0 : v, x, y, "below", look.numbers / 100);
    }
    for (let v = Math.ceil(y0 / stepY) * stepY; v <= y1 + 1e-9; v += stepY) {
      if (Math.abs(v - cy) < stepY / 1e3) continue;
      const [x, y] = px([cx, v]);
      put(Layer.Faint, { type: "path", points: [x - 4, y, x + 4, y], ...faint });
      numberAt(Math.abs(v) < stepY / 1e6 ? 0 : v, x, y, "left", look.numbers / 100);
    }
    const [nx, ny] = item.label ? cut(item.label, /,/).map((n) => n.trim()) : ["x", "y"];
    for (const [name, spot, way] of [[nx, rx, "x"], [ny, ty, "y"]] as const) {
      if (!name) continue;
      const text = words(name, 0.9);
      // A long name of the upright axis starts at it, so that it needs no room beside the drawing.
      const p: XY = way === "x" ? (text.w > 40 ? [spot[0] - text.w / 2, spot[1] + text.h / 2 + 28] : [spot[0] + text.w / 2 + 8, spot[1]]) : [Math.max(spot[0], spot[0] + (text.w > 60 ? text.w / 2 - 20 : 0)), spot[1] - text.h / 2 - 5];
      say(text, ...p, "$ink-strong");
      out.taken.push({ x: p[0] - text.w / 2, y: p[1] - text.h / 2, w: text.w, h: text.h });
    }
  }
  function numberline(item: Item) {
    const [from, to] = item.numbers;
    const range = to - from;
    const step = item.numbers[2] ?? stepFor(range, Math.min(range <= 12 && Number.isInteger(range) ? range : 10, (range * sx) / 26));
    const [a, b] = [px([from, 0]), px([to, 0])];
    const [left, right] = [a[0] - 20, b[0] + 20];
    const small = 0.85 * (look.numbers / 72);
    put(Layer.Line, { type: "path", points: [left, 0, right, 0], ends: ["arrow", "arrow"], color: "$ink", width: 2 });
    out.lines.push([left, 0, right, 0]);
    // Every mark, and as many numbers as have room.
    const widest = Math.max(...[from, to].map((v) => words(String(Number(v.toFixed(6))), small).w)) + 9;
    const every = Math.max(1, Math.ceil(widest / (step * sx)));
    // The number 0 is among those written, or else the first.
    const zero = from < 0 && to > 0 ? Math.round(-from / step) % every : 0;
    for (let i = 0; i <= Math.round(range / step + 1e-6); i++) {
      const v = from + i * step;
      if (v > to + 1e-9) break;
      const [x] = px([v, 0]);
      put(Layer.Line, { type: "path", points: [x, -7, x, 7], color: "$ink", width: 1 });
      if (i % every === zero) numberAt(Number(v.toFixed(6)), x, 4, "below", small);
    }
    if (item.label) want(item, 3, (w, h) => [{ x: right + w / 2 + 8, y: 0 }, { x: (left + right) / 2, y: h / 2 + 42, cost: 3 }]);
  }
  function curve(item: Curve) {
    const from = item.from ?? view!.x[0];
    const to = item.to ?? view!.x[1];
    const pieces: XY[][] = [[]];
    const n = 160;
    const values: number[] = [];
    for (let i = 0; i <= n; i++) {
      const x = from + ((to - from) * i) / n;
      const y = item.at(x);
      const inside = Number.isFinite(y) && (!view || (y >= view.y[0] - 1e-9 && y <= view.y[1] + 1e-9));
      if (!inside) pieces.push([]);
      else {
        pieces.at(-1)!.push(px([x, y]));
        values.push(y);
      }
    }
    const style = item.style;
    for (const all of pieces.filter((p) => p.length > 1)) {
      // Few points and a smooth line through them: many make the hand shake.
      const long = all.reduce((t, p, i) => t + (i ? Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) : 0), 0);
      const straight = Math.hypot(all.at(-1)![0] - all[0][0], all.at(-1)![1] - all[0][1]) > long * 0.9999;
      const many = straight ? 1 : Math.max(8, Math.min(40, Math.round(long / 34)));
      const piece = Array.from({ length: many + 1 }, (_, i) => all[Math.round((i * (all.length - 1)) / many)]);
      if (style.fill) {
        const floor = px([0, view ? Math.max(view.y[0], Math.min(view.y[1], 0)) : 0])[1];
        put(Layer.Area, { type: "path", close: true, points: flat([[piece[0][0], floor], ...piece, [piece.at(-1)![0], floor]]), color: softOf(style), width: 1, fill: softOf(style) });
      }
      put(Layer.Line, { type: "path", curve: !straight, points: flat(piece), color: inkOf(style), width: widthOf(style), ...(style.dash ? { dash: style.dash } : {}) });
      out.lines.push(...joined(piece));
    }
    const all = pieces.flat();
    if (all.length < 2) return false;
    want(item, 5, (w, h) =>
      [0.94, 0.84, 0.74, 0.6, 0.45, 0.3, 0.16, 0.05].flatMap((k, i) => {
        const at = Math.round(k * (all.length - 1));
        const [ux, uy] = unit(all[Math.max(0, at - 4)], all[Math.min(all.length - 1, at + 4)]);
        return [beside(all[at], [uy, -ux], w, h, 8 * air, i * 3), beside(all[at], [-uy, ux], w, h, 8 * air, i * 3 + 2)];
      }));
    return true;
  }

  /** The same sides again a little further off, for where lines meet. */
  const further = (spots: Spots, [x, y]: XY): Spots => (w, h) => {
    const near = spots(w, h);
    return [1, 1.35, 1.7].flatMap((k, i) => near.map((s) => ({ x: x + (s.x - x) * k, y: y + (s.y - y) * k, cost: (s.cost ?? 0) + i * 14 })));
  };
  const empty: number[] = [];
  for (const item of scene.items.filter((i) => i.kind === "axes")) axes(item as Item);
  for (const item of scene.items) {
    if (item.kind === "axes") continue;
    if (item.kind === "curve") {
      if (!curve(item)) empty.push(item.line);
      continue;
    }
    if (item.kind === "line" || item.kind === "arrow") lineOf(item);
    else if (item.kind === "numberline") numberline(item);
    else if (["battery", "resistor", "lamp", "switch"].includes(item.kind)) part(item);
    else if (item.kind === "dot" || item.kind === "text" || item.kind === "label") {
      const [x, y] = px(item.spots[0].at);
      if (item.kind === "label") out.callouts.push({ at: [x, y], text: words(item.label!, 0.92, size.wrap), color: wordsOf(item.style) });
      else if (item.kind === "text") want(item, 0, () => [[0, 0], [0, -8], [0, 8], [10, 0], [-10, 0], [20, 0], [-20, 0], [0, -20], [0, 20], [32, 0], [-32, 0]].map(([dx, dy], i) => ({ x: x + dx, y: y + dy, cost: i * 6 })));
      else {
        // A place named where it is defined has no dot.
        const bare = item.style.weight === "thin" && !item.style.open;
        if (!bare) {
          const r = item.style.weight === "thick" ? look.dot + 1.5 : look.dot;
          const color = inkOf(item.style);
          put(Layer.Dot, { type: "ellipse", x: x - r, y: y - r, w: 2 * r, h: 2 * r, color, fill: item.style.open ? "$surface" : color, width: item.style.open ? 2 : 1 });
          out.dots.push({ x, y, r: r + 1 });
        }
        want(item, 1, sided(item.style.side, [x, y], (bare ? 5 : 10) * air, plane === "numberline" ? (w, h) => [beside([x, y], [0, -1], w, h, 12 * air), beside([x, y], [0, -1], w, h, 30 * air, 8)] : further(dotSpots({ spot: { x, y }, dot: !bare }, middleBy([x, y]), air), [x, y])));
      }
    } else shape(item);
  }
  return { ...out, middle, empty };
}
const boxSize = (b: Box, size: Size) => {
  const text = typeset(b.label, size.text * 0.95, size.wrap);
  return b.oval ? { text, w: Math.max(58, text.w * 1.3 + 22), h: Math.max(44, text.h * 1.4 + 14) } : { text, w: Math.max(54, text.w + 28), h: Math.max(40, text.h + 20) };
};

type Say = (c: Laying["callouts"][number], x: number, y: number, from: XY) => void;
/** Names in a column on either side, level with what they name. */
function columns(callouts: Laying["callouts"], [left, top, right, bottom]: number[], _: Size, say: Say) {
  const sorted = [...callouts].sort((a, b) => a.at[0] - b.at[0]);
  const half = Math.ceil(sorted.length / 2);
  const split = Math.max(sorted.length - half, Math.min(half, sorted.filter((c) => c.at[0] < (left + right) / 2).length));
  [sorted.slice(0, split), sorted.slice(split)].forEach((col, side) => {
    col.sort((a, b) => a.at[1] - b.at[1]);
    const ys: number[] = [];
    col.forEach((c, i) => ys.push(Math.max(c.at[1] + (c.at[1] < (top + bottom) / 2 ? -10 : 10), i ? ys[i - 1] + (col[i - 1].text.h + c.text.h) / 2 + 12 : -Infinity)));
    // Pushed down by those above, the column moves back up as a whole.
    const over = Math.max(0, (ys.at(-1) ?? 0) - Math.max(bottom - 8, (col.at(-1)?.at[1] ?? 0) + 10));
    col.forEach((c, i) => say(c, side ? right + 22 + c.text.w / 2 : left - 22 - c.text.w / 2, ys[i] - over, [side ? right + 17 : left - 17, ys[i] - over]));
  });
}
/** On a phone the drawing gets the whole width, and the names go in rows above and below it. */
function rows(callouts: Laying["callouts"], [left, top, right, bottom]: number[], size: Size, say: Say) {
  const sorted = [...callouts].sort((a, b) => a.at[1] - b.at[1]);
  const half = Math.ceil(sorted.length / 2);
  [sorted.slice(0, half), sorted.slice(half)].forEach((some, side) => {
    some.sort((a, b) => a.at[0] - b.at[0]);
    const room = Math.max(size.width - 2 * PAD, right - left);
    const lines: (typeof some)[] = [[]];
    for (const c of some) {
      if (lines.at(-1)!.reduce((t, o) => t + o.text.w + 16, c.text.w) > room) lines.push([]);
      lines.at(-1)!.push(c);
    }
    let y = side ? bottom + 26 : top - 26;
    for (const line of side ? lines : lines.reverse()) {
      const high = Math.max(0, ...line.map((c) => c.text.h));
      const from = (left + right - room) / 2;
      const xs: number[] = [];
      line.forEach((c, i) => xs.push(Math.max(from + c.text.w / 2, c.at[0], i ? xs[i - 1] + (line[i - 1].text.w + c.text.w) / 2 + 16 : -Infinity)));
      // From the right edge back, where they ran over it.
      for (let i = xs.length - 1, most = from + room; i >= 0; i--) {
        xs[i] = Math.min(xs[i], most - line[i].text.w / 2);
        most = xs[i] - line[i].text.w / 2 - 16;
      }
      line.forEach((c, i) => say(c, xs[i], y + ((side ? 1 : -1) * high) / 2, [xs[i], side ? y - 3 : y + 3]));
      y += (side ? 1 : -1) * (high + 12);
    }
  });
}

/** Marks and words at one scale, and the words that found no room. */
function draw(scene: Scene, size: Size, sx: number, sy: number) {
  const laying = at(scene, size, sx, sy);
  const crowded: string[] = [];
  const marks = laying.marks.map((m, i) => ({ ...m, i }));
  const bare = marks.map((m) => extentOf(m.mark));
  const edge = [0, 1, 2, 3].map((k) => (k < 2 ? Math.min : Math.max)(...bare.map((e) => e[k]), ...laying.callouts.map((c) => c.at[k % 2]))) as [number, number, number, number];
  const put = (mark: Mark, layer = Layer.Words) => marks.push({ layer, mark, i: marks.length });

  // Placed on a sheet with room all round: the frame follows from where they end up.
  const ROOM = 400;
  const [ox, oy] = [ROOM - edge[0], ROOM - edge[1]];
  const sheet = { width: edge[2] - edge[0] + 2 * ROOM, height: edge[3] - edge[1] + 2 * ROOM };
  const wanted = laying.wanted.map((w, i) => ({ ...w, key: String(i), w: w.text.w + 4, h: w.text.h })).sort((a, b) => a.order - b.order);
  const found = placeLabels(
    wanted.map(({ key, w, h, spots }) => ({ key, w, h, spots: spots(w, h).map((s) => ({ ...s, x: s.x + ox, y: s.y + oy })) })),
    laying.lines.map(([a, b, c, d]): Line => [a + ox, b + oy, c + ox, d + oy]),
    laying.dots.map((d) => ({ ...d, x: d.x + ox, y: d.y + oy })),
    sheet,
    undefined,
    laying.taken.map((r) => ({ ...r, x: r.x + ox, y: r.y + oy })),
  );
  const words = [...laying.words];
  const lines = [...laying.lines];
  const boxes: Rect[] = [];
  for (const w of wanted) {
    const spot = found.get(w.key);
    if (!spot) {
      crowded.push(w.text.plain);
      continue;
    }
    const [x, y] = [spot.x - ox, spot.y - oy];
    for (const m of wordMarks(w.text, x, y, w.color)) put(m);
    words.push(wordAt(w.text, x, y));
    boxes.push({ x: x - w.w / 2, y: y - w.h / 2, w: w.w, h: w.h });
  }

  if (laying.callouts.length) {
    // Free of the drawing and of the labels already placed.
    const all = [edge[0], edge[1], edge[2], edge[3]];
    for (const b of boxes) [all[0], all[1], all[2], all[3]] = [Math.min(all[0], b.x), Math.min(all[1], b.y), Math.max(all[2], b.x + b.w), Math.max(all[3], b.y + b.h)];
    const say = (c: (typeof laying.callouts)[number], x: number, y: number, from: XY) => {
      const color = c.color === "$ink" ? "$ink-strong" : c.color;
      put({ type: "path", points: [...from, ...c.at], color, width: 1 });
      put({ type: "ellipse", x: c.at[0] - 2.5, y: c.at[1] - 2.5, w: 5, h: 5, color, fill: color, width: 1 });
      for (const m of wordMarks(c.text, x, y, c.color)) put(m);
      words.push(wordAt(c.text, x, y));
      lines.push([...from, ...c.at]);
    };
    (size.beside ? columns : rows)(laying.callouts, all, size, say);
  }
  marks.sort((a, b) => a.layer - b.layer || a.i - b.i);
  const [left, top] = cornerOf(marks.map((m) => extentOf(m.mark)));
  const placed: Placed = {
    words: words.map((w) => ({ ...w, x: w.x - left, y: w.y - top })),
    lines: lines.map(([a, b, c, d]): Line => [a - left, b - top, c - left, d - top]),
    dots: laying.dots.map((d) => ({ ...d, x: d.x - left, y: d.y - top })),
  };
  return { picture: framed(marks.map((m) => m.mark)), crowded, empty: laying.empty, placed };
}

const ROUND = ["circle", "arc", "angle", "ellipse", "polygon"];
export type LaidOut = { picture: Picture; crowded: string[]; /** Lines whose curve is out of view. */ empty: number[]; placed: Placed };
/** The biggest it can be in the room there is, words and all. */
export function layOut(scene: Scene, size: Size, turned = false): LaidOut {
  const places: XY[] = [];
  for (const i of scene.items) {
    if (i.kind === "curve") {
      if (i.from !== undefined) for (let k = 0; k <= 20; k++) {
        const x = i.from + ((i.to! - i.from) * k) / 20;
        if (Number.isFinite(i.at(x))) places.push([x, i.at(x)]);
      }
      continue;
    }
    if (i.kind === "axes") places.push([i.numbers[0], i.numbers[2]], [i.numbers[1], i.numbers[3]]);
    if (i.kind === "numberline") places.push([i.numbers[0], 0], [i.numbers[1], 0]);
    for (const { at: [x, y] } of i.spots) {
      const [rx, ry] = i.kind === "circle" || i.kind === "arc" ? [i.numbers[0], i.numbers[0]] : i.kind === "ellipse" ? i.numbers : [0, 0];
      places.push([x - rx, y - ry], [x + rx, y + ry]);
    }
  }
  for (const b of scene.boxes) places.push(b.at);
  const span = (k: 0 | 1) => Math.max(...places.map((p) => p[k])) - Math.min(...places.map((p) => p[k]));
  const [w, h] = [span(0), span(1)];
  const plane = scene.items.some((i) => i.kind === "axes");
  // Boxes alone aren't to scale: each way gets the room it needs. Nor is a graph.
  const loose = scene.boxes.length > 0 && scene.items.every((i) => i.kind !== "curve" && (["text", "label"].includes(i.kind) || (["line", "arrow"].includes(i.kind) && i.spots.every((s) => s.box))));
  const free = loose || (plane && !scene.items.some((i) => ROUND.includes(i.kind) && !(i.kind === "polygon" && Math.max(w / h, h / w) > size.look.stretch)));
  const [needX, needY] = needs(scene, size);

  if (loose) {
    // A little more than it needs where there is width for it.
    const across = draw(scene, size, w ? Math.max(needX, Math.min((size.width - 120) / w, needX * 1.15 || Infinity)) : 1, h ? needY || size.height / h : 1);
    if (across.picture.w <= (size.beside ? 720 : size.width) || turned || scene.items.some((i) => (i as Item).style.side)) return across;
    // Too wide for a phone, so what went to the right goes down.
    const turn = ([x, y]: XY): XY => [-y, -x];
    const down = layOut({ items: scene.items.map((i) => (i.kind === "curve" ? i : { ...i, spots: i.spots.map((s) => ({ ...s, at: turn(s.at) })) })), boxes: scene.boxes.map((b) => ({ ...b, at: turn(b.at) })) }, size, true);
    return down.picture.w < across.picture.w * 0.85 ? down : across;
  }
  let [sx, sy] = [w ? size.width / w : Infinity, h ? size.height / h : Infinity];
  if (!free) sx = sy = Math.min(sx, sy);
  if (!Number.isFinite(sx)) sx = Number.isFinite(sy) ? sy : 60;
  if (!Number.isFinite(sy)) sy = sx;
  let best = draw(scene, size, sx, sy);
  // A single point has no scale to find.
  for (let turn = 0; turn < 7 && (w || h); turn++) {
    const { picture: p } = best;
    // What stays the same size, words above all, is not made smaller by the scale.
    const [fx, fy] = [(size.width - (p.w - w * sx)) / (w * sx || 1), (size.height - (p.h - h * sy)) / (h * sy || 1)];
    const [kx, ky] = [w ? fx : Infinity, h ? fy : Infinity];
    let [nx, ny] = free ? [sx * (w ? kx : 1), sy * (h ? ky : 1)] : [sx * Math.min(kx, ky), sx * Math.min(kx, ky)];
    [nx, ny] = [Math.max(nx, needX, (40 / (w || 1)) * +!!w), Math.max(ny, needY, free && h ? 40 / h : 0)];
    if (!free) nx = ny = Math.max(nx, ny);
    if (Math.abs(nx / sx - 1) < 0.01 && Math.abs(ny / sy - 1) < 0.01) break;
    [sx, sy] = [nx, ny];
    best = draw(scene, size, sx, sy);
  }
  return best;
}
/** The least scale at which boxes are clear of each other, with room for the arrows between them. */
function needs(scene: Scene, size: Size): [number, number] {
  const boxes = scene.boxes.map((b) => ({ ...b, ...boxSize(b, size) }));
  let [x, y] = [0, 0];
  const between = (a: Box, b: Box) =>
    scene.items.filter((i): i is Item => (i.kind === "arrow" || i.kind === "line") && i.spots.some((s) => s.box === a.name) && i.spots.some((s) => s.box === b.name));
  for (let turn = 0; turn < 3; turn++)
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1)) {
        const [dx, dy] = [Math.abs(a.at[0] - b.at[0]), Math.abs(a.at[1] - b.at[1])];
        const [hw, hh] = [(a.w + b.w) / 2, (a.h + b.h) / 2];
        const linked = between(a, b);
        const label = Math.max(0, ...linked.map((l) => (l.label ? typeset(l.label, size.text, size.wrap * 1.6).w : 0)));
        const across = linked.length ? Math.max(size.wrap * 0.4, label + 26) : 22;
        const down = linked.length ? (label ? 58 : 44) : 18;
        // One above the other, or side by side: whichever they are nearer to.
        const room = linked.length ? 46 : 14;
        const clear = dy * y >= hh + room || dx * x >= hw + room;
        if (dy < 1e-9 || (dx > 1e-9 && !clear && dx / hw >= dy / hh)) x = Math.max(x, dx ? (hw + (dy < 1e-9 ? across : room + 1)) / dx : 0);
        else if (dx < 1e-9 || !clear) y = Math.max(y, (hh + (dx < 1e-9 ? down : room + 1)) / dy);
      }
  return [x, y];
}
