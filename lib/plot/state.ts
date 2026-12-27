// A plot as it is kept: its rows, what it shows and how. It is stored in the
// browser and with messages, so whatever is read back is checked first.
import { STROKES } from "@/lib/draw/palette";
import { tidy } from "./folders";

export type Line = "solid" | "dashed" | "dotted";
export type Dot = "dot" | "open" | "cross";
export type Look = {
  /** A name from lib/draw/palette.ts, e.g. "$red". */
  color: string;
  hidden?: boolean;
  /** 0 thin, 1 medium (when left out), 2 thick. */
  width?: number;
  line?: Line;
  dot?: Dot;
  /** Without the shading of an inequality or the area of an integral. */
  hollow?: boolean;
  /** How much of its colour it has, from 0.1 to 1. */
  opacity?: number;
  /** The same for what it shades: SHADE when left out. */
  fill?: number;
  /** Words on the plot. What stands in {braces} is worked out: "slope {m}", "({x}, {y})". */
  label?: string;
  /** A formula for its colour, in place of `color`: C, or rgb(255, 0, 40a). A list of colours goes over its curves or points. */
  tint?: string;
  /** What a click on it does, as an action: a -> a + 1. */
  click?: string;
};
export type Slider = { min: number; max: number; step?: number; /** Seconds from one end to the other. */ time?: number; once?: boolean };
/** What t, θ, u or v runs over, as typed. */
export type Range = [from: string, to: string];
/** `in` is the folder it is in: see folders.ts. */
type Own = { id: string; in?: string };
export type Maths = Look &
  Own & {
    kind: "maths";
    latex: string;
    slider?: Slider;
    ranges?: Record<string, Range>;
    /** The ways its point can be dragged, if not all that its formula allows. */
    drag?: "x" | "y" | "none";
    /** A best fit goes by the logarithms: far off counts as so many times too much. */
    logs?: boolean;
    /** An action is done again after so many seconds, once somebody starts it. */
    every?: number;
  };
export type Note = Own & { kind: "note"; text: string };
export type Column = Look & { latex: string; cells: string[]; /** Its points are joined by a line. */ joined?: boolean; /** Its points can be dragged. */ drag?: "xy" | "x" | "y" };
/** The first column is x; every other one is drawn against it. */
export type Table = Own & { kind: "table"; columns: Column[] };
export type Folder = Own & { kind: "folder"; text: string; /** The list doesn't show what is in it. */ closed?: boolean; /** Nothing in it is drawn. */ hidden?: boolean };
/** A picture that somebody put in. Where its middle is and how large it is are formulas; without `h` it keeps its shape. */
export type Picture = Own & { kind: "picture"; /** A data: address, never another one. */ src: string; name: string; /** Its height for a width of 1. */ shape: number; x: string; y: string; w: string; h?: string; opacity?: number; hidden?: boolean; click?: string };
export type Row = Maths | Note | Table | Folder | Picture;

export type Grid = "square" | "polar" | "none";
/** The numbers along an axis. `pi` writes them in parts of π; `log` goes up by times ten, in 2D. */
export type Axis = { /** Between two numbers. */ step?: number; pi?: boolean; log?: boolean };
export type AxisName = "x" | "y" | "z";
export type Settings = { grid: Grid; axes: boolean; numbers: boolean; degrees: boolean; /** Of x, y and z. */ names: [string, string, string]; /** 3D: surfaces let the others through. */ clear?: boolean; axis?: { [name in AxisName]?: Axis }; /** Other random numbers for another one. */ seed?: number };
export type Span = [from: number, to: number];
/** What this program writes. 1, which plots without one are, had no folders. */
export const VERSION = 2;
export type Plot = {
  version?: typeof VERSION;
  rows: Row[];
  /** Shown in 3D. */
  space: boolean;
  /** What the flat view shows; of an axis that is `log`, the powers of ten: [0, 2] is 1 to 100. The scales of the axes differ by `ratio` (y's units for one of x). */
  view: { x: Span; y: Span; ratio: number };
  /** What the box in 3D holds, and how it is turned: round and up, in radians. */
  box: { x: Span; y: Span; z: Span; turn: number; tilt: number };
  settings: Settings;
};

/** One after the other, for new rows. */
export const CYCLE = ["$accent", "$red", "$green", "$orange", "$purple", "$teal", "$pink", "$ink"] as const;
/** The widths of lines, in pixels. */
export const WIDTHS = [1.25, 2.25, 4];
/** How much of its colour a shaded part has. */
export const SHADE = 0.15;
export const SLIDER: Slider = { min: -10, max: 10 };
export const START: Plot["view"] = { x: [-10, 10], y: [-10, 10], ratio: 1 };
export const START_BOX: Plot["box"] = { x: [-5, 5], y: [-5, 5], z: [-5, 5], turn: 0.62, tilt: 0.42 };
export const SETTINGS: Settings = { grid: "square", axes: true, numbers: true, degrees: false, names: ["", "", ""] };

const LETTERS = "0123456789abcdefghijklmnopqrstuvwxyz";
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => LETTERS[b % 36]).join("");
/** A slider, which shows no colour. */
const plainNumber = /^[a-zA-Z\\][a-zA-Z]*(_(\w|\{\w+\}))?\s*=\s*-?[\d.]+$/;
/** The colour after the last one that is there, unless others are used less. */
export function nextColor(rows: readonly Row[]) {
  const used = rows.flatMap((r) => (r.kind === "maths" ? (plainNumber.test(r.latex) && !/^[xyzr]\b/.test(r.latex) ? [] : [r.color]) : r.kind === "table" ? r.columns.slice(1).map((c) => c.color) : [])) as string[];
  const after = CYCLE.indexOf(used.at(-1) as (typeof CYCLE)[number]) + 1;
  const count = (color: string) => used.filter((c) => c === color).length;
  return [...CYCLE.slice(after), ...CYCLE.slice(0, after)].reduce((best, next) => (count(next) < count(best) ? next : best));
}
export const maths = (latex: string, rows: readonly Row[] = [], more: Partial<Maths> = {}): Maths => ({ id: newId(), kind: "maths", latex, color: nextColor(rows), ...more });
export const emptyPlot = (): Plot => ({ version: VERSION, rows: [], space: false, view: START, box: START_BOX, settings: SETTINGS });

const blank = (latex: string) => !latex.replace(/\\(?:placeholder(?:\[[^\]]*\])?\{\}|[,;:! ])|\s/g, "");
export const isEmptyRow = (row: Row) =>
  row.kind === "picture" ? false : row.kind === "maths" ? blank(row.latex) : row.kind === "note" || row.kind === "folder" ? !row.text.trim() : row.columns.every((c) => c.cells.every((cell) => !cell.trim()));
/** Whether there is nothing on it worth sending or keeping. */
export const isEmpty = (plot: Plot) => plot.rows.every(isEmptyRow);

// Reading back ------------------------------------------------------------------
const MOST_ROWS = 200;
const MOST_CELLS = 1000;
/** The characters of one picture, and of all of them: a plot with them still has to fit in a message (lib/draw/pack.ts). */
export const MOST_PICTURE = 100_000;
export const MOST_PICTURES = 300_000;
const isPicture = (v: unknown): v is string => typeof v === "string" && v.length <= MOST_PICTURE && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v);
/** How many characters the pictures of a plot have. */
export const pictured = (rows: readonly Row[]) => rows.reduce((n, r) => n + (r.kind === "picture" ? r.src.length : 0), 0);
type Loose = Record<string, unknown>;
const object = (v: unknown): Loose => (v && typeof v === "object" && !Array.isArray(v) ? (v as Loose) : {});
const text = (v: unknown, most = 2000) => (typeof v === "string" ? v.slice(0, most) : "");
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const one = <T extends string>(v: unknown, ...of: T[]) => (of.includes(v as T) ? (v as T) : undefined);
const span = (v: unknown, otherwise: Span): Span => (Array.isArray(v) && finite(v[0]) && finite(v[1]) && v[0] < v[1] ? [v[0], v[1]] : otherwise);
const isColor = (v: unknown): v is string => typeof v === "string" && ((STROKES as readonly string[]).includes(v) || /^\$#[0-9a-f]{6}$/.test(v));

const share = (v: unknown, least: number, most: number) => (finite(v) && v >= least && v <= most ? v : undefined);

/** Only what was set, so that a plot stays as small as it can be. */
const some = <T extends object>(all: T): T => Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined)) as T;
const look = (v: Loose, color: string): Look =>
  some({
    color: isColor(v.color) ? v.color : color,
    hidden: v.hidden === true || undefined,
    width: v.width === 0 || v.width === 2 ? v.width : undefined,
    line: one(v.line, "dashed", "dotted"),
    dot: one(v.dot, "open", "cross"),
    hollow: v.hollow === true || undefined,
    opacity: share(v.opacity, 0.1, 0.99),
    fill: share(v.fill, 0, 1),
    label: text(v.label, 200) || undefined,
    tint: text(v.tint, 200) || undefined,
    click: text(v.click, 400) || undefined,
  });
function slider(v: unknown): Slider | undefined {
  const { min, max, step, time, once } = object(v);
  if (!finite(min) || !finite(max) || min >= max) return;
  return some({ min, max, step: finite(step) && step > 0 ? step : undefined, time: finite(time) && time >= 0.2 && time <= 120 ? time : undefined, once: once === true || undefined });
}
function ranges(v: unknown) {
  const all = Object.entries(object(v)).filter((e): e is [string, Range] => /^(t|theta|u|v)$/.test(e[0]) && Array.isArray(e[1]) && e[1].length === 2 && e[1].every((x) => typeof x === "string" && x.length < 200));
  return all.length ? Object.fromEntries(all) : undefined;
}
function axes(v: unknown): Settings["axis"] {
  const all = (["x", "y", "z"] as const).flatMap((name) => {
    const { step, pi, log } = object(object(v)[name]);
    const axis: Axis = some({ step: finite(step) && step > 0 ? step : undefined, pi: pi === true || undefined, log: (log === true && name !== "z") || undefined });
    return Object.keys(axis).length ? [[name, axis] as const] : [];
  });
  return all.length ? Object.fromEntries(all) : undefined;
}
function row(v: unknown, before: readonly Row[], seen: Set<string>): Row | undefined {
  const r = object(v);
  let id = typeof r.id === "string" && /^[0-9a-z]{1,16}$/.test(r.id) ? r.id : newId();
  if (seen.has(id)) id = newId();
  seen.add(id);
  const own = { id, ...(typeof r.in === "string" && r.in !== id ? { in: r.in } : {}) };
  if (r.kind === "note") return { ...own, kind: "note", text: text(r.text, 4000) };
  if (r.kind === "folder") return some({ id, kind: "folder" as const, text: text(r.text, 200), closed: r.closed === true || undefined, hidden: r.hidden === true || undefined });
  if (r.kind === "maths") return some({ ...own, kind: "maths" as const, latex: text(r.latex), ...look(r, nextColor(before)), slider: slider(r.slider), ranges: ranges(r.ranges), drag: one(r.drag, "x", "y", "none"), logs: r.logs === true || undefined, every: share(r.every, 0.02, 3600) });
  if (r.kind === "picture") {
    if (!isPicture(r.src) || pictured(before) + r.src.length > MOST_PICTURES) return;
    const formula = (v: unknown, otherwise: string) => text(v, 200) || otherwise;
    return some({
      ...own, kind: "picture" as const, src: r.src, name: text(r.name, 100), shape: share(r.shape, 0.01, 100) ?? 1, x: formula(r.x, "0"), y: formula(r.y, "0"), w: formula(r.w, "6"), h: text(r.h, 200) || undefined,
      opacity: share(r.opacity, 0.1, 0.99), hidden: r.hidden === true || undefined, click: text(r.click, 400) || undefined,
    });
  }
  if (r.kind !== "table" || !Array.isArray(r.columns) || !r.columns.length) return;
  const columns = r.columns.slice(0, 8).map((c, i): Column => {
    const column = object(c);
    const cells = Array.isArray(column.cells) ? column.cells.slice(0, MOST_CELLS).map((cell) => text(cell, 200)) : [];
    return some({ latex: text(column.latex), cells, joined: column.joined === true || undefined, drag: i ? one(column.drag, "xy", "x", "y") : undefined, ...look(column, CYCLE[Math.max(0, i - 1) % CYCLE.length]) });
  });
  return { ...own, kind: "table", columns };
}

/** A plot from anything that was stored, with what can't be used left out. */
export function readPlot(stored: unknown): Plot {
  const p = object(stored);
  const rows: Row[] = [];
  const seen = new Set<string>();
  for (const r of Array.isArray(p.rows) ? p.rows.slice(0, MOST_ROWS) : []) {
    const read = row(r, rows, seen);
    if (read) rows.push(read);
  }
  const [view, box, settings] = [object(p.view), object(p.box), object(p.settings)];
  const names = Array.isArray(settings.names) ? settings.names : [];
  return {
    version: VERSION,
    rows: tidy(rows),
    space: p.space === true,
    view: { x: span(view.x, START.x), y: span(view.y, START.y), ratio: finite(view.ratio) && view.ratio > 0 ? view.ratio : 1 },
    box: {
      x: span(box.x, START_BOX.x),
      y: span(box.y, START_BOX.y),
      z: span(box.z, START_BOX.z),
      turn: finite(box.turn) ? box.turn : START_BOX.turn,
      tilt: finite(box.tilt) ? Math.min(Math.PI / 2, Math.max(-Math.PI / 2, box.tilt)) : START_BOX.tilt,
    },
    settings: some({
      grid: one(settings.grid, "square", "polar", "none") ?? "square",
      axes: settings.axes !== false,
      numbers: settings.numbers !== false,
      degrees: settings.degrees === true,
      names: [0, 1, 2].map((i) => text(names[i], 60)) as [string, string, string],
      clear: settings.clear === true || undefined,
      axis: axes(settings.axis),
      seed: finite(settings.seed) ? settings.seed : undefined,
    }),
  };
}
