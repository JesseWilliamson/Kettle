// The teacher on the person's graphing calculator (cloud/TEACHER.md, "Plots"):
// what is on it goes with each message as text, and one tool changes it. What
// the tool asks for is worked out and checked here, on the plot as it was sent.
// The browser then gets only what that changes, and joins it with what the
// person has done meanwhile (lib/plot/hand.ts).
import { z } from "zod";
import { rgb } from "@/lib/draw/palette";
import { describe } from "@/lib/plot/describe";
import { Engine, type Drawn } from "@/lib/plot/engine";
import { endOf } from "@/lib/plot/folders";
import { HIGH, isTeachers, lastPlace, patchOf, putBelow, sameRow, teachersId, viewWith, type CalculatorRef, type CalculatorTurn, type Patch } from "@/lib/plot/hand";
import { logsOf, numberAt, powerOf } from "@/lib/plot/view";
import { nearLine, onGraph } from "@/lib/plot/near";
import { latexOf, written } from "@/lib/plot/numbers";
import { nameLatex, shownName } from "@/lib/plot/read";
import { mistakeOf } from "@/lib/plot/sheet";
import type { View } from "@/lib/plot/curves";
import { CYCLE, emptyPlot, isEmpty, maths, nextColor, readPlot, type Look, type Maths, type Plot, type Row, type Table } from "@/lib/plot/state";
import { partsOf } from "@/lib/schema/chat";
import type { ChatFeature, ToolContext } from "./ai";
import type { StoredMessage } from "./chats";
import { Invalid } from "./errors";
import { CALCULATOR_PROMPT, CALCULATOR_TOOL, COLORS } from "./calculator-prompt";
import { quote } from "./teacher";

// What is asked for -------------------------------------------------------------------
const MOST_STEPS = 20;
const MOST_CALLS = 8;
const MOST_ROWS = 150;
const text = (most: number) => z.string().trim().max(most);
const number = z.number().refine((v) => Number.isFinite(v) && Math.abs(v) < 1e9, "must be an ordinary number");
const span = z.tuple([number, number]).refine(([a, b]) => b - a > 1e-6, "must go from a smaller number to a larger one");
const row = z.number().int().positive();
/** Shown on the plot as it is, so nothing in it can be LaTeX. */
const words = text(60).refine((t) => !/[\\$]/.test(t), "must be plain words or signs such as x², not LaTeX");
const looks = {
  color: z.enum(COLORS).optional(),
  line: z.enum(["solid", "dashed", "dotted"]).optional(),
  hidden: z.boolean().optional(),
  label: words.optional(),
};
const says = {
  formula: text(600).optional(),
  slider: z.tuple([number, number], number).optional(),
  note: text(1000).optional(),
  folder: text(120).optional(),
  table: z.object({ columns: z.array(text(60)).min(2).max(8), rows: z.array(z.array(z.union([z.number().transform(String), text(60)])).max(8)).min(1).max(100) }).optional(),
};
const Step = z.discriminatedUnion("do", [
  z.object({ do: z.literal("add"), ...says, ...looks, in: row.optional() }),
  z.object({ do: z.literal("change"), row, ...says, ...looks }),
  z.object({ do: z.literal("remove"), row: z.union([row, z.literal("mine")]) }),
  z.object({ do: z.literal("mark"), at: z.array(number).min(1).max(3).optional(), row: row.optional(), from: number.optional(), to: number.optional(), label: words.min(1), color: looks.color }),
  z.object({ do: z.literal("view"), x: span.optional(), y: span.optional(), z: span.optional(), space: z.boolean().optional() }),
]);
type Step = z.infer<typeof Step>;
type Of<D extends Step["do"]> = Extract<Step, { do: D }>;
/** Some models fill what they leave out with nothing. */
const given = (v: unknown): unknown =>
  v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== null && (x !== "" || k === "label" || k === "note") && !(Array.isArray(x) && !x.length))) : v;
const Asked = z.object({ shows: text(160).min(1), steps: z.array(z.preprocess(given, Step)).min(1).max(MOST_STEPS) });

const Turn = z.object({
  plot: z.custom<Plot>((v) => typeof v === "object" && v !== null && !Array.isArray(v)).optional(),
  large: z.literal(true).optional(),
  out: z.literal(true).optional(),
  accent: z.string().refine((c) => !!rgb(c)).optional(),
  missed: z.array(z.string().max(20)).max(50).optional(),
});
/** The calculator as it came with the turn. */
function turnOf(input: Record<string, unknown>): CalculatorTurn {
  if (input.calculator == null) return {};
  const { data } = Turn.safeParse(input.calculator);
  if (!data) throw new Invalid("calculator must hold the plot as the calculator keeps it.");
  // What was left out isn't looked at, should it come all the same.
  if (data.out) return { out: true, missed: data.missed };
  return { ...data, ...(data.plot ? { plot: readPlot(data.plot) } : {}) };
}

// Working it out ------------------------------------------------------------------------
const read = (plot: Plot) => new Engine().read(plot);
/** Curves are looked at as on a screen of this many pixels. */
const PIXELS = 800;
const viewOf = ({ x, y }: { x: [number, number]; y: [number, number] }): View => ({ x, y, px: (x[1] - x[0]) / PIXELS, py: (y[1] - y[0]) / PIXELS });
const colorOf = (name: (typeof COLORS)[number]) => (name === "black" ? "$ink" : name === "magenta" ? "$grape" : "$" + name);
const shownRow = (r: Row) => (r.kind === "maths" ? `$${r.latex.replaceAll("$", "")}$` : r.kind === "table" ? "the table" : r.kind === "picture" ? `picture “${r.name.replace(/\s+/g, " ").slice(0, 80)}”` : `“${r.text.replace(/\s+/g, " ").slice(0, 80)}”`);

type Done = { plot: Plot; patch: Patch; changed: string[]; notes: string[] };
/** Does the steps on a plot. All of them work, or none is done and what is wrong with them is thrown. */
export function perform(before: Plot, steps: Step[]): Done {
  let plot = before;
  const wrong: string[] = [];
  const notes: string[] = [];
  const seen: Pick<Patch, "view" | "box"> = {};
  /** Each row by its number, which it keeps until all is done. New ones go on from there. */
  const ids = new Map(before.rows.slice(0, lastPlace(before.rows)).map((r, i) => [i + 1, r.id]));
  const numberOf = (id: string) => [...ids].find(([, own]) => own === id)?.[0];
  const find = (n: number): Row => {
    const found = plot.rows.find((r) => r.id === ids.get(n));
    if (!found) throw new Invalid(`there is no row ${n}`);
    return found;
  };
  /** An axis of powers holds the powers of ten, and is spoken of in the numbers themselves. */
  const logs = () => (plot.space ? { x: false, y: false } : logsOf(plot.settings));
  const above = (name: "x" | "y", ...values: number[]) => {
    if (logs()[name] && values.some((v) => v <= 0)) throw new Invalid(`the ${name}-axis is logarithmic, so ${name} has to be above 0`);
  };
  const swap = (next: Row) => void (plot = { ...plot, rows: plot.rows.map((r) => (r.id === next.id ? next : r)) });
  function add(next: Row, inside?: number) {
    if (plot.rows.length >= MOST_ROWS) throw new Invalid("there are too many rows on it already");
    const folder = inside === undefined ? undefined : find(inside);
    if (folder && folder.kind !== "folder") throw new Invalid(`row ${inside} is no folder`);
    if (folder && next.kind === "folder") throw new Invalid("a folder can’t lie in another");
    const rows = [...plot.rows];
    const last = folder && rows[endOf(rows, rows.indexOf(folder)) - 1];
    plot = { ...plot, rows: putBelow(rows, { ...next, ...(folder ? { in: folder.id } : {}) }, last?.id) };
    ids.set(ids.size + 1, next.id);
  }
  const lookOf = ({ color, line, hidden, label }: Pick<Of<"add">, "color" | "line" | "hidden" | "label">): Partial<Look> => ({
    ...(color ? { color: colorOf(color), tint: undefined } : {}),
    ...(line ? { line: line === "solid" ? undefined : line } : {}),
    ...(hidden !== undefined ? { hidden: hidden || undefined } : {}),
    ...(label !== undefined ? { label: label || undefined } : {}),
  });
  const sliderOf = ([min, max, step]: number[]) => {
    if (!(min < max)) throw new Invalid("slider must go from a smaller number to a larger one");
    return { min, max, ...(step > 0 ? { step } : {}) };
  };
  const tableOf = ({ columns, rows }: NonNullable<Of<"add">["table"]>, old?: Table): Table["columns"] =>
    columns.map((latex, i) => ({ ...(old?.columns[i] ?? { color: i > 1 ? CYCLE[(i - 1) % CYCLE.length] : nextColor(plot.rows) }), latex, cells: rows.map((r) => r[i] ?? "") }));

  const run: { [D in Step["do"]]: (step: Of<D>) => void } = {
    add(step) {
      const kinds = [step.formula, step.note, step.folder, step.table].filter((v) => v !== undefined);
      if (kinds.length !== 1) throw new Invalid("give one of formula, note, folder and table");
      const id = teachersId();
      if (step.note !== undefined) add({ id, kind: "note", text: step.note }, step.in);
      else if (step.folder !== undefined) add({ id, kind: "folder", text: step.folder, ...(step.hidden ? { hidden: true } : {}) }, step.in);
      else if (step.table) {
        const [first, second, ...rest] = tableOf(step.table);
        add({ id, kind: "table", columns: [first, { ...second, ...lookOf(step) }, ...rest] }, step.in);
      } else add({ ...maths(step.formula!, plot.rows), id, ...lookOf(step), ...(step.slider ? { slider: sliderOf(step.slider) } : {}) }, step.in);
    },
    change(step) {
      const old = find(step.row);
      const wants = { maths: ["formula", "slider"], note: ["note"], folder: ["folder"], table: ["table"], picture: [] as string[] }[old.kind];
      const odd = (["formula", "slider", "note", "folder", "table"] as const).find((k) => step[k] !== undefined && !wants.includes(k));
      if (odd) throw new Invalid(`row ${step.row} is a ${old.kind === "maths" ? "formula" : old.kind}, which has no ${odd}`);
      const look = lookOf(step);
      if (old.kind === "note") swap({ ...old, text: step.note ?? old.text });
      else if (old.kind === "folder") swap({ ...old, text: step.folder ?? old.text, ...("hidden" in look ? { hidden: look.hidden } : {}) });
      else if (old.kind === "picture") swap({ ...old, ...("hidden" in look ? { hidden: look.hidden } : {}) });
      else if (old.kind === "table") {
        const columns = step.table ? tableOf(step.table, old) : old.columns;
        swap({ ...old, columns: columns.map((c, i) => (i === 1 ? { ...c, ...look } : i && "hidden" in look ? { ...c, hidden: look.hidden } : c)) });
      } else swap({ ...old, ...look, ...(step.formula !== undefined ? { latex: step.formula } : {}), ...(step.slider ? { slider: sliderOf(step.slider) } : {}) });
    },
    remove(step) {
      const gone = step.row === "mine" ? plot.rows.filter(isTeachers) : [find(step.row)];
      if (gone.some((r) => !isTeachers(r))) throw new Invalid(`row ${step.row} is theirs, so only they can delete it. You can hide it`);
      const left = plot.rows.filter((r) => !gone.includes(r)).map((r) => (gone.some((g) => g.id === r.in) ? ({ ...r, in: undefined } as Row) : r));
      plot = { ...plot, rows: left };
    },
    mark(step) {
      const look: Partial<Look> = { color: step.color ? colorOf(step.color) : nextColor(plot.rows), label: step.label, width: 2 };
      const put = (latex: string, more: Partial<Look> = {}) => add({ ...maths(latex), id: teachersId(), ...look, ...more });
      if (step.from !== undefined || step.to !== undefined) {
        if (step.row === undefined || step.from === undefined || step.to === undefined || !(step.from < step.to)) throw new Invalid("a stretch needs row, from and to, from being smaller");
        above("x", step.from);
        return put(stretch(plot, find(step.row), step.row, step.from, step.to));
      }
      const { at } = step;
      if (!at) throw new Invalid("say where: at, or row with from and to");
      above("x", at[0]);
      if (at.length > 1) above("y", at[1]);
      if (step.row === undefined) {
        if (at.length !== (plot.space ? 3 : 2)) throw new Invalid(`at needs ${plot.space ? "x, y and z in 3D" : "x and y"}, or row beside x`);
        return put(point(at), { dot: "open" });
      }
      if (plot.space) throw new Invalid("in 3D a mark needs at with x, y and z, and no row");
      const [x, y, how] = placeOn(plot, find(step.row), step.row, at, numberOf);
      notes.push(`“${step.label}” is at (${written(x)}, ${written(y)}), ${how}.`);
      put(point([x, y]), { dot: "open" });
    },
    view(step) {
      const space = step.space ?? plot.space;
      if (!step.x && !step.y && !step.z && step.space === undefined) throw new Invalid("say what to show: x, y or space");
      if (step.z && !space) throw new Invalid("z is only seen in 3D: set space to true");
      plot = { ...plot, space };
      if (space && (step.x || step.y || step.z)) {
        const { x, y, z } = plot.box;
        seen.box = { x: step.x ?? x, y: step.y ?? y, z: step.z ?? z };
        plot = { ...plot, box: { ...plot.box, ...seen.box } };
      } else if (step.x || step.y) {
        const along = (name: "x" | "y"): [number, number] | undefined => {
          if (!step[name]) return;
          above(name, ...step[name]);
          return step[name].map((v) => powerOf(logs()[name], v)) as [number, number];
        };
        const [x, y] = [along("x") ?? seen.view?.x ?? plot.view.x, along("y")];
        seen.view = { x, ...(y ? { y } : {}) };
        plot = { ...plot, view: viewWith(plot.view, seen.view, HIGH) };
      }
    },
  };
  steps.forEach((step, i) => {
    try {
      (run[step.do] as (s: Step) => void)(step);
    } catch (e) {
      if (!(e instanceof Invalid)) throw e;
      wrong.push(`Step ${i + 1}: ${e.message}.`);
    }
  });
  if (wrong.length) throw new Invalid(refusal(wrong));

  // As it will be stored, and then read as the calculator will read it.
  plot = readPlot(plot);
  const old = new Map(before.rows.map((r) => [r.id, r]));
  const touched = new Set(plot.rows.filter((r) => !old.has(r.id) || !sameRow(old.get(r.id)!, r)).map((r) => r.id));
  const [was, engine] = [read(before), new Engine()];
  const readings = engine.read(plot);
  const problem = (r: Row, readings: ReturnType<typeof read>) => {
    const { wrong, needs, space } = readings[r.id] ?? {};
    if (space && !plot.space) return "this can only be drawn in 3D: add a view step with space: true";
    if (wrong) return wrong;
    if (needs?.length) return `${needs.map(shownName).join(", ")} ${needs.length > 1 ? "have" : "has"} no value. Add a row for ${needs.length > 1 ? "each" : "it"}, such as ${nameLatex(needs[0])}=1, or if a function was meant, write it as one, such as \\sin(x)`;
  };
  for (const r of plot.rows) {
    let why = problem(r, readings);
    // What was wrong with theirs before is no fault of this.
    if (why && !touched.has(r.id) && old.has(r.id) && problem(old.get(r.id)!, was)) why = undefined;
    if (!why && touched.has(r.id) && !plot.space) why = drawn(engine, r.id, viewOf(plot.view)).wrong;
    if (why) wrong.push(`${touched.has(r.id) ? "Row" : "This would break row"} ${numberOf(r.id)}, ${shownRow(r)}: ${why.replace(/\.$/, "")}.`);
  }
  if (wrong.length) throw new Invalid(refusal(wrong));
  const patch = patchOf(before, plot, seen);
  if (!patch.put.length && !patch.gone.length && patch.space === undefined && !seen.view && !seen.box) throw new Invalid("That changes nothing: it is all like that already.");

  if (!plot.space) {
    const away = plot.rows.flatMap((r, i) => {
      const look = r.kind === "maths" ? r : r.kind === "table" ? r.columns[1] : undefined;
      if (!look || look.hidden || !touched.has(r.id)) return [];
      const { shapes } = drawn(engine, r.id, viewOf(plot.view));
      return shapes.length && !shapes.some((s) => inSight(s, plot)) ? [i + 1] : [];
    });
    if (away.length) notes.push(`Not in view now: row ${away.join(" and ")}. A view step can show it.`);
  }
  const changed = patch.put.flatMap(({ row, was }) => (was && !isTeachers(row) ? [changeOf(was, row)] : []));
  return { plot, patch, changed, notes };
}
const refusal = (list: string[]) => "Nothing was changed on the calculator. Fix this and send all the steps again:\n- " + list.slice(0, 12).join("\n- ");
const point = (at: number[]) => `\\left(${at.map((v) => latexOf(v, 6)).join(",")}\\right)`;

/** What was done to a row of the person's, for them to read. */
function changeOf(was: Row, now: Row) {
  const [a, b] = [shownRow(was), shownRow(now)];
  if (a !== b) return `Changed your ${a} to ${b}`;
  const hid = (r: Row) => (r.kind === "table" ? !!r.columns[1]?.hidden : r.kind !== "note" && !!r.hidden);
  return hid(was) !== hid(now) ? `${hid(now) ? "Hid" : "Showed"} your ${a}` : `Changed how your ${a} looks`;
}

function drawn(engine: Engine, id: string, view: View): { shapes: Drawn[]; wrong?: string } {
  try {
    return { shapes: engine.flat(id, view) };
  } catch (e) {
    return { shapes: [], wrong: mistakeOf(e) };
  }
}
function inSight(shape: Drawn, { view: { x, y } }: Plot) {
  const inside = (a: number, b: number) => a >= x[0] && a <= x[1] && b >= y[0] && b <= y[1];
  if (shape.as === "points") return shape.at.some(([a, b]) => inside(a, b));
  // Only of curves and points is it said, and a picture is neither.
  if (shape.as === "picture") return true;
  const { at } = shape.path;
  for (let i = 0; i < at.length; i += 2) if (inside(at[i], at[i + 1])) return true;
  return false;
}

/** The place on a row's curve that is meant by one near it, in numbers whatever the axes are. */
function placeOn(plot: Plot, row: Row, n: number, at: number[], numberOf: (id: string) => number | undefined): [x: number, y: number, how: string] {
  const { x, y } = logsOf(plot.settings);
  const [a, b, how] = placeSeen(plot, row, n, at.map((v, i) => powerOf(i ? y : x, v)), numberOf);
  return [numberAt(x, a), numberAt(y, b), how];
}
/** Where it turns or meets something, if that is close. By what is seen: an axis of powers has the powers. */
function placeSeen(plot: Plot, row: Row, n: number, at: number[], numberOf: (id: string) => number | undefined): [x: number, y: number, how: string] {
  const engine = new Engine();
  engine.read(plot);
  const told = (name: "x" | "y", v: number) => written(numberAt(logsOf(plot.settings)[name], v));
  const [w, h] = [plot.view.x[1] - plot.view.x[0], plot.view.y[1] - plot.view.y[0]];
  const graph = (shapes: Drawn[], view: View, x: number) => {
    for (const shape of shapes) {
      const found = onGraph({ row: row.id, look: row as Maths, shape, view }, x);
      if (!found || shape.as !== "line" || shape.graph?.across !== "x") continue;
      const y = engine.value(row.id, shape.graph.curve, x);
      if (y !== undefined) return y;
    }
  };
  let [x, y] = at;
  if (y === undefined) {
    const high = viewOf({ x: [x - w / 2, x + w / 2], y: [-1e6, 1e6] });
    const found = graph(drawn(engine, row.id, high).shapes, high, x);
    if (found === undefined) throw new Invalid(`row ${n} has no height at x = ${told("x", x)}. Give at with x and y`);
    return [x, found, `on row ${n}`];
  }
  const view = viewOf({ x: [x - w / 2, x + w / 2], y: [y - h / 2, y + h / 2] });
  const others = plot.rows.filter((r) => r.kind === "maths" && !r.hidden).map((r) => r.id);
  for (const id of new Set([...others, row.id])) drawn(engine, id, view);
  const { shapes } = drawn(engine, row.id, view);
  const away = (a: number, b: number) => Math.hypot((a - x) / w, (b - y) / h);
  const spot = engine.spots(row.id, new Set(others)).sort((a, b) => away(a.x, a.y) - away(b.x, b.y))[0];
  const onSpot = (): [number, number, string] => [spot.x, spot.y, `where row ${n} ${spot.kind === "turn" ? "turns" : spot.kind === "axis" ? "meets an axis" : "meets " + (other(spot.x, spot.y) ?? "another")}`];
  const other = (a: number, b: number) => {
    const found = others.find((id) => id !== row.id && drawn(engine, id, view).shapes.some((shape) => nearest(shape, id, a, b, 2)));
    return found && `row ${numberOf(found)}`;
  };
  const nearest = (shape: Drawn, id: string, a: number, b: number, within: number) => {
    const s = { w: PIXELS, h: PIXELS, left: view.x[0], top: view.y[1], px: view.px, py: view.py };
    return nearLine([{ row: id, look: row as Maths, shape, view }], s, (a - s.left) / s.px, (s.top - b) / s.py, within);
  };
  if (spot && away(spot.x, spot.y) < 0.003) return onSpot();
  const height = graph(shapes, view, x);
  if (height !== undefined && Math.abs(height - y) / h < 0.002) return [x, height, `on row ${n}`];
  if (spot && away(spot.x, spot.y) < 0.04) return onSpot();
  const near = shapes.map((shape) => nearest(shape, row.id, x, y, 0.1 * PIXELS)).sort((a, b) => (a?.away ?? Infinity) - (b?.away ?? Infinity))[0];
  if (!near) throw new Invalid(`row ${n} doesn’t come near (${told("x", x)}, ${told("y", y)})`);
  return [near.x, near.y, `on row ${n}`];
}

/** The formula of a graph between two places on the x-axis. */
function stretch(plot: Plot, row: Row, n: number, from: number, to: number) {
  const engine = new Engine();
  const reading = engine.read(plot)[row.id];
  const view = viewOf(plot.view);
  const shapes = drawn(engine, row.id, view).shapes;
  if (row.kind !== "maths" || plot.space || !shapes.some((s) => s.as === "line" && s.graph?.across === "x" && !s.shade)) throw new Invalid(`row ${n} is no graph over x, so it has no stretch from and to`);
  const own = reading.name ? `y=${nameLatex(reading.name)}\\left(x\\right)` : row.latex;
  return `${own}\\left\\{${latexOf(from, 6)}\\le x\\le${latexOf(to, 6)}\\right\\}`;
}

// The feature ---------------------------------------------------------------------------------
/** How far back what the calculator showed is still taken to be known. */
const KNOWN = 20;
const TAG = "calculator";
const OUT_NOTE =
  "There is a plot on the graphing calculator that they left out of this message, so you can't see what is on it now, your own rows included. Don't say or guess what is there, whatever you knew of it before. You can still add rows with use_calculator: number them from 1.";
const EMPTY_NOTE = "The graphing calculator is empty now.";
/** What the person's messages last said about it, unless the teacher has changed it since. */
function lastSaid(messages: readonly StoredMessage[]): { text: string } | "changed" | undefined {
  for (const m of messages.slice(-KNOWN).reverse()) {
    if (m.calculator) return "changed";
    const attached = partsOf(m.drawing).plot?.text;
    if (attached) return { text: quote(TAG, attached) };
    const at = m.context?.lastIndexOf(`<${TAG}>`) ?? -1;
    if (at >= 0) return { text: m.context!.slice(at, m.context!.indexOf(`</${TAG}>`, at) + TAG.length + 3) };
    if (m.context?.includes(EMPTY_NOTE)) return;
  }
}

export function calculatorFeature(): ChatFeature {
  /** The plot as each reply has it so far, and how often that called the tool. */
  const working = new WeakMap<object, { plot: Plot; calls: number }>();

  function run(input: Record<string, unknown>, ctx: ToolContext) {
    const turn = turnOf(ctx.input);
    if (turn.large) throw new Invalid("There is too much on their calculator to change it from here. Tell them what to type instead.");
    const now = working.get(ctx.reply) ?? { plot: turn.plot ?? emptyPlot(), calls: 0 };
    working.set(ctx.reply, now);
    if (++now.calls > MOST_CALLS) throw new Invalid("That is enough for one reply. Go on without the calculator.");
    const asked = Asked.safeParse(input);
    if (!asked.success)
      throw new Invalid(
        refusal(asked.error.issues.map(({ path: [first, step, ...rest], message }) => (first === "steps" && typeof step === "number" ? `Step ${step + 1}${rest.length ? ", " + rest.join(".") : ""}: ${message}` : `${[first, step].filter((p) => p !== undefined).join(".")}: ${message}`))),
      );
    const { plot, patch, changed, notes } = perform(now.plot, asked.data.steps);
    now.plot = plot;
    const all = [...(ctx.reply.calculator?.changed ?? []), ...changed];
    const ref: CalculatorRef = { plot, shows: asked.data.shows, ...(all.length ? { changed: all } : {}) };
    ctx.reply.calculator = ref;
    ctx.emit({ type: "calculator", ref, patch });
    return [...notes, turn.out ? "What you have put on the calculator in this reply, quoted and HTML-escaped. Theirs isn't listed, because they left it out:" : "On the calculator now, quoted and HTML-escaped:", quote(TAG, describe(plot, read(plot), turn.accent))].join("\n");
  }

  return {
    prompt: CALCULATOR_PROMPT,
    tools: [{ ...CALCULATOR_TOOL, run, label: ({ shows }, output) => ({ label: output ? "Used the calculator" : "Tried the calculator", detail: typeof shows === "string" ? shows : undefined }) }],
    check: (input) => void turnOf(input),
    async begin({ chat, input }) {
      const { plot = emptyPlot(), large, out, accent, missed = [] } = turnOf(input);
      const said = lastSaid(chat.messages);
      const lines: string[] = [];
      if (missed.length) {
        const names = missed.map((id) => ({ view: "what is in view", space: "2D or 3D" })[id] ?? (plot.rows.some((r) => r.id === id) ? `row ${plot.rows.findIndex((r) => r.id === id) + 1}` : out ? "a row" : "a row they have deleted"));
        lines.push(`Your last change to this wasn't made on the calculator, because they had changed it themselves meanwhile: ${[...new Set(names)].join(", ")}.`);
      }
      if (out) lines.push(OUT_NOTE);
      else if (large) lines.push("There is too much on the graphing calculator to list here. They can send it with a message.");
      else if (isEmpty(plot)) {
        if (said) lines.push(EMPTY_NOTE);
      } else if (!(input.drawing as { kind?: string; plot?: unknown } | undefined)?.plot && (input.drawing as { kind?: string } | undefined)?.kind !== "plot") {
        const now = quote(TAG, describe(plot, read(plot), accent));
        if (said === undefined || said === "changed" || said.text !== now) lines.push("On the graphing calculator now. They didn't send it with this message, but they have it in front of them. Quoted and HTML-escaped:\n" + now);
      }
      return lines.length ? { context: lines.join("\n\n") } : undefined;
    },
  };
}
