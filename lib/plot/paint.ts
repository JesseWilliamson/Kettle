// Paints the flat plot on a canvas: the live one, and the one of the picture.
// The colours are asked for by name (lib/draw/palette.ts). For a picture that is
// sent, every pixel has to be a share of one colour over white, so shades are
// made by letting the paper through.
import { paint } from "@/lib/draw/palette";
import { end, start, type Path, type View } from "./curves";
import type { Built, Drawn } from "./engine";
import { asDrawn } from "./folders";
import { axisStep, marks, type Marks } from "./numbers";
import type { Reading } from "./sheet";
import { pictureOf } from "./pictures";
import { SHADE, WIDTHS, type Look, type Plot, type Row, type Settings } from "./state";
import { across, down, logsOf, viewOf, type Shown, type Sides } from "./view";

export type Layer = { row: string; look: Look; /** What is written at it: one text, or one for each of its points. */ words?: string | string[]; shape: Drawn; /** What it was drawn for. */ view: View; /** Of each of its points, where they differ. */ colors?: string[]; /** Of a picture. */ src?: string };
export type Scene = {
  shown: Shown;
  /** What covers the canvas: numbers and names stay clear of it. */
  covered: Sides;
  settings: Settings;
  layers: readonly Layer[];
  /** The row that stands out. */
  lead?: string;
  /** Points of the lead worth knowing. */
  spots?: readonly { x: number; y: number }[];
  /** Those that are read off, in the colour of their row. */
  marks?: readonly { x: number; y: number; color: string }[];
  /** Rows whose point can be dragged, and columns of tables, as "row column". */
  loose?: ReadonlySet<string>;
  /** The one of them that is under the pointer or in hand. */
  held?: { row: string; column?: number; n: number };
  /** The picture in hand has an edge. */
  edged?: boolean;
};

export const FONT = '"Inter Variable", Inter, system-ui, sans-serif';
const TURN = 2 * Math.PI;

/** The look of one thing drawn: that of its row, or of its column in a table. */
export const lookOf = (row: Row, shape: { column?: number }): Look | undefined => (row.kind === "maths" ? row : row.kind === "table" ? row.columns[shape.column ?? 1] : row.kind === "picture" ? { color: "$ink", opacity: row.opacity, hidden: row.hidden } : undefined);
/** The same in the colours that its formula for them gives: one for all of it, or one for each curve or point. */
function tinted(look: Look, shape: { as: string; column?: number; n?: number }, reading?: Reading): { look: Look; colors?: string[] } {
  const tints = reading?.tints?.[shape.column ?? 0];
  if (!tints?.length || !look.tint) return { look };
  const of = (i: number) => "$" + tints[i % tints.length];
  return { look: { ...look, color: of(shape.n ?? 0) }, ...(shape.as === "points" && shape.n === undefined && tints.length > 1 ? { colors: tints.map((_, i) => of(i)) } : {}) };
}
/** What is written at it, with what stands in braces worked out. */
export const wordsOf = (look: Look, shape: { column?: number }, reading?: Reading) => reading?.labels?.[shape.column ?? 0] ?? look.label;
/** What to paint, those at the top of the list last. */
export const layersOf = (plot: Pick<Plot, "rows">, made: (id: string) => { drawn: readonly Drawn[]; view: View } | undefined, readings: Record<string, Reading> = {}): Layer[] =>
  asDrawn(plot.rows).flatMap((row) => {
    const { drawn, view } = made(row.id) ?? {};
    return (drawn ?? []).flatMap((shape) => {
      const own = lookOf(row, shape);
      if (!own || own.hidden) return [];
      return [{ row: row.id, ...tinted(own, shape, readings[row.id]), words: wordsOf(own, shape, readings[row.id]), shape, view: view!, ...(row.kind === "picture" ? { src: row.src } : {}) }];
    });
  });

/** The same for the box in 3D. */
/** What is filled is seen through, or it would look like its surface alone. */
export const FILLED = 0.5;
export const thingsOf = <X>(plot: Pick<Plot, "rows">, made: (id: string) => { built: readonly Built[]; box: X } | undefined, readings: Record<string, Reading>) =>
  asDrawn(plot.rows).flatMap((row) => {
    const { built, box } = made(row.id) ?? {};
    return (built ?? []).flatMap((built) => {
      const own = lookOf(row, built);
      if (!own || own.hidden) return [];
      const { look, colors } = tinted(own, built, readings[row.id]);
      const words = wordsOf(own, built, readings[row.id]);
      const thing = { row: row.id, look: built.as === "mesh" && built.filled ? { ...look, opacity: look.opacity ?? FILLED } : look, words, built, box: box! };
      return colors && built.as === "points" ? apart(built, colors).map((p) => ({ ...thing, look: { ...look, color: p.color }, built: p.built, words: typeof words === "string" || !words ? words : p.from.map((i) => words[i]) })) : [thing];
    });
  });

type Points = Built & { as: "points" };
type Part = { color: string; built: Points; from: number[] };
const parted = new WeakMap<Points, { key: string; parts: Part[] }>();
/** Points by their colour: each colour is drawn as a thing of its own. The same ones as long as nothing changes. */
function apart(built: Points, colors: string[]): Part[] {
  const key = colors.join();
  const known = parted.get(built);
  if (known?.key === key) return known.parts;
  const by = new Map<string, number[]>();
  for (let i = 0; i < built.at.length / 3; i++) {
    const color = colors[i % colors.length];
    by.set(color, [...(by.get(color) ?? []), i]);
  }
  const parts = [...by].map(([color, from]) => ({ color, from, built: { ...built, at: Float32Array.from(from.flatMap((i) => [...built.at.subarray(3 * i, 3 * i + 3)])) } }));
  parted.set(built, { key, parts });
  return parts;
}

// A line is turned into the canvas's own kind of path once, in the pixels of the
// view it was made for, and only moved after that.
type Ready = { line: Path2D; area?: Path2D };
const ready = new WeakMap<Drawn, Ready>();
function trace(shape: Drawn & { path: Path }, view: View): Ready {
  let made = ready.get(shape);
  if (made) return made;
  const { path } = shape;
  const X = (i: number) => (path.at[2 * i] - view.x[0]) / view.px;
  const Y = (i: number) => (view.y[1] - path.at[2 * i + 1]) / view.py;
  const line = new Path2D();
  for (let k = 0; k < path.starts.length; k++) {
    const [from, to] = [start(path, k), end(path, k)];
    line.moveTo(X(from), Y(from));
    for (let i = from + 1; i < to; i++) line.lineTo(X(i), Y(i));
  }
  made = { line };
  const side = shape.as === "line" ? shape.shade : undefined;
  if (side) {
    const [w, h] = [(view.x[1] - view.x[0]) / view.px, (view.y[1] - view.y[0]) / view.py];
    const area = (made.area = new Path2D());
    // The axis, or out of sight on the side that is shaded.
    const to = side === "axis" ? view.y[1] / view.py : side === "up" ? -h : side === "down" ? 2 * h : side === "left" ? -w : 2 * w;
    const upright = side === "left" || side === "right";
    for (let k = 0; k < path.starts.length; k++) {
      const [from, last] = [start(path, k), end(path, k) - 1];
      upright ? area.moveTo(to, Y(from)) : area.moveTo(X(from), to);
      for (let i = from; i <= last; i++) area.lineTo(X(i), Y(i));
      upright ? area.lineTo(to, Y(last)) : area.lineTo(X(last), to);
      area.closePath();
    }
  }
  ready.set(shape, made);
  return made;
}
function moved(path: Path2D, view: View, s: Shown) {
  const by = new DOMMatrix([view.px / s.px, 0, 0, view.py / s.py, (view.x[0] - s.left) / s.px, (s.top - view.y[1]) / s.py]);
  const next = new Path2D();
  next.addPath(path, by);
  return next;
}

/** Where it is on the canvas: its left upper corner, and how wide and high it is. */
function onScreen(s: Shown, [[x0, y0], [x1, y1]]: number[][]): [number, number, number, number] {
  return [across(s, x0), down(s, y1), across(s, x1) - across(s, x0), down(s, y0) - down(s, y1)];
}
/** Whether a place on the canvas is in what is filled or closed. */
export function holds(c: CanvasRenderingContext2D, { shape, view, look }: Layer, s: Shown, X: number, Y: number): boolean {
  if (shape.as === "picture") {
    const [x, y, w, h] = onScreen(s, shape.at);
    return X >= x && X <= x + w && Y >= y && Y <= y + h;
  }
  if (look.hollow || (shape.as !== "inside" && !(shape.as === "lines" && shape.closed))) return false;
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  const inside = c.isPointInPath(moved(trace(shape, view).line, view, s), X, Y, "evenodd");
  c.restore();
  return inside;
}

export const widthOf = (look: Look) => WIDTHS[look.width ?? 1];
export const radiusOf = (look: Look) => [3.25, 4.5, 6.5][look.width ?? 1];
const dashes = (line: Look["line"], w: number) => (line === "dashed" ? [w * 2 + 5, w * 1.5 + 4] : line === "dotted" ? [0.01, w * 1.6 + 2.5] : []);

export function paintPlot(c: CanvasRenderingContext2D, scene: Scene) {
  const { shown: s, layers, lead, settings, spots = [], marks = [], loose, held: taken } = scene;
  c.fillStyle = paint("$surface");
  c.fillRect(0, 0, s.w, s.h);
  c.lineCap = "butt";
  c.lineJoin = "round";
  grid(c, scene);
  for (const { shape, src, look } of [...layers].reverse()) {
    if (shape.as !== "picture" || !src) continue;
    const image = pictureOf(src);
    const [X, Y, w, h] = onScreen(s, shape.at);
    if (!image || ![X, Y, w, h].every(Number.isFinite)) continue;
    c.globalAlpha = look.opacity ?? 1;
    c.drawImage(image, X, Y, w, h);
  }
  c.globalAlpha = 1;

  // All that is shaded lies under all lines.
  for (const { shape, look, view } of layers) {
    if (look.hollow) continue;
    c.fillStyle = paint(look.color);
    c.globalAlpha = look.fill ?? SHADE;
    if (shape.as === "inside") c.fill(moved(trace(shape, view).line, view, s), "evenodd");
    else if (shape.as === "line" && shape.shade) c.fill(moved(trace(shape, view).area!, view, s));
    else if (shape.as === "lines" && shape.closed) c.fill(moved(trace(shape, view).line, view, s), "evenodd");
  }
  c.globalAlpha = 1;
  const held = scene.edged && layers.find((l) => l.row === lead && l.shape.as === "picture");
  if (held && held.shape.as === "picture") {
    c.strokeStyle = paint("$accent");
    c.lineWidth = 1.5;
    c.strokeRect(...onScreen(s, held.shape.at));
  }
  if (settings.numbers) numbers(c, scene);
  const stroke = ({ shape, look, view, row }: Layer) => {
    if (shape.as !== "line" && shape.as !== "lines") return;
    const line = moved(trace(shape, view).line, view, s);
    const width = widthOf(look);
    c.strokeStyle = paint(look.color);
    c.lineCap = "round";
    if (row === lead) {
      c.globalAlpha = 0.2;
      c.lineWidth = width + 7;
      c.stroke(line);
    }
    c.globalAlpha = look.opacity ?? 1;
    c.lineWidth = width;
    c.setLineDash(dashes(shape.as === "line" && shape.dashed ? "dashed" : look.line, width));
    c.stroke(line);
    c.setLineDash([]);
    if (shape.as === "lines" && shape.arrow) arrow(c, s, shape.path, width);
    c.globalAlpha = 1;
    c.lineCap = "butt";
  };
  // Those further up in the list lie on top, and the one in hand on all.
  const order = [...layers].reverse();
  const last = lead === undefined ? order : [...order.filter((l) => l.row !== lead), ...order.filter((l) => l.row === lead)];
  last.forEach(stroke);
  c.lineCap = "round";
  for (const { shape, look, row, colors } of last) if (shape.as === "points") for (const [i, [x, y]] of shape.at.entries()) point(c, across(s, x), down(s, y), colors ? { ...look, color: colors[i % colors.length] } : look, { halo: row === lead || loose?.has(row) || loose?.has(`${row} ${shape.column}`), held: taken?.row === row && taken.column === shape.column && taken.n === i });
  c.globalAlpha = 1;
  for (const { x, y } of spots) {
    c.beginPath();
    c.arc(across(s, x), down(s, y), 3.5, 0, TURN);
    c.fillStyle = paint("$ink-half");
    c.strokeStyle = paint("$surface");
    c.lineWidth = 3;
    c.stroke();
    c.fill();
  }
  for (const { x, y, color } of marks) {
    c.beginPath();
    c.arc(across(s, x), down(s, y), 5, 0, TURN);
    c.lineWidth = 4;
    c.strokeStyle = paint("$surface");
    c.stroke();
    c.fillStyle = paint(color);
    c.fill();
  }
  // Of a row with many curves the first has its name, unless each has one of its own.
  const lines = new Map<string, number>();
  for (const layer of layers) {
    if (!layer.words?.length || layer.shape.as === "inside" || layer.shape.as === "picture") continue;
    const of = `${layer.row} ${layer.shape.column ?? ""}`;
    const k = lines.get(of) ?? 0;
    if (layer.shape.as !== "points") lines.set(of, k + 1);
    label(c, scene, layer, k);
  }
  names(c, scene);
}

function point(c: CanvasRenderingContext2D, X: number, Y: number, look: Look, { halo, held }: { halo?: boolean; held?: boolean }) {
  const r = radiusOf(look);
  c.fillStyle = paint(look.color);
  if (halo || held) {
    // As wide as it can be taken from. Under the pointer all of it is the point, so that it is seen before it is pressed.
    c.globalAlpha = held ? (look.opacity ?? 1) : 0.22;
    c.beginPath();
    c.arc(X, Y, r + 7.5, 0, TURN);
    c.fill();
    if (held && look.dot !== "cross" && look.dot !== "open") return;
  }
  c.globalAlpha = look.opacity ?? 1;
  // A cross and a ring are seen on it as on paper.
  c.strokeStyle = paint(held ? "$surface" : look.color);
  c.beginPath();
  if (look.dot === "cross") {
    const a = r * 0.95;
    c.moveTo(X - a, Y - a);
    c.lineTo(X + a, Y + a);
    c.moveTo(X + a, Y - a);
    c.lineTo(X - a, Y + a);
    c.lineWidth = Math.max(1.75, r * 0.45);
    return c.stroke();
  }
  c.arc(X, Y, look.dot === "open" ? r - 0.25 : r, 0, TURN);
  if (look.dot === "open") c.fillStyle = paint("$surface");
  c.fill();
  if (look.dot !== "open") return;
  c.lineWidth = 2;
  c.stroke();
}
function arrow(c: CanvasRenderingContext2D, s: Shown, { at }: Path, width: number) {
  const [x0, y0, x1, y1] = [across(s, at[0]), down(s, at[1]), across(s, at[2]), down(s, at[3])];
  const long = Math.hypot(x1 - x0, y1 - y0);
  if (!(long > 1)) return;
  const turn = Math.atan2(y1 - y0, x1 - x0);
  const size = Math.min(long * 0.6, 7 + width * 2);
  c.beginPath();
  for (const side of [-1, 1]) {
    c.moveTo(x1, y1);
    c.lineTo(x1 - size * Math.cos(turn + side * 0.46), y1 - size * Math.sin(turn + side * 0.46));
  }
  c.stroke();
}

/** Words on the plot, with some paper round them to be read over a line. */
function words(c: CanvasRenderingContext2D, text: string, X: number, Y: number, color: string) {
  c.lineJoin = "round";
  c.lineWidth = 4;
  c.strokeStyle = paint("$surface");
  c.strokeText(text, X, Y);
  c.fillStyle = color;
  c.fillText(text, X, Y);
}
/** Beside its point, or at a place on its line that can be seen. */
function label(c: CanvasRenderingContext2D, { shown: s, covered }: Scene, { shape, look, words: said, colors }: Layer, k: number) {
  c.font = `550 13px ${FONT}`;
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  const color = paint(look.color);
  const inside = (X: number, Y: number) => X > covered.left + 8 && X < s.w - covered.right - 8 && Y > covered.top + 8 && Y < s.h - covered.bottom - 8;
  if (shape.as === "points") {
    let left = 50;
    shape.at.forEach(([x, y], i) => {
      const text = typeof said === "string" ? said : said?.[i];
      if (text && inside(across(s, x), down(s, y)) && left-- > 0) words(c, text, across(s, x) + radiusOf(look) + 5, down(s, y) - radiusOf(look) - 2, colors ? paint(colors[i % colors.length]) : color);
    });
    return;
  }
  const text = typeof said === "string" ? !k && said : said?.[k];
  if (shape.as === "inside" || shape.as === "picture" || !text) return;
  const { at } = shape.path;
  const seen: number[] = [];
  for (let i = 0; i < at.length; i += 2) if (inside(across(s, at[i]), down(s, at[i + 1]))) seen.push(i);
  if (!seen.length) return;
  const i = seen[Math.floor(seen.length * 0.72)];
  const [X, Y] = [across(s, at[i]), down(s, at[i + 1])];
  const wide = c.measureText(text).width;
  words(c, text, Math.max(covered.left + 8, Math.min(X + 8, s.w - covered.right - wide - 8)), Math.max(covered.top + 18, Y - 9), color);
}

// The paper ---------------------------------------------------------------------
/** Between lines with a number, in pixels. */
const APART = 74;
/** The lines and numbers along both axes. The same squares on both, unless one is stretched. */
function paper(s: Shown, { axis }: Settings): { x: Marks; y: Marks } {
  const view = viewOf(s);
  return { x: marks(view.x, s.px * APART, axis?.x), y: marks(view.y, (Math.abs(s.py / s.px - 1) < 1e-9 ? s.px : s.py) * APART, axis?.y) };
}
/** Between two pixels a line is blurred. */
const crisp = (v: number, scale: number) => (Math.round(v * scale) + 0.5) / scale;

function grid(c: CanvasRenderingContext2D, { shown: s, settings }: Scene) {
  const scale = c.getTransform().a || 1;
  const all = paper(s, settings);
  const logs = logsOf(settings);
  const lines = (kind: "x" | "y", places: readonly number[], color: string) => {
    c.beginPath();
    for (const place of places) {
      const at = crisp(kind === "x" ? across(s, place) : down(s, place), scale);
      if (kind === "x") c.moveTo(at, 0), c.lineTo(at, s.h);
      else c.moveTo(0, at), c.lineTo(s.w, at);
    }
    c.strokeStyle = paint(color);
    c.stroke();
  };
  c.lineWidth = 1 / scale;
  // Circles have no middle on axes of powers.
  const square = settings.grid === "square" || (settings.grid === "polar" && (logs.x || logs.y));
  if (square) {
    for (const kind of ["x", "y"] as const) lines(kind, all[kind].fine, "$grid");
    for (const kind of ["x", "y"] as const) lines(kind, all[kind].bold, "$grid-bold");
  } else if (settings.grid === "polar") rounds(c, s, axisStep(s.px * APART, settings.axis?.x));
  if (!settings.axes) return;
  c.lineWidth = Math.max(1, Math.round(1.25 * scale)) / scale;
  c.strokeStyle = paint("$ink-half");
  c.beginPath();
  const [X, Y] = [crisp(across(s, 0), scale), crisp(down(s, 0), scale)];
  if (!logs.x) {
    c.moveTo(X, 0);
    c.lineTo(X, s.h);
  }
  if (!logs.y) {
    c.moveTo(0, Y);
    c.lineTo(s.w, Y);
  }
  c.stroke();
}
/** Circles about the middle, and rays every 15°. */
function rounds(c: CanvasRenderingContext2D, s: Shown, { step, minor }: { step: number; minor: number }) {
  const [X, Y] = [across(s, 0), down(s, 0)];
  const far = Math.max(...[0, s.w].flatMap((x) => [0, s.h].map((y) => Math.hypot(x - X, y - Y))));
  const near = X >= 0 && X <= s.w && Y >= 0 && Y <= s.h ? 0 : Math.hypot(Math.max(-X, X - s.w, 0), Math.max(-Y, Y - s.h, 0));
  for (const [by, color] of [[step / minor, "$grid"], [step, "$grid-bold"]] as const) {
    c.beginPath();
    for (let k = Math.max(1, Math.floor(near / (by / s.px))); k * by <= far * s.px; k++) {
      if (by < step && k % minor === 0) continue;
      c.moveTo(X + (k * by) / s.px, Y);
      c.ellipse(X, Y, (k * by) / s.px, (k * by) / s.py, 0, 0, TURN);
    }
    c.strokeStyle = paint(color);
    c.stroke();
  }
  for (const bold of [false, true]) {
    c.beginPath();
    for (let k = 0; k < 24; k++) {
      if ((k % 2 === 0) !== bold) continue;
      const a = (k * TURN) / 24;
      c.moveTo(X + (Math.cos(a) * step) / s.px / 2, Y - (Math.sin(a) * step) / s.py / 2);
      c.lineTo(X + Math.cos(a) * far * 1.5, Y - Math.sin(a) * far * 1.5 * (s.px / s.py));
    }
    c.strokeStyle = paint(bold ? "$grid-bold" : "$grid");
    c.stroke();
  }
}

/** Every number, or every second, fifth or tenth, so that they have room and stay evenly spaced. */
function roomy(named: Marks["named"], room: number, at: (u: number) => number): Marks["named"] {
  if (named.length < 2) return named;
  const apart = Math.min(...named.slice(1).map((m, i) => (m.n === named[i].n ? Infinity : Math.abs(at(m.at) - at(named[i].at)) / (m.n - named[i].n))));
  const every = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((n) => n * apart >= room) ?? 1000;
  return named.filter((m) => !(m.n % every));
}

function numbers(c: CanvasRenderingContext2D, { shown: s, covered, settings }: Scene) {
  const all = paper(s, settings);
  const logs = logsOf(settings);
  c.font = `500 11.5px ${FONT}`;
  const color = paint("$ink-strong");
  const [low, high] = [covered.top + 6, s.h - covered.bottom - 6];
  const [left, right] = [covered.left + 6, s.w - covered.right - 6];
  // Beside the axis, or at the edge it has gone past. Those of powers are always at the edge.
  const X = logs.x ? -Infinity : across(s, 0);
  const Y = logs.y ? Infinity : down(s, 0);
  c.textBaseline = "top";
  c.textAlign = "center";
  const under = Math.min(high - 14, Math.max(low, Y + 6));
  const wide = (text: string) => c.measureText(text).width;
  const widest = Math.max(0, ...all.x.named.map((m) => wide(m.text)));
  for (const { at: place, text } of roomy(all.x.named, widest + 10, (u) => across(s, u))) {
    const at = across(s, place);
    if ((!place && !logs.x) || at - wide(text) / 2 < left || at + wide(text) / 2 > right) continue;
    words(c, text, at, under, color);
  }
  c.textBaseline = "middle";
  for (const { at: place, text } of roomy(all.y.named, 18, (v) => down(s, v))) {
    const at = down(s, place);
    if ((!place && !logs.y) || at < low + 6 || at > high - 6 || (settings.grid === "polar" && Math.abs(s.py / s.px - 1) < 1e-9 && place < 0)) continue;
    // At the left of the axis as long as it has room there.
    const to = Math.min(right, Math.max(left + wide(text), X - 7));
    c.textAlign = "right";
    // The numbers along the other axis have been painted there.
    if (Math.abs(at - under - 6) > 12 || Math.abs(to - X) < 60) words(c, text, to, at, color);
  }
  const corner = X - 7 > left + 8 && X < right && Y + 6 < high - 14 && Y > low;
  if (corner && settings.axes) {
    c.textBaseline = "top";
    c.textAlign = "right";
    words(c, "0", X - 6, Y + 6, color);
  }
}

/** What the axes stand for, at their ends. */
function names(c: CanvasRenderingContext2D, { shown: s, covered, settings }: Scene) {
  const [x, y] = settings.names;
  if (!x && !y) return;
  c.font = `600 12.5px ${FONT}`;
  const color = paint("$ink");
  const [right, top] = [s.w - covered.right - 10, covered.top + 10];
  if (x) {
    c.textAlign = "right";
    c.textBaseline = "alphabetic";
    words(c, x, right, Math.min(s.h - covered.bottom - 26, Math.max(top + 14, (logsOf(settings).y ? Infinity : down(s, 0)) - 8)), color);
  }
  if (y) {
    c.textAlign = "left";
    c.textBaseline = "top";
    words(c, y, Math.min(right - c.measureText(y).width, Math.max(covered.left + 10, (logsOf(settings).x ? -Infinity : across(s, 0)) + (logsOf(settings).x ? 0 : 9))), top, color);
  }
}
