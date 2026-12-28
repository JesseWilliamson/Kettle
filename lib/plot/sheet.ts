// Reads the rows of a plot together: what each one is, which names it takes
// from the others, what it is worth and what there is to draw for it.
import { Compiler, constant, fixed, isConstant, isStill, running, TooMuch, whole, within, type List, type Num, type Point, type Run, type Scope, type Value } from "./compile";
import { boxplot, dotplot, histogram, likely, type Chart } from "./charts";
import { LAWS } from "./chance";
import { calls, names, parts, put } from "./derive";
import { hexes } from "./colours";
import { fit, type Fit } from "./fit";
import { latexOf, written, type Line } from "./numbers";
import { functionOf, isAct, isBlank, Mistake, plain, read, readAct, shownName, type Act, type Node, type Rel } from "./read";
import type { Maths, Picture, Plot, Range, Row, Table } from "./state";

/** Where the names that change while drawing are in the scope. */
export const PLACE = { x: 0, y: 1, z: 2, r: 3, theta: 4, rho: 5, phi: 6, t: 7, u: 8, v: 9 } as const;
const PLACES = Object.keys(PLACE).length;

/** What is drawn on the flat plot. The functions read the scope at PLACE. */
export type Flat =
  /** y = f(x), or x = f(y); on one side of it for an inequality. */
  | { as: "graph"; f: Run; across: "x" | "y"; rel?: Rel }
  | { as: "path"; x: Run; y: Run; at: number; from: number; to: number; polar?: boolean }
  /** Where f(x, y) is 0. */
  | { as: "level"; f: Run }
  /** Where all of them are above 0. */
  | { as: "region"; all: { f: Run; strict: boolean }[] }
  | { as: "points"; at: number[][] }
  /** A picture from its left lower corner to its right upper one. */
  | { as: "picture"; at: number[][] }
  /** Broken where a number is missing; then `closed` parts end where they began. */
  | { as: "lines"; at: number[][]; closed?: boolean; arrow?: boolean }
  /** Between f and the axis. */
  | { as: "area"; f: Run; at: number; from: number; to: number };
/** What is drawn in 3D. */
export type Solid =
  /** z = f(x, y). */
  | { as: "surface"; f: Run }
  | { as: "sheet"; at: [Run, Run, Run]; u: [number, number]; v: [number, number] }
  | { as: "level"; f: Run }
  /** Where all of them are above 0. */
  | { as: "body"; all: Run[] }
  | { as: "path"; at: [Run, Run, Run]; over: number; from: number; to: number }
  | { as: "points"; at: number[][] }
  | { as: "lines"; at: number[][]; closed?: boolean; arrow?: boolean };

/** How a point is dragged: each of its numbers is written in its row, goes with a slider (is it, unless `line` says how it follows from it), is written there but stays, or can't be moved. */
export type Moves = { name?: string; by: ("number" | { slider: string; line?: Line } | { stays: number | string } | "no")[] };
export const sliderLine = (by: Moves["by"][number] | undefined): Line => (typeof by === "object" && "line" in by && by.line) || [1, 0];
export const canMove = (by: Moves["by"][number] | undefined) => by === "number" || (typeof by === "object" && "slider" in by);
/** What a row turned out to be, for its place in the list. */
export type Reading = {
  /** What is wrong with it, in words for the person. */
  wrong?: string;
  /** It may well be right once more is typed. */
  unfinished?: boolean;
  /** Names that nothing gives a value, which could be sliders. */
  needs?: string[];
  /** It can be drawn in 3D only. */
  space?: boolean;
  /** The name it gives a value, as text. */
  name?: string;
  /** It is a name with a plain number: a slider. */
  slider?: number;
  /** What it is worth, as text. */
  value?: string;
  ranges?: { name: string; range: Range }[];
  moves?: Moves;
  /** `over` is the list on the right, `curved` when its names aren't just multiplied and added up. */
  fit?: { params: { name: string; value: number }[]; r2: number; over?: string; curved?: boolean };
  /** Its label with what stands in braces worked out, one for each point if they differ. Of a table by the column's place. */
  labels?: Record<number, string | string[]>;
  /** What a chart shows, in words for the teacher. */
  says?: string;
  /** There are random numbers in it, which can be drawn anew. */
  random?: boolean;
  /** What an action would do now: the names, and what their rows would say. `click` is the same for a click on what is drawn. */
  acts?: Doing[];
  click?: Doing[];
  /** What is wrong with the formula of a click, or with that of a colour, by the column's place. */
  amiss?: { click?: string; tint?: Record<number, string> };
  /** The colours that its formula for them gives, #rrggbb: one, or one for each curve or point. By the column's place. */
  tints?: Record<number, string[]>;
  /** It is a colour, or a list of them. */
  swatch?: string[];
  /** It is a tone, or several at once. */
  tone?: { hz: number[]; gain: number[] };
  /** Of a table: the values of the columns that are worked out. */
  columns?: (string[] | undefined)[];
  /** Of a table's columns whose points can be dragged: the line of the table that each point is from. */
  lines?: Record<number, number[]>;
};
export type Doing = { name: string; latex: string };
export type Entry = {
  row: Row;
  reading: Reading;
  flat: Flat[];
  solid: Solid[];
  /** For a table: which column each thing drawn is from. */
  column?: number[];
  /** The rows it takes something from. */
  uses: Set<Entry>;
};
export type Sheet = { entries: Entry[]; scope: Scope };

/** The steps a row may take to be read, before anything is drawn. */
const BUDGET = 3e6;
const MOST_CURVES = 300;
const TURN = "2\\pi";
const AXES = new Set(["x", "y", "z"]);
/** As many of a sequence as are shown. */
const SHOWN = 50;
/** The longest a row may get by an action, as state.ts reads it back. */
const LONGEST_ROW = 2000;
const TRIG = /^(sin|cos|tan|sec|csc|cot)$/;

type Made = { entry: Entry; node: Node; state?: "busy" | "done" | "wrong"; kind: "value" | "function" | "fit" };
type Column = { entry: Entry; at: number; state?: "done" };

const minusNode = (a: Node, b: Node): Node => ({ t: "op", op: "-", a, b });
const name = (n: string): Node => ({ t: "name", name: n });
const isName = (node: Node, n?: string): node is Node & { t: "name" } => node.t === "name" && (n === undefined || node.name === n);
const isLiteral = (node: Node): boolean => node.t === "num" || (node.t === "neg" && node.a.t === "num");
const literal = (node: Node): number => (node.t === "num" ? node.v : node.t === "neg" ? -literal(node.a) : NaN);
/** Whether random numbers are asked for in it. */
const isChancy = (node: Node): boolean => (node.t === "fn" && (node.fn === "random" || node.fn === "shuffle")) || parts(node).some(isChancy);
const flipped: Partial<Record<Rel, Rel>> = { "<": ">", ">": "<", "<=": ">=", ">=": "<=" };

/** `turn` is another one each time: an action with random numbers does something else then. */
export function readSheet({ rows, space, settings }: Pick<Plot, "rows" | "space" | "settings">, turn = 0): Sheet {
  const entries: Entry[] = rows.map((row) => ({ row, reading: {}, flat: [], solid: [], uses: new Set() }));
  const functions = new Set(rows.flatMap((r) => (r.kind === "maths" ? (functionOf(r.latex) ?? []) : [])));
  // y(x) = x² is y = x².
  for (const axis of ["x", "y", "z", "r"]) functions.delete(axis);
  const values = new Map<string, Value>();
  const bodies = new Map<string, { params: string[]; body: Node; starts?: { at: number[]; to: Num }[] }>();
  const compiler = new Compiler({ values, functions: bodies, degrees: settings.degrees });
  for (let i = 0; i < PLACES; i++) compiler.place();
  const scope: Scope = new Array(PLACES).fill(0);

  // What each row says, on its own ---------------------------------------------------
  const nodes = new Map<Entry, Node>();
  const made = new Map<string, Made>();
  const columns = new Map<string, Column>();
  const actions = new Map<Entry, Act>();
  /** f(0) = 1, by the function it is about. */
  const starts = new Map<string, { entry: Entry; at: number[]; to: Node }[]>();
  /** Box plots lie one above the other. */
  let boxes = 0;
  /** The names a best fit is to find, by the first row that has them. */
  const fits = new Map<string, Entry>();
  /** Random numbers are of the row they are written in. */
  const inRow = <T,>({ row }: Pick<Entry, "row">, run: () => T, more = ""): T => {
    const before = compiler.salt;
    compiler.salt = `${settings.seed ?? 0} ${row.id}${more}`;
    try {
      return run();
    } finally {
      compiler.salt = before;
    }
  };
  const attempt = (entry: Entry, run: () => void) => {
    try {
      within(BUDGET, () => inRow(entry, run));
      return true;
    } catch (e) {
      entry.reading.wrong = mistakeOf(e);
      if (e instanceof Mistake && e.unfinished) entry.reading.unfinished = true;
      return false;
    }
  };
  for (const entry of entries) {
    const { row } = entry;
    if (row.kind === "maths" && !isBlank(row.latex))
      attempt(entry, () => {
        if (isAct(row.latex)) return void actions.set(entry, readAct(row.latex, functions));
        let node = read(row.latex, functions);
        if (node.t === "rel" && node.ops.length === 1 && node.ops[0] === "=" && node.args[0].t === "op" && node.args[0].op === "*") {
          const { a, b } = node.args[0];
          if (a.t === "name" && /^[xyzr]$/.test(a.name) && (isName(b) || b.t === "point") && functionOf(row.latex) === a.name) node = { ...node, args: [a, node.args[1]] };
        }
        nodes.set(entry, node);
      });
    if (row.kind === "table") tableHeads(entry as Entry & { row: Table });
  }
  // r = 3 is a circle, unless other rows take r from it.
  const rUsed = [...nodes.values()].some((n) => names(n).has("r") && !(n.t === "rel" && n.args.some((a) => isName(a, "r"))));
  const canName = (n: string, right: Node) => !AXES.has(n) && !isConstant(n) && !(n === "r" && (names(right).has("theta") || !rUsed || space));

  for (const [entry, node] of nodes) {
    if (node.t !== "rel") continue;
    const [left, right] = node.args;
    if (node.ops[0] === "~") {
      for (const n of names(node)) if (!fits.has(n) && !AXES.has(n) && !isConstant(n)) fits.set(n, entry);
      continue;
    }
    if (node.ops.length > 1 || node.ops[0] !== "=") continue;
    if (left.t === "call" && left.args.every(isLiteral) && left.d.every((d) => !d)) {
      starts.set(left.name, [...(starts.get(left.name) ?? []), { entry, at: left.args.map(literal), to: right }]);
      continue;
    }
    const own = left.t === "call" && left.d.every((d) => !d) && left.args.every((a) => isName(a)) ? left.name : isName(left) && canName(left.name, right) ? left.name : undefined;
    if (!own) continue;
    if (made.has(own) || columns.has(own)) {
      entry.reading.wrong = `${shownName(own)} already has a row of its own. Use another name here.`;
      nodes.delete(entry);
      continue;
    }
    entry.reading.name = own;
    made.set(own, { entry, node, kind: left.t === "call" ? "function" : "value" });
  }
  for (const [n, entry] of fits) if (!made.has(n) && !columns.has(n)) made.set(n, { entry, node: nodes.get(entry)!, kind: "fit" });

  // f(0) = 1 only says where f(n) = n f(n − 1) starts.
  for (const [n, all] of starts) {
    const of = made.get(n);
    if (of?.kind === "function" && calls((of.node as Node & { t: "rel" }).args[1]).has(n)) for (const { entry } of all) nodes.delete(entry);
  }

  // What each row is worth, after those it depends on -------------------------------
  const known = (n: string) => made.has(n) || columns.has(n) || isConstant(n);
  for (const entry of entries) {
    if (entry.row.kind === "table") attempt(entry, () => drawTable(entry as Entry & { row: Table }));
    if (entry.row.kind === "picture") attempt(entry, () => place(entry, entry.row as Picture));
    const action = actions.get(entry);
    if (action) attempt(entry, () => void (entry.reading.acts = doing(entry, action, entry.reading)));
    const node = nodes.get(entry);
    if (!node) continue;
    attempt(entry, () => {
      if (node.t === "rel" && node.ops[0] === "~") return fitted(entry, node);
      needAll(node, entry, paramsOf(node));
      if (entry.reading.needs) return;
      if (isChancy(node)) entry.reading.random = true;
      draw(entry as Entry & { row: Maths }, node);
    });
    if (entry.row.kind === "maths" && entry.row.label) writeLabel(entry, 0, entry.row.label);
    if (entry.row.kind === "maths" && entry.row.tint) tinted(entry, 0, entry.row.tint);
    if (entry.row.kind === "table") entry.row.columns.forEach((c, at) => c.tint && at && tinted(entry, at, c.tint));
    if ((entry.row.kind === "maths" || entry.row.kind === "picture") && entry.row.click) clicked(entry, entry.row.click);
  }
  while (scope.length < compiler.size) scope.push(0);
  return { entries, scope };

  // -----------------------------------------------------------------------------------
  /** What stands in the brackets of a row that makes a function. */
  function paramsOf(node: Node) {
    const left = node.t === "rel" ? node.args[0] : undefined;
    return left?.t === "call" && made.get(left.name)?.node === node ? left.args.map((a) => (a as Node & { t: "name" }).name) : [];
  }
  /** Makes sure of everything a tree takes from other rows. */
  function needAll(node: Node, entry: Entry, bound: readonly string[] = []) {
    const missing: string[] = [];
    uses(entry, [...names(node, bound), ...calls(node)]);
    for (const n of names(node, bound)) {
      if (known(n)) need(n);
      else if (!Object.hasOwn(PLACE, n) || (!space && (n === "rho" || n === "phi"))) missing.push(n);
    }
    for (const n of calls(node)) {
      if (made.get(n)?.kind !== "function") throw new Mistake(`${shownName(n)} isn’t defined. Give it a row: ${shownName(n)}(x) = …`);
      need(n);
    }
    if (missing.length) entry.reading.needs = missing;
  }
  function uses(entry: Entry, all: readonly string[]) {
    for (const n of all) {
      const from = made.get(n)?.entry ?? columns.get(n)?.entry;
      if (from && from !== entry) entry.uses.add(from);
    }
  }
  function need(n: string) {
    const column = columns.get(n);
    if (column) return column.state === "done" ? undefined : fillColumn(column, n);
    const own = made.get(n);
    if (!own || own.state === "done") return;
    if (own.state === "busy") throw new Mistake(`${shownName(n)} depends on itself.`);
    if (own.state === "wrong") throw new Mistake(`${shownName(n)} can’t be worked out: look at its own row.`);
    own.state = "busy";
    try {
      inRow(own.entry, () => work(own, n));
      own.state = "done";
    } catch (e) {
      own.state = "wrong";
      throw e;
    }
  }
  function work(own: Made, n: string) {
    const { entry, node } = own;
    if (own.kind === "fit") fitted(entry, node as Node & { t: "rel" });
    else {
      const [left, right] = (node as Node & { t: "rel" }).args;
      const params = paramsOf(node);
      const itself = left.t === "call" && calls(right).has(n);
      // It may be asked for while it is worked out: compile.ts knows how deep it may go.
      if (itself) own.state = "done";
      if (new Set(params).size < params.length) throw new Mistake("Each thing in the brackets needs a name of its own.");
      const free = [...names(right, params)].filter((x) => !known(x));
      if (free.some((x) => !Object.hasOwn(PLACE, x))) throw new Mistake(`${shownName(n)} can’t be worked out: look at its own row.`);
      needAll(right, { ...entry, reading: {} }, params);
      if (left.t === "call") {
        if (free.length) throw new Mistake(`${shownName(free[0])} isn’t in the brackets of ${shownName(n)}(${params.map(shownName).join(", ")}).`);
        if (!itself) return void bodies.set(n, { params, body: right });
        const from = starts.get(n) ?? [];
        if (!from.length && !cases(right)) throw new Mistake(`${shownName(n)} uses itself, so it needs a start in a row of its own: ${shownName(n)}(${params.map(() => "0").join(", ")}) = 1.`);
        bodies.set(n, {
          params,
          body: right,
          starts: from.map(({ entry: of, at, to }) => {
            uses(entry, [...names(to), ...calls(to)]);
            needAll(to, { ...of, reading: {} });
            const value = compiler.make(to);
            if (value.k !== "num" || value.v === undefined || at.length !== params.length) throw new Mistake(`A start gives ${shownName(n)} a number: ${shownName(n)}(${params.map(() => "0").join(", ")}) = 1.`);
            if (from.length) entry.uses.add(of);
            return { at, to: value };
          }),
        });
      } else {
        if (free.length) throw new Mistake(notAName(n, free));
        const value = compiler.make(right);
        values.set(n, value);
      }
    }
  }
  function notAName(n: string, free: string[]) {
    const by = free[0];
    return by === "t" || by === "x" ? `To draw this, write y = … with x in it, or ${shownName(n)}(${by}) = …` : `${shownName(n)} can’t have ${shownName(by)} in it. Write ${shownName(n)}(${by}) = … instead.`;
  }

  // What rows do, and what they look like --------------------------------------------------
  /** What an action does as things are now. All it would take is looked at, also of the cases that don't hold. */
  function doing(entry: Entry, act: Act, reading: Reading): Doing[] {
    const missing = new Set<string>();
    const take = (node: Node) => {
      const inner: Reading = {};
      needAll(node, { ...entry, reading: inner });
      inner.needs?.forEach((n) => missing.add(n));
      const axis = [...names(node)].find((n) => !known(n) && Object.hasOwn(PLACE, n));
      if (axis && !inner.needs) throw new Mistake(`An action can’t have ${shownName(axis)} in it, which is everywhere.`);
    };
    const look = (one: Act): void => {
      if ("all" in one) return one.all.forEach(look);
      if ("cases" in one) return one.cases.forEach((c) => (c.when && take(c.when), look(c.then)));
      const own = made.get(one.set);
      if (!own && !columns.has(one.set) && !isConstant(one.set) && !AXES.has(one.set)) missing.add(one.set);
      else if (own?.kind !== "value") throw new Mistake(`An action can’t change ${shownName(one.set)}, only a name with a row of its own, like a = 1.`);
      take(one.to);
    };
    look(act);
    if (missing.size) {
      reading.needs = [...missing];
      return [];
    }
    const out: Doing[] = [];
    const run = (one: Act): void => {
      if ("all" in one) return one.all.forEach(run);
      if ("cases" in one) {
        const holds = one.cases.find((c) => {
          const when = c.when && compiler.condition(c.when, new Map());
          if (when && (when.k !== "num" || when.v === undefined)) throw new Mistake("What decides an action is one condition, like a < 5.");
          return !when || (when as Num).v;
        });
        return holds && run(holds.then);
      }
      const latex = rowOf(compiler.make(one.to));
      if (!latex) throw new Mistake(`What ${shownName(one.set)} would become has no value.`);
      if (latex.length > LONGEST_ROW - 100) throw new Mistake(`What ${shownName(one.set)} would become is too long for a row.`);
      out.push({ name: one.set, latex });
    };
    inRow(entry, () => run(act), ` ${turn}`);
    return out;
  }
  /** Reads what stands beside a row: what goes wrong there isn't wrong with the row. */
  function aside(run: () => void): string | undefined {
    try {
      within(BUDGET / 4, run);
    } catch (e) {
      return mistakeOf(e);
    }
  }
  function clicked(entry: Entry, click: string) {
    const inner: Reading = {};
    const wrong = aside(() => void (entry.reading.click = doing(entry, readAct(plain(click), functions), inner)));
    const said = wrong ?? (inner.needs && `${inner.needs.map(shownName).join(", ")} ${inner.needs.length > 1 ? "have" : "has"} no row of ${inner.needs.length > 1 ? "their" : "its"} own yet.`);
    if (!said) return;
    delete entry.reading.click;
    entry.reading.amiss = { ...entry.reading.amiss, click: said };
  }
  function tinted(entry: Entry, column: number, tint: string) {
    const wrong = aside(() => {
      const node = read(plain(tint), functions);
      needAll(node, { ...entry, reading: {} });
      const value = compiler.make(node);
      if (value.k !== "figure" || (value.figure !== "rgb" && value.figure !== "hsv")) throw new Mistake("This isn’t a colour: write rgb(255, 0, 0) or hsv(0, 1, 1).");
      if (!isStill(value)) throw new Mistake("A colour can’t have x in it.");
      (entry.reading.tints ??= {})[column] = hexes(value, scope);
    });
    if (wrong) entry.reading.amiss = { ...entry.reading.amiss, tint: { ...entry.reading.amiss?.tint, [column]: wrong } };
  }
  function place(entry: Entry, row: Picture) {
    const parts = [row.x, row.y, row.w, row.h].map((text) => (text === undefined || isBlank(text) ? undefined : read(plain(text), functions)));
    const [x, y, w, h] = parts.map((node) => {
      if (!node) return;
      const missing = [...names(node)].filter((n) => !known(n));
      if (missing.length) throw new Mistake(`${shownName(missing[0])} isn’t defined.`);
      needAll(node, entry);
      const value = compiler.make(node);
      if (value.k !== "num" || value.v === undefined || !Number.isFinite(value.v)) throw new Mistake("Where a picture is, and how large, are numbers.");
      return value.v;
    });
    if (x === undefined || y === undefined || w === undefined) return;
    if (space) throw new Mistake("This is flat: switch to 2D to see it.");
    const [half, up] = [Math.abs(w) / 2, Math.abs(h ?? w * row.shape) / 2];
    entry.flat.push({ as: "picture", at: [[x - half, y - up], [x + half, y + up]] });
    entry.reading.moves = { by: parts.slice(0, 2).map((node) => (isLiteral(node!) ? "number" : isName(node!) && slides(node.name) ? { slider: node.name } : "no")) };
  }

  // Tables --------------------------------------------------------------------------------
  function tableHeads(entry: Entry & { row: Table }) {
    entry.row.columns.forEach((column, at) => {
      attempt(entry, () => {
        const head = isBlank(column.latex) ? undefined : read(column.latex, functions);
        if (head?.t !== "name" || AXES.has(head.name) || isConstant(head.name)) {
          if (head?.t === "name") throw new Mistake(`${shownName(head.name)} can’t be the name of a column. Try ${shownName(head.name + "_1")}.`);
          return;
        }
        if (made.has(head.name) || columns.has(head.name)) throw new Mistake(`${shownName(head.name)} already has a place of its own. Use another name here.`);
        columns.set(head.name, { entry, at });
      });
    });
  }
  function cells(entry: Entry & { row: Table }, at: number): number[] {
    const { cells } = entry.row.columns[at];
    const last = cells.findLastIndex((c) => c.trim());
    return cells.slice(0, last + 1).map((cell) => {
      if (!cell.trim()) return NaN;
      const direct = Number(cell.replace("−", "-"));
      if (!Number.isNaN(direct)) return direct;
      const node = read(plain(cell), functions);
      needAll(node, { ...entry, reading: {} });
      const value = compiler.make(node);
      if (value.k !== "num" || value.v === undefined) throw new Mistake(`“${cell}” isn’t a number.`);
      return value.v;
    });
  }
  function fillColumn(column: Column, n: string) {
    column.state = "done";
    values.set(n, fixed([]));
    values.set(n, fixed(cells(column.entry as Entry & { row: Table }, column.at)));
  }
  function drawTable(entry: Entry & { row: Table }) {
    const { row } = entry;
    entry.column = [];
    entry.reading.columns = [];
    let across: number[] = [];
    row.columns.forEach((column, at) => {
      const head = isBlank(column.latex) ? undefined : read(column.latex, functions);
      let made: number[];
      if (!head || (head.t === "name" && columns.get(head.name)?.entry === entry)) {
        if (head) need((head as Node & { t: "name" }).name);
        made = head ? (values.get((head as Node & { t: "name" }).name) as List).v! : cells(entry, at);
      } else {
        // A column that is worked out from the others.
        const missing = [...names(head)].filter((n) => !known(n));
        if (missing.length) throw new Mistake(`${shownName(missing[0])} isn’t defined.`);
        needAll(head, entry);
        const value = compiler.make(head);
        if (value.k !== "list" && value.k !== "num") throw new Mistake("A column has numbers in it.");
        made = value.k === "list" ? whole(value, []) : across.map(() => (value as Num).run([]));
        entry.reading.columns![at] = made.map((v) => written(v));
      }
      if (!at) return (across = made), undefined;
      const lines = across.flatMap((x, i) => (Number.isFinite(x) && Number.isFinite(made[i]) ? [i] : []));
      const points = lines.map((i) => [across[i], made[i]]);
      if (!points.length) return;
      if (column.drag && !space) (entry.reading.lines ??= {})[at] = lines;
      if (column.label) writeLabel(entry, at, column.label, points);
      if (column.joined) {
        entry.flat.push({ as: "lines", at: points });
        entry.solid.push({ as: "lines", at: points.map((p) => [...p, 0]) });
        entry.column!.push(at);
      }
      entry.flat.push({ as: "points", at: points });
      entry.solid.push({ as: "points", at: points.map((p) => [...p, 0]) });
      entry.column!.push(at);
    });
  }

  // A best fit ------------------------------------------------------------------------------
  function fitted(entry: Entry, node: Node & { t: "rel" }) {
    if (entry.reading.fit) return;
    if (node.ops.length > 1) throw new Mistake("A best fit has one “~” in it: y₁ ~ m x₁ + b.");
    const [left, right] = node.args;
    const free = [...names(node)].filter((n) => !known(n) || made.get(n)?.kind === "fit");
    if (free.some((n) => AXES.has(n))) throw new Mistake("Use the names of the table’s columns here: y₁ ~ m x₁ + b.");
    const given = [...names(node)].filter((n) => !free.includes(n));
    uses(entry, [...given, ...calls(node)]);
    if (!given.some((n) => !isConstant(n))) throw new Mistake("A best fit needs a table or a list to go by, such as y₁ ~ m x₁ + b.");
    [...given, ...calls(node)].forEach(need);
    if (!free.length) throw new Mistake("There is nothing to find here: leave a name without a value, such as m.");
    if (free.length > 12) throw new Mistake("There are too many names to find here.");
    const slots = free.map(() => compiler.place());
    const local = new Map<string, Value>(free.map((n, i) => [n, running(slots[i])]));
    const seen = compiler.make(left, local);
    const model = compiler.make(right, local);
    if (seen.k !== "list" && model.k !== "list") throw new Mistake("A best fit needs a list on one side, such as y₁ ~ m x₁ + b.");
    if (seen.k === "point" || model.k === "point" || seen.k === "figure" || model.k === "figure") throw new Mistake("A best fit works on numbers.");
    const found: Fit = fit(seen, model, slots, entry.row.kind === "maths" && entry.row.logs);
    entry.reading.fit = { params: free.map((n, i) => ({ name: n, value: found.params[i] })), r2: found.r2, ...(found.curved ? { curved: true } : {}) };
    free.forEach((n, i) => {
      if (made.get(n)?.entry !== entry) return;
      values.set(n, constant(found.params[i]));
      made.get(n)!.state = "done";
    });
    // The curve it stands for: with x in the place of the one list there is on the right.
    const lists = [...names(right)].filter((n) => values.get(n)?.k === "list");
    if (lists.length !== 1 || !(isName(left) || seen.k === "list")) return;
    entry.reading.fit.over = lists[0];
    const own = new Map<string, Value>([...free.map((n, i): [string, Value] => [n, constant(found.params[i])]), ["x", running(PLACE.x)]]);
    const curve = compiler.make(put(right, lists[0], name("x")), own);
    if (curve.k === "num") drawFlat(entry, { as: "graph", f: curve.run, across: "x" });
  }

  /** Puts what a label's {braces} are worth in it. With x and y, that is where each point is. What can't be worked out stays as it is typed. */
  function writeLabel(entry: Entry, column: number, label: string, at?: readonly number[][]) {
    if (!label.includes("{")) return;
    const points = at ?? entry.flat.flatMap((f) => (f.as === "points" ? f.at : [])).concat(entry.flat.length ? [] : entry.solid.flatMap((f) => (f.as === "points" ? f.at : [])));
    const place = new Map<string, Value>(points.length ? ["x", "y", "z"].slice(0, points[0].length).map((n, k) => [n, fixed(points.map((p) => p[k]))]) : []);
    const parts = label.split(/\{([^{}]*)\}/).map((text, i): string | string[] => {
      if (!(i % 2)) return text;
      try {
        return within(BUDGET / 10, () => {
          const node = read(plain(text), functions);
          needAll(node, { ...entry, reading: {} });
          const value = compiler.make(node, place);
          if (value.k === "list" && value.v) return value.v.map((v) => written(v, 5));
          return value.k !== "figure" && isStill(value) ? textOf(value, 5) : `{${text}}`;
        });
      } catch (e) {
        mistakeOf(e);
        return `{${text}}`;
      }
    });
    const long = Math.max(0, ...parts.map((p) => (typeof p === "string" ? 0 : p.length)));
    const one = (i: number) => parts.map((p) => (typeof p === "string" ? p : (p[i] ?? ""))).join("");
    (entry.reading.labels ??= {})[column] = long > 1 || points.length > 1 ? Array.from({ length: Math.max(long, points.length) }, (_, i) => one(long > 1 ? i : 0)) : one(0);
  }

  // What is drawn ---------------------------------------------------------------------------
  function drawFlat(entry: Entry, flat: Flat) {
    if (!space) entry.flat.push(flat);
    else if (flat.as === "graph") entry.solid.push({ as: "level", f: flat.across === "x" ? (s) => s[PLACE.y] - flat.f(s) : (s) => s[PLACE.x] - flat.f(s) });
    else if (flat.as === "points" || flat.as === "lines") entry.solid.push({ ...flat, at: flat.at.map((p) => [p[0], p[1], p[2] ?? 0]) });
    else if (flat.as === "path") entry.solid.push({ as: "path", at: [flat.x, flat.y, () => 0], over: flat.at, from: flat.from, to: flat.to });
  }
  function draw(entry: Entry & { row: Maths }, node: Node) {
    const free = new Set([...names(node)].filter((n) => !known(n)));
    const has = (...any: string[]) => any.some((n) => free.has(n));
    if (!space && has("z", "u", "v")) return onlyInSpace(entry);
    if (node.t !== "rel") return drawValue(entry, node, free);
    const { ops, args } = node;
    const [left, right] = args;
    if (left.t === "call" && ops.length === 1 && ops[0] === "=" && made.get(left.name)?.entry === entry) return drawFunction(entry, left.name, left.args.length);
    if (entry.reading.name) return drawNamed(entry, entry.reading.name, right);
    if (ops.includes("!=")) throw new Mistake("“≠” can’t be drawn.");
    if (ops.length > 1 && ops.includes("=")) throw new Mistake("Write each equation in a row of its own.");
    if (has("t")) return void (entry.reading.needs = ["t"]);
    if (!free.size) throw new Mistake("There is no x or y in this, so there is nothing to draw.");
    const local = locals(free);
    // y = f(x) and the like, whichever side y is on.
    if (ops.length === 1) {
      for (const [one, other, op] of [[left, right, ops[0]], [right, left, flipped[ops[0]] ?? ops[0]]] as const) {
        if (!isName(one) || !free.has(one.name)) continue;
        const rest = new Set([...names(other)].filter((n) => free.has(n)));
        const only = (...all: string[]) => [...rest].every((n) => all.includes(n));
        if (space && one.name === "z" && op === "=" && only("x", "y", "r", "theta"))
          return branches(compiler.make(other, local)).forEach((f) => entry.solid.push({ as: "surface", f: round(f, rest) }));
        if (!space && one.name === "y" && only("x")) return branches(compiler.make(other, local)).forEach((f) => entry.flat.push({ as: "graph", f, across: "x", ...(op === "=" ? {} : { rel: op }) }));
        if (!space && one.name === "x" && only("y")) return branches(compiler.make(other, local)).forEach((f) => entry.flat.push({ as: "graph", f, across: "y", ...(op === "=" ? {} : { rel: op }) }));
        if (!space && one.name === "r" && op === "=" && only("theta")) return polar(entry, other, compiler.make(other, local));
      }
    }
    if (ops[0] === "=") {
      const whole = minusNode(left, right);
      const touched = touching(isLiteral(right) && !literal(right) ? left : isLiteral(left) && !literal(left) ? right : whole);
      if (touched) {
        const all = branches(compiler.make(whole, local));
        const [there] = all;
        // Where the equation itself has no value, its parts don't count either.
        if (all.length === 1)
          return touched.forEach((part) => branches(compiler.make(part, local)).forEach((f) => (space ? entry.solid : entry.flat).push({ as: "level", f: round((s) => (Number.isNaN(there(s)) ? NaN : f(s)), free) })));
      }
      return branches(compiler.make(whole, local)).forEach((f) => (space ? entry.solid : entry.flat).push({ as: "level", f: round(f, free) }));
    }
    // a < b is b − a > 0.
    const all = ops.map((op, i) => {
      const f = compiler.make(op === "<" || op === "<=" ? minusNode(args[i + 1], args[i]) : minusNode(args[i], args[i + 1]), local);
      return { of: branches(f), strict: op === "<" || op === ">" };
    });
    const most = Math.max(...all.map((a) => a.of.length));
    if (space) for (let i = 0; i < most; i++) entry.solid.push({ as: "body", all: all.map((a) => round(a.of[i % a.of.length], free)) });
    else for (let i = 0; i < most; i++) entry.flat.push({ as: "region", all: all.map((a) => ({ f: round(a.of[i % a.of.length], free), strict: a.strict })) });
  }
  function onlyInSpace(entry: Entry) {
    entry.reading.space = true;
    throw new Mistake("This needs 3D.");
  }
  /** The names that change, at their places. A name with a value of its own keeps it. */
  function locals(free: Iterable<string>) {
    return new Map<string, Value>([...free].filter((n) => Object.hasOwn(PLACE, n)).map((n) => [n, running(PLACE[n as keyof typeof PLACE])]));
  }
  /** One function for each thing in a list: y = [1, 2] x is two lines. */
  function branches(value: Value): Run[] {
    if (value.k === "num") return [value.run];
    if (value.k !== "list") throw new Mistake(`Only numbers can stand here, not a ${value.k === "point" ? "point" : "shape"}.`);
    const n = value.len(scope);
    if (n > MOST_CURVES) throw new Mistake(`That would be ${n} curves. At most ${MOST_CURVES} can be drawn for one row.`);
    if (!n) throw new Mistake("The list is empty.");
    return Array.from({ length: n }, (_, i) => (s: Scope) => value.at(s, i));
  }
  /** With r, θ and the angles in space worked out from x, y and z, where they are used. */
  function round(f: Run, used: ReadonlySet<string>): Run {
    if (!["r", "theta", "rho", "phi"].some((n) => used.has(n))) return f;
    const by = settings.degrees ? 180 / Math.PI : 1;
    return (s) => {
      const [x, y, z] = s;
      const r = Math.hypot(x, y);
      s[PLACE.r] = r;
      s[PLACE.theta] = ((Math.atan2(y, x) + 2 * Math.PI) % (2 * Math.PI)) * by;
      if (space) {
        s[PLACE.rho] = Math.hypot(r, z);
        s[PLACE.phi] = Math.atan2(r, z) * by;
      }
      return f(s);
    };
  }
  function drawFunction(entry: Entry, own: string, params: number) {
    need(own);
    const { starts } = bodies.get(own)!;
    if (starts) {
      // A sequence is as many points.
      if (params > 1) return;
      const from = starts.length ? Math.min(...starts.map((s) => s.at[0])) : 0;
      const at = Array.from({ length: SHOWN + 1 }, (_, i) => from + i).map((n) => [n, (compiler.make({ t: "call", name: own, args: [{ t: "num", v: n }], d: [0] }) as Num).run([])]);
      return drawFlat(entry, { as: "points", at: at.filter((p) => p.every(Number.isFinite)) });
    }
    if (params > 2 || (params === 2 && !space)) return;
    const of = (...args: Node[]) => compiler.make({ t: "call", name: own, args, d: args.map(() => 0) }, locals(["x", "y"]));
    let value: Value;
    try {
      value = of(...[name("x"), name("y")].slice(0, params));
    } catch (e) {
      if (e instanceof TooMuch || params > 1) throw e;
      // f(P) = P.x is for points, and f(L) = L[1] for lists: they are right, but have no graph.
      const works = [{ t: "point" as const, items: [name("x"), name("x")] }, { t: "list" as const, items: [name("x")] }].some((arg) => {
        try {
          return !!of(arg);
        } catch {
          return false;
        }
      });
      if (works) return;
      throw e;
    }
    if (value.k !== "num" && value.k !== "list") return;
    for (const f of branches(value)) params === 2 ? entry.solid.push({ as: "surface", f }) : drawFlat(entry, { as: "graph", f, across: "x" });
  }
  function drawNamed(entry: Entry & { row: Maths }, own: string, right: Node) {
    need(own);
    const value = values.get(own)!;
    if (isLiteral(right)) entry.reading.slider = literal(right);
    else show(entry, value);
    worth(entry, right, value, own);
  }
  function show(entry: Entry, value: Value) {
    if (value.k !== "figure" && isStill(value)) entry.reading.value = textOf(value);
  }

  /** A row that is no equation: a number, a point, a curve in t, a shape. */
  function drawValue(entry: Entry & { row: Maths }, node: Node, free: Set<string>) {
    const running = [...free];
    const value = compiler.make(node, locals(free));
    if (!running.length) {
      show(entry, value);
      return worth(entry, node, value);
    }
    if (value.k === "figure") throw new Mistake("A shape can’t have x or t in it.");
    if (value.k === "point") return path(entry, node, value, running);
    // An expression in x is its graph; one in x and y is a surface.
    const only = (...all: string[]) => running.every((n) => all.includes(n));
    if (only("x")) return branches(value).forEach((f) => (space ? entry.solid.push({ as: "surface", f }) : entry.flat.push({ as: "graph", f, across: "x" })));
    if (only("x", "y", ...(space ? ["r", "theta"] : []))) {
      if (!space && only("y")) throw new Mistake("Write “x =” in front of this to draw it.");
      if (!space) return onlyInSpace(entry);
      return branches(value).forEach((f) => entry.solid.push({ as: "surface", f: round(f, free) }));
    }
    if (!space && only("theta")) return polar(entry, node, value);
    if (only("t")) throw new Mistake("To draw this, use x in the place of t, or write a point, like (cos t, sin t).");
    throw new Mistake("Write an equation, or a point like (cos t, sin t).");
  }
  /** What a value that doesn't change looks like: points, shapes, the area of an integral. */
  function worth(entry: Entry & { row: Maths }, node: Node, value: Value, own?: string) {
    if (value.k === "figure") return figure(entry, value.figure, value.of);
    if (value.k === "point") {
      const at = points(value);
      if (at[0]?.length === 3 && !space) return onlyInSpace(entry);
      drawFlat(entry, { as: "points", at: at.filter((p) => p.every(Number.isFinite)) });
      const { drag } = entry.row;
      const free = (axis: number) => !drag || drag === "xy"[axis];
      // Beside a slider a number stays as it was typed: (a, 2) runs along y = 2, unless it is told to go up and down.
      const items = node.t === "point" ? node.items : [];
      const along = items.map((item) => (isName(item) && slides(item.name) ? { slider: item.name } : inLine(item, items)));
      const slid = !drag && along.some(Boolean);
      const moves = items.map((item, axis) => (isLiteral(item) ? (free(axis) && !slid ? "number" : { stays: literal(item) }) : along[axis] && free(axis) ? along[axis] : isName(item) && along[axis] ? { stays: item.name } : "no"));
      // A number is rewritten with the rest of its row, which must be as plain.
      const by = moves.some((m) => m === "no") ? moves.map((m) => (m === "number" ? "no" : m)) : moves;
      if (by.some((m) => canMove(m as Moves["by"][number])) && !space) entry.reading.moves = { ...(own ? { name: own } : {}), by: by as Moves["by"] };
      return;
    }
    if (node.t === "fn" && node.fn === "cdf" && node.args.length === 3 && !space) {
      // How likely it is to be between two numbers is the area there.
      const of = compiler.make(node.args[0]);
      const [from, to] = node.args.slice(1).map((n) => (compiler.make(n) as Num).v ?? NaN);
      if (of.k !== "figure" || !(from < to)) return;
      const own = compiler.law(of)(scope);
      if (own.whole) return void entry.flat.push({ as: "lines", at: likely(own, from, to), closed: true });
      const [low, high] = [own.at(1e-9), own.at(1 - 1e-9)].map((v, i) => (Number.isFinite(v) ? v : i ? to : from));
      return void entry.flat.push({ as: "area", f: (s) => own.density(s[PLACE.t]), at: PLACE.t, from: Math.max(from, Math.min(low, to)), to: Math.min(to, Math.max(high, from)) });
    }
    if (node.t === "int" && !space) {
      const free = locals([]);
      free.set(node.name, running(PLACE.t));
      const [from, to] = [node.from, node.to].map((n) => (compiler.make(n) as Num).v ?? NaN);
      const body = compiler.make(node.body, free);
      if (body.k === "num" && Number.isFinite(from) && Number.isFinite(to)) entry.flat.push({ as: "area", f: body.run, at: PLACE.t, from: Math.min(from, to), to: Math.max(from, to) });
    }
  }
  /** The slider that a coordinate such as a + 1 or −2a goes with. Not if another has it too: they couldn't both be where the pointer is. */
  function inLine(item: Node, items: readonly Node[]): { slider: string; line: Line } | undefined {
    const [n, ...more] = [...names(item)].filter((name) => !isConstant(name));
    if (!n || more.length || !slides(n) || items.some((other) => other !== item && names(other).has(n))) return;
    const own = locals([]);
    own.set(n, running(PLACE.t));
    const made = compiler.make(item, own);
    if (made.k !== "num") return;
    const at = (v: number) => ((scope[PLACE.t] = v), made.run(scope));
    const plus = at(0);
    const times = at(1) - plus;
    const straight = [-7, 0.3, 40].every((v) => Math.abs(at(v) - (times * v + plus)) <= 1e-9 * (Math.abs(times * v) + Math.abs(plus)));
    return times && straight ? { slider: n, line: [times, plus] } : undefined;
  }
  function slides(n: string) {
    const own = made.get(n);
    return own?.kind === "value" && isLiteral((own.node as Node & { t: "rel" }).args[1]);
  }
  function points(value: Point): number[][] {
    const lists = value.c.filter((c): c is List => c.k === "list");
    const n = lists.length ? Math.min(...lists.map((l) => l.len(scope))) : 1;
    return Array.from({ length: n }, (_, i) => value.c.map((c) => (c.k === "num" ? c.run(scope) : c.at(scope, i))));
  }
  function figure(entry: Entry, kind: string, of: Value[]) {
    if (kind === "circle" || kind === "sphere") {
      const [centre] = points(of[0] as Point);
      const r = (of[1] as Num).run(scope);
      if (kind === "circle")
        return drawFlat(entry, { as: "path", x: (s) => centre[0] + r * Math.cos(s[PLACE.t]), y: (s) => centre[1] + r * Math.sin(s[PLACE.t]), at: PLACE.t, from: 0, to: 2 * Math.PI });
      if (!space) return onlyInSpace(entry);
      const [u, v] = [PLACE.u, PLACE.v];
      return void entry.solid.push({
        as: "sheet",
        at: [(s) => centre[0] + r * Math.cos(s[u]) * Math.sin(s[v]), (s) => centre[1] + r * Math.sin(s[u]) * Math.sin(s[v]), (s) => centre[2] + r * Math.cos(s[v])],
        u: [0, 2 * Math.PI],
        v: [0, Math.PI],
      });
    }
    if (Object.hasOwn(LAWS, kind)) {
      const own = compiler.law({ k: "figure", figure: kind, of })(scope);
      if (own.whole) return drawFlat(entry, { as: "lines", at: likely(own), closed: true });
      return drawFlat(entry, { as: "graph", f: (s) => own.density(s[PLACE.x]), across: "x" });
    }
    if (kind === "histogram" || kind === "dotplot" || kind === "boxplot") {
      const [list, by] = [whole(of[0] as List, scope), (of[1] as Num | undefined)?.run(scope)];
      const chart: Chart = kind === "histogram" ? histogram(list, by) : kind === "dotplot" ? dotplot(list, by) : boxplot(list, by ?? ++boxes);
      entry.reading.says = chart.says;
      if (space) throw new Mistake("This is flat: switch to 2D to see it.");
      if (chart.bars) entry.flat.push({ as: "lines", at: chart.bars, closed: true });
      if (chart.lines) entry.flat.push({ as: "lines", at: chart.lines });
      if (chart.points) entry.flat.push({ as: "points", at: chart.points });
      return;
    }
    if (kind === "rgb" || kind === "hsv") return void (entry.reading.swatch = hexes({ k: "figure", figure: kind, of }, scope));
    if (kind === "tone") {
      const [hz, gain] = of.map((v) => (v.k === "list" ? whole(v, scope) : [(v as Num).run(scope)]).slice(0, 16));
      return void (entry.reading.tone = { hz, gain: gain ?? [1] });
    }
    const at = (of as Point[]).map(points);
    if (at[0]?.[0]?.length === 3 && !space) return onlyInSpace(entry);
    if (kind === "polygon") return drawFlat(entry, { as: "lines", at: at.flat(), closed: true });
    // Lists of ends are as many lines.
    const n = Math.max(...at.map((a) => a.length));
    for (let i = 0; i < Math.min(n, MOST_CURVES); i++) drawFlat(entry, { as: "lines", at: at.map((a) => a[i % a.length]), ...(kind === "vector" ? { arrow: true } : {}) });
  }

  // Curves in t, θ, u and v ---------------------------------------------------------------
  function path(entry: Entry & { row: Maths }, node: Node, value: Point, running: string[]) {
    const flat = value.c.length === 2;
    if (!flat && !space) return onlyInSpace(entry);
    if (running.some((n) => !/^(t|theta|u|v)$/.test(n))) throw new Mistake("Use t to draw a curve with a point: (t, t²).");
    if (running.length > 2 || (running.length === 2 && !(running.includes("u") && running.includes("v")))) throw new Mistake("Use t for a curve, or u and v for a surface.");
    const over = running.map((n) => range(entry, node, n));
    const lists = value.c.filter((c): c is List => c.k === "list");
    const n = lists.length ? Math.min(...lists.map((l) => l.len(scope))) : 1;
    if (n > MOST_CURVES) throw new Mistake(`That would be ${n} curves. At most ${MOST_CURVES} can be drawn for one row.`);
    for (let i = 0; i < n; i++) {
      const [x, y, z = () => 0] = value.c.map((c): Run => (c.k === "num" ? c.run : (s) => c.at(s, i)));
      if (running.length === 2) entry.solid.push({ as: "sheet", at: [x, y, z], u: over[running.indexOf("u")], v: over[running.indexOf("v")] });
      else {
        const at = PLACE[running[0] as "t"];
        if (space) entry.solid.push({ as: "path", at: [x, y, z], over: at, from: over[0][0], to: over[0][1] });
        else entry.flat.push({ as: "path", x, y, at, from: over[0][0], to: over[0][1] });
      }
    }
  }
  function polar(entry: Entry & { row: Maths }, node: Node, value: Value) {
    const by = settings.degrees ? Math.PI / 180 : 1;
    const turn = (2 * Math.PI) / by;
    const [from, to] = names(node).has("theta") ? range(entry, node, "theta") : [0, turn];
    const at = PLACE.theta;
    const set = entry.row.ranges?.theta || limits(node, "theta").some((v) => v !== undefined);
    for (const f of branches(value)) {
      const r = (angle: number) => ((scope[at] = angle), f(scope));
      // A rose that has closed isn't drawn again on top of itself.
      const same = (angle: number, turns: number) => {
        const [a, b] = [r(angle), r(angle + turns * turn)];
        return Object.is(a, b) || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));
      };
      const closed = set ? undefined : [1, 2, 3, 4, 5].find((turns) => [0.05, 0.19, 0.35, 0.59, 0.8].every((share) => same(share * turn, turns)));
      entry.flat.push({ as: "path", x: (s) => f(s) * Math.cos(s[at] * by), y: (s) => f(s) * Math.sin(s[at] * by), at, from, to: closed ? from + closed * turn : to, polar: true });
    }
  }
  /** What t, θ, u or v runs over: as set below the row, as in {0 < t < 3}, or what suits it. */
  function range(entry: Entry & { row: Maths }, node: Node, n: string): [number, number] {
    const round = usesTrig(node, n);
    const turn = settings.degrees ? "360" : TURN;
    const [low, high] = limits(node, n);
    const suits: Range = n === "theta" ? ["0", settings.degrees ? "2160" : "12\\pi"] : round ? ["0", turn] : n === "t" ? ["-10", "10"] : ["-5", "5"];
    const own = entry.row.ranges?.[n];
    const shown: Range = own ?? [low === undefined ? suits[0] : written(low).replace("−", "-"), high === undefined ? suits[1] : written(high).replace("−", "-")];
    (entry.reading.ranges ??= []).push({ name: n, range: shown });
    const ends = shown.map((end, i) => {
      if (!own && [low, high][i] !== undefined) return [low, high][i]!;
      const end_ = isBlank(end) ? undefined : read(end, functions);
      if (!end_) throw new Mistake(`Write what ${shownName(n)} goes from and to.`);
      needAll(end_, entry);
      const value = compiler.make(end_);
      if (value.k !== "num" || value.v === undefined || !Number.isFinite(value.v)) throw new Mistake(`${shownName(n)} must go from one number to another.`);
      return value.v;
    });
    if (!(ends[0] < ends[1])) throw new Mistake(`${shownName(n)} must end after it starts.`);
    return [ends[0], ends[1]];
  }
  /** The ends that restrictions such as {0 < t < 3} give a name. */
  function limits(node: Node, n: string): [number | undefined, number | undefined] {
    let [low, high]: (number | undefined)[] = [undefined, undefined];
    const visit = (at: Node) => {
      if (at.t === "cases" && at.cases.length === 1 && at.cases[0].when?.t === "rel") {
        const { ops, args } = at.cases[0].when;
        ops.forEach((op, i) => {
          for (const [one, other, o] of [[args[i], args[i + 1], op], [args[i + 1], args[i], flipped[op] ?? op]] as const) {
            if (!isName(one, n) || [...names(other)].some((x) => !known(x))) continue;
            const end = compiler.make(other);
            if (end.k !== "num" || end.v === undefined) continue;
            if (o === ">" || o === ">=") low = Math.max(low ?? -Infinity, end.v);
            if (o === "<" || o === "<=") high = Math.min(high ?? Infinity, end.v);
          }
        });
      } else if (at.t === "op" || at.t === "point") parts(at).forEach(visit);
    };
    visit(node);
    return [low, high];
  }
  function usesTrig(node: Node, n: string): boolean {
    if (node.t === "fn" && TRIG.test(node.fn) && names(node).has(n)) return true;
    return parts(node).some((p) => usesTrig(p, n));
  }
}

/** What went wrong, for the person. Anything else than a mistake of theirs is one of ours. */
export function mistakeOf(e: unknown): string {
  if (e instanceof Mistake) return e.message;
  // As deep as the computer can go.
  if (e instanceof RangeError) return "This is too complicated to work out.";
  throw e;
}

/**
 * (x − y)² = 0 never goes below 0, so nothing is found by looking for where it
 * changes sign. The things that are 0 there do: x − y. Undefined when there is
 * no even power in the way.
 */
function touching(node: Node): Node[] | undefined {
  if (node.t === "neg") return touching(node.a);
  if (node.t === "fn" && node.fn === "abs") return touching(node.args[0]) ?? [node.args[0]];
  if (node.t !== "op") return;
  if (node.op === "^") return node.b.t === "num" && node.b.v > 0 && !(node.b.v % 2) ? (touching(node.a) ?? [node.a]) : undefined;
  if (node.op === "/") return touching(node.a);
  if (node.op !== "*") return;
  const [a, b] = [touching(node.a), touching(node.b)];
  const changes = (n: Node) => names(n).size > 0;
  return a || b ? [...(a ?? [node.a]), ...(b ?? [node.b])].filter(changes) : undefined;
}

/** What a value looks like as a row, or nothing if it has none. */
function rowOf(value: Value): string | undefined {
  const all = value.k === "num" ? [value] : value.k === "point" ? value.c : value.k === "list" ? [value] : [];
  const numbers = all.flatMap((v) => (v.k === "num" ? [v.v ?? NaN] : (v.v ?? [NaN])));
  if (value.k === "figure" || numbers.some((v) => !Number.isFinite(v))) return;
  const listed = (items: string[]) => `\\left[${items.join(",")}\\right]`;
  if (value.k === "num") return latexOf(value.v!);
  if (value.k === "list") return listed(value.v!.map((v) => latexOf(v)));
  const lists = value.c.filter((c): c is List => c.k === "list");
  const one = (i: number) => `\\left(${value.c.map((c) => latexOf(c.k === "num" ? c.v! : c.v![i])).join(",")}\\right)`;
  return lists.length ? listed(Array.from({ length: Math.min(...lists.map((l) => l.v!.length)) }, (_, i) => one(i))) : one(0);
}
/** Whether a tree has cases in it, by which something that uses itself can end. */
const cases = (node: Node): boolean => node.t === "cases" || parts(node).some(cases);

/** What something is worth, for the row and for the teacher. */
function textOf(value: Value, digits = 10): string {
  if (value.k === "num") return written(value.v ?? NaN, digits);
  if (value.k === "figure") return "";
  const some = <T>(all: T[], show: (one: T) => string) => `[${all.slice(0, 20).map(show).join(", ")}${all.length > 20 ? `, … (${all.length} in all)` : ""}]`;
  if (value.k === "list") return some(value.v ?? [], (v) => written(v, Math.min(digits, 6)));
  const lists = value.c.filter((c): c is List => c.k === "list");
  const one = (i: number) => `(${value.c.map((c) => written(c.k === "num" ? (c.v ?? NaN) : (c.v?.[i] ?? NaN), Math.min(digits, 6))).join(", ")})`;
  return lists.length ? some(Array.from({ length: Math.min(...lists.map((l) => l.v?.length ?? 0)) }, (_, i) => i), one) : one(0);
}
