// Paints the flat plot on a canvas: the live one, and the one of the picture.
// The colours are asked for by name (lib/draw/palette.ts). For a picture that is
// sent, every pixel has to be a share of one colour over white, so shades are
// made by letting the paper through.
import { paint } from "@/lib/draw/palette";
import { end, start, type Path, type View } from "./curves";
import type { Drawn } from "./engine";
import { asDrawn } from "./folders";
import { niceStep, written } from "./numbers";
import { WIDTHS, type Look, type Plot, type Row, type Settings } from "./state";
import { across, down, viewOf, type Shown, type Sides } from "./view";

export type Layer = { row: string; look: Look; shape: Drawn; /** What it was drawn for. */ view: View };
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
  /** The one that is read off, in the colour of its row. */
  mark?: { x: number; y: number; color: string };
  /** Rows whose point can be dragged. */
  loose?: ReadonlySet<string>;
};

export const FONT = '"Inter Variable", Inter, system-ui, sans-serif';
const TURN = 2 * Math.PI;
/** How much of its colour a shaded part has. */
const SHADE = 0.15;

/** The look of one thing drawn: that of its row, or of its column in a table. */
export const lookOf = (row: Row, shape: { column?: number }): Look | undefined => (row.kind === "maths" ? row : row.kind === "table" ? row.columns[shape.column ?? 1] : undefined);
/** What to paint, those at the top of the list last. */
export const layersOf = (plot: Pick<Plot, "rows">, made: (id: string) => { drawn: readonly Drawn[]; view: View } | undefined): Layer[] =>
  asDrawn(plot.rows).flatMap((row) => {
    const { drawn, view } = made(row.id) ?? {};
    return (drawn ?? []).flatMap((shape) => {
      const look = lookOf(row, shape);
      return look && !look.hidden ? [{ row: row.id, look, shape, view: view! }] : [];
    });
  });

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

export const widthOf = (look: Look) => WIDTHS[look.width ?? 1];
export const radiusOf = (look: Look) => [3.25, 4.5, 6.5][look.width ?? 1];
const dashes = (line: Look["line"], w: number) => (line === "dashed" ? [w * 2 + 5, w * 1.5 + 4] : line === "dotted" ? [0.01, w * 1.6 + 2.5] : []);

export function paintPlot(c: CanvasRenderingContext2D, scene: Scene) {
  const { shown: s, layers, lead, settings, spots = [], mark, loose } = scene;
  c.fillStyle = paint("$surface");
  c.fillRect(0, 0, s.w, s.h);
  c.lineCap = "butt";
  c.lineJoin = "round";
  grid(c, scene);

  // All that is shaded lies under all lines.
  for (const { shape, look, view } of layers) {
    if (look.hollow) continue;
    c.fillStyle = paint(look.color);
    c.globalAlpha = SHADE;
    if (shape.as === "inside") c.fill(moved(trace(shape, view).line, view, s), "evenodd");
    else if (shape.as === "line" && shape.shade) c.fill(moved(trace(shape, view).area!, view, s));
    else if (shape.as === "lines" && shape.closed) c.fill(moved(trace(shape, view).line, view, s), "evenodd");
  }
  c.globalAlpha = 1;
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
      c.globalAlpha = 1;
    }
    c.lineWidth = width;
    c.setLineDash(dashes(shape.as === "line" && shape.dashed ? "dashed" : look.line, width));
    c.stroke(line);
    c.setLineDash([]);
    if (shape.as === "lines" && shape.arrow) arrow(c, s, shape.path, width);
    c.lineCap = "butt";
  };
  // Those further up in the list lie on top, and the one in hand on all.
  const order = [...layers].reverse();
  const last = lead === undefined ? order : [...order.filter((l) => l.row !== lead), ...order.filter((l) => l.row === lead)];
  last.forEach(stroke);
  c.lineCap = "round";
  for (const { shape, look, row } of last) if (shape.as === "points") for (const [x, y] of shape.at) point(c, across(s, x), down(s, y), look, { lead: row === lead, loose: loose?.has(row) });
  for (const { x, y } of spots) {
    c.beginPath();
    c.arc(across(s, x), down(s, y), 3.5, 0, TURN);
    c.fillStyle = paint("$ink-half");
    c.strokeStyle = paint("$surface");
    c.lineWidth = 3;
    c.stroke();
    c.fill();
  }
  if (mark) {
    c.beginPath();
    c.arc(across(s, mark.x), down(s, mark.y), 5, 0, TURN);
    c.lineWidth = 4;
    c.strokeStyle = paint("$surface");
    c.stroke();
    c.fillStyle = paint(mark.color);
    c.fill();
  }
  for (const layer of layers) if (layer.look.label) label(c, scene, layer);
  names(c, scene);
}

function point(c: CanvasRenderingContext2D, X: number, Y: number, look: Look, { lead, loose }: { lead?: boolean; loose?: boolean }) {
  const r = radiusOf(look);
  const color = paint(look.color);
  c.fillStyle = color;
  if (loose || lead) {
    c.globalAlpha = 0.22;
    c.beginPath();
    c.arc(X, Y, r + 6, 0, TURN);
    c.fill();
    c.globalAlpha = 1;
  }
  c.strokeStyle = color;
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
function label(c: CanvasRenderingContext2D, { shown: s, covered }: Scene, { shape, look }: Layer) {
  c.font = `550 13px ${FONT}`;
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  const color = paint(look.color);
  const inside = (X: number, Y: number) => X > covered.left + 8 && X < s.w - covered.right - 8 && Y > covered.top + 8 && Y < s.h - covered.bottom - 8;
  if (shape.as === "points") {
    for (const [x, y] of shape.at.slice(0, 50)) if (inside(across(s, x), down(s, y))) words(c, look.label!, across(s, x) + radiusOf(look) + 5, down(s, y) - radiusOf(look) - 2, color);
    return;
  }
  if (shape.as === "inside") return;
  const { at } = shape.path;
  const seen: number[] = [];
  for (let i = 0; i < at.length; i += 2) if (inside(across(s, at[i]), down(s, at[i + 1]))) seen.push(i);
  if (!seen.length) return;
  const i = seen[Math.floor(seen.length * 0.72)];
  const [X, Y] = [across(s, at[i]), down(s, at[i + 1])];
  const wide = c.measureText(look.label!).width;
  words(c, look.label!, Math.max(covered.left + 8, Math.min(X + 8, s.w - covered.right - wide - 8)), Math.max(covered.top + 18, Y - 9), color);
}

// The paper ---------------------------------------------------------------------
/** Between lines with a number, in pixels. */
const APART = 74;
const steps = (s: Shown) => {
  const x = niceStep(s.px * APART);
  // The same squares on both, unless one is stretched.
  return { x, y: Math.abs(s.py / s.px - 1) < 1e-9 ? x : niceStep(s.py * APART) };
};
/** Between two pixels a line is blurred. */
const crisp = (v: number, scale: number) => (Math.round(v * scale) + 0.5) / scale;

function grid(c: CanvasRenderingContext2D, { shown: s, settings }: Scene) {
  const scale = c.getTransform().a || 1;
  const step = steps(s);
  const view = viewOf(s);
  const lines = (kind: "x" | "y", by: number, color: string, skip?: number) => {
    c.beginPath();
    for (let k = Math.ceil(view[kind][0] / by); k * by <= view[kind][1]; k++) {
      if (skip && k % skip === 0) continue;
      const at = crisp(kind === "x" ? across(s, k * by) : down(s, k * by), scale);
      if (kind === "x") c.moveTo(at, 0), c.lineTo(at, s.h);
      else c.moveTo(0, at), c.lineTo(s.w, at);
    }
    c.strokeStyle = paint(color);
    c.stroke();
  };
  c.lineWidth = 1 / scale;
  if (settings.grid === "square") {
    for (const kind of ["x", "y"] as const) lines(kind, step[kind].step / step[kind].minor, "$grid", step[kind].minor);
    for (const kind of ["x", "y"] as const) lines(kind, step[kind].step, "$grid-bold");
  }
  if (settings.grid === "polar") rounds(c, s, step.x);
  if (!settings.axes) return;
  c.lineWidth = Math.max(1, Math.round(1.25 * scale)) / scale;
  c.strokeStyle = paint("$ink-half");
  c.beginPath();
  const [X, Y] = [crisp(across(s, 0), scale), crisp(down(s, 0), scale)];
  c.moveTo(X, 0);
  c.lineTo(X, s.h);
  c.moveTo(0, Y);
  c.lineTo(s.w, Y);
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

/** Enough digits to tell a number from the next one. */
const told = (v: number, step: number) => written(v, Math.min(12, Math.max(1, Math.floor(Math.log10(Math.abs(v) || step) + 1e-9) - Math.floor(Math.log10(step) + 1e-9) + 1)));

function numbers(c: CanvasRenderingContext2D, { shown: s, covered, settings }: Scene) {
  const step = steps(s);
  const view = viewOf(s);
  c.font = `500 11.5px ${FONT}`;
  const color = paint("$ink-strong");
  const [low, high] = [covered.top + 6, s.h - covered.bottom - 6];
  const [left, right] = [covered.left + 6, s.w - covered.right - 6];
  // Beside the axis, or at the edge it has gone past.
  const X = across(s, 0);
  const Y = down(s, 0);
  c.textBaseline = "top";
  c.textAlign = "center";
  const under = Math.min(high - 14, Math.max(low, Y + 6));
  for (let k = Math.ceil(view.x[0] / step.x.step); k * step.x.step <= view.x[1]; k++) {
    const at = across(s, k * step.x.step);
    const text = told(k * step.x.step, step.x.step);
    const wide = c.measureText(text).width / 2;
    if (!k || at - wide < left || at + wide > right) continue;
    words(c, text, at, under, color);
  }
  c.textBaseline = "middle";
  for (let k = Math.ceil(view.y[0] / step.y.step); k * step.y.step <= view.y[1]; k++) {
    const at = down(s, k * step.y.step);
    if (!k || at < low + 6 || at > high - 6 || (settings.grid === "polar" && Math.abs(s.py / s.px - 1) < 1e-9 && k < 0)) continue;
    const text = told(k * step.y.step, step.y.step);
    const wide = c.measureText(text).width;
    // At the left of the axis as long as it has room there.
    const to = Math.min(right, Math.max(left + wide, X - 7));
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
    words(c, x, right, Math.min(s.h - covered.bottom - 26, Math.max(top + 14, down(s, 0) - 8)), color);
  }
  if (y) {
    c.textAlign = "left";
    c.textBaseline = "top";
    words(c, y, Math.min(right - c.measureText(y).width, Math.max(covered.left + 10, across(s, 0) + 9)), top, color);
  }
}
