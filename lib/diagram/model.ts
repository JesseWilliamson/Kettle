// A diagram made ready to run: its names in an order that works, its
// expressions compiled, and evaluate(), which turns the controls' values into
// what to draw. Used by the check on the server and by the drawing.
import type { Color, Control, Diagram, Place, Shape } from "@/lib/schema/diagram";
import { compile, Mistake, namesIn, parse, withLocal, type Entry, type Memory, type Scope } from "./expression";
import { fill, observe, readText, type Filled, type Text } from "./text";

/** What is wrong with a diagram: a line for each thing. */
export class Problems extends Error {
  readonly list: string[];
  constructor(list: string[]) {
    super(list.join("\n"));
    this.list = list;
  }
}
/** The controls' values, by name. */
export type State = Record<string, number>;
/** Formulas the learner has changed, by function name. */
export type Edits = Record<string, string>;

export type XY = [number, number];
export type Style = { color: Color; dashed?: boolean; fill?: boolean };
export type Drawn = { key: string; style: Style; label?: Filled & { at: XY } } & (
  | { type: "line"; points: XY[]; arrow?: boolean; extend?: boolean }
  | { type: "polygon"; points: XY[]; box?: boolean }
  | { type: "circle"; center: XY; r: number }
  | { type: "arc"; center: XY; r: number; from: number; to: number }
  | { type: "angle"; points: [XY, XY, XY] }
  | { type: "curve"; at: (v: number) => XY; from: number; to: number; /** y is a function of the variable, which is x. */ plain: boolean }
  | { type: "text"; at: XY }
);
export type Dot = { name: string; at: XY; color: Color; dot: boolean; drag?: string[]; label?: Filled };
export type Scene = { shapes: Drawn[]; dots: Dot[]; notes: (Filled | undefined)[] };
/** An expression that has no value where it is needed. */
export type Gap = { where: string; expr: string };

export const MAX_COPIES = 240;
/** Steps to work out the whole drawing once, without its curves. */
const MAX_TOTAL = 400_000;

export type Model = ReturnType<typeof createModel>;

export function createModel(diagram: Diagram, edits: Edits = {}) {
  const problems: string[] = [];
  const attempt = <T>(where: string, run: () => T): T | undefined => {
    try {
      return run();
    } catch (e) {
      if (!(e instanceof Mistake)) throw e;
      problems.push(`${where}: ${e.message}`);
    }
  };
  const memory: Memory = [];
  const slot = () => memory.push(NaN) - 1;
  const entries = new Map<string, Entry>();
  const scope: Scope = { get: (name) => entries.get(name), slot };
  let total = 0;
  const steps: (() => void)[] = [];

  // --- names, each after the ones it needs ---
  type Node = { name: string; where: string; needs: Set<string>; make: () => void };
  const nodes = new Map<string, Node>();
  for (const c of diagram.controls) entries.set(c.name, { kind: "number", slot: slot() });
  for (const v of diagram.values) {
    const where = `values, ${v.name}`;
    const expr = Object.hasOwn(edits, v.name) ? edits[v.name] : v.expr;
    const tree = attempt(where, () => parse(expr));
    if (!tree) continue;
    nodes.set(v.name, {
      name: v.name,
      where,
      needs: namesIn(tree, v.of ? [v.of] : []),
      make() {
        const at = slot();
        if (v.of) {
          const body = compile(tree, withLocal(scope, v.of, at));
          entries.set(v.name, { kind: "function", slot: at, body });
        } else {
          const { run, cost } = compile(tree, scope);
          entries.set(v.name, { kind: "number", slot: at });
          steps.push(() => void (memory[at] = run(memory)));
          total += cost;
        }
      },
    });
  }
  for (const p of diagram.points) {
    const where = `points, ${p.name}`;
    const trees = p.at.map((e) => attempt(where, () => parse(e)));
    if (!trees[0] || !trees[1]) continue;
    nodes.set(p.name, {
      name: p.name,
      where,
      needs: new Set([...namesIn(trees[0]), ...namesIn(trees[1])]),
      make() {
        const at = slot();
        slot();
        const [x, y] = trees.map((t) => compile(t!, scope));
        entries.set(p.name, { kind: "point", slot: at });
        steps.push(() => ((memory[at] = x.run(memory)), (memory[at + 1] = y.run(memory))));
        total += x.cost + y.cost;
      },
    });
  }
  const done = new Set<string>();
  const visit = (node: Node, path: string[]) => {
    if (done.has(node.name)) return;
    if (path.includes(node.name)) {
      problems.push(`${node.where}: it depends on itself (${[...path.slice(path.indexOf(node.name)), node.name].join(" → ")}).`);
      return void done.add(node.name);
    }
    for (const need of node.needs) if (nodes.has(need)) visit(nodes.get(need)!, [...path, node.name]);
    if (done.has(node.name)) return;
    done.add(node.name);
    attempt(node.where, node.make);
  };
  for (const node of nodes.values()) visit(node, []);
  // What follows would only repeat that these names are missing.
  if (problems.length) throw new Problems(problems);

  // --- what is drawn ---
  let gaps: Gap[] = [];
  const num = (where: string, expr: string, inner = scope) =>
    attempt(where, () => {
      const c = compile(parse(expr), inner);
      total += c.cost;
      return () => {
        const v = c.run(memory);
        if (!Number.isFinite(v)) gaps.push({ where, expr });
        return v;
      };
    }) ?? (() => NaN);
  const place = (where: string, p: Place, inner = scope): (() => XY) => {
    if (typeof p !== "string") {
      const [x, y] = [num(where, p[0], inner), num(where, p[1], inner)];
      return () => [x(), y()];
    }
    const found = entries.get(p);
    if (found?.kind !== "point") {
      problems.push(`${where}: there is no point called ${p}. Give a point’s name, or ["x", "y"].`);
      return () => [NaN, NaN];
    }
    return () => {
      const at: XY = [memory[found.slot], memory[found.slot + 1]];
      if (!at.every(Number.isFinite)) gaps.push({ where, expr: p });
      return at;
    };
  };
  const texts: { where: string; text: Text }[] = [];
  const text = (where: string, source: string | undefined, inner = scope, steady = false) => {
    if (!source) return undefined;
    const read = attempt(where, () => readText(source, inner, steady));
    if (!read) return undefined;
    texts.push({ where, text: read });
    return () => {
      for (const l of read.live) if (!Number.isFinite(l.run(memory))) gaps.push({ where, expr: l.source });
      return fill(read, memory);
    };
  };
  const shown = (where: string, expr: string | undefined, inner = scope) => {
    if (!expr) return () => true;
    const run = num(where + ", show", expr, inner);
    return () => run() !== 0;
  };

  const shapes = diagram.shapes.map((s, i) => prepare(s, i));
  function prepare(s: Shape, index: number) {
    const where = `shapes[${index}] (${s.type})`;
    let inner = scope;
    let copies: (() => number[]) | undefined;
    let counter = -1;
    if (s.repeat) {
      const [name, first, last] = s.repeat;
      if (entries.has(name)) problems.push(`${where}, repeat: ${name} already means something else. Count with another letter.`);
      counter = slot();
      inner = withLocal(scope, name, counter);
      const [from, to] = [num(where + ", repeat", first), num(where + ", repeat", last)];
      copies = () => {
        const [a, b] = [Math.ceil(from()), Math.floor(to())];
        if (b - a >= MAX_COPIES) gaps.push({ where: where + ", repeat", expr: `${first} to ${last}, which is more than ${MAX_COPIES} copies` });
        return Array.from({ length: Math.max(0, Math.min(MAX_COPIES, b - a + 1)) || 0 }, (_, k) => a + k);
      };
    }
    const before = total;
    const visible = shown(where, s.show, inner);
    const label = text(where + ", label", s.label, inner);
    const draw = geometry(s, where, inner);
    if (s.repeat) total += (total - before) * 40;
    const style: Style = { color: s.color ?? "ink", ...(s.dashed ? { dashed: true } : {}), ...((s.fill ?? s.type === "rect") ? { fill: true } : {}) };
    const one = (key: string): Drawn | undefined => {
      if (!visible()) return;
      const shape = draw();
      const words = label?.();
      return { key, style, ...shape, ...(words ? { label: { ...words, at: anchor(shape) } } : {}) } as Drawn;
    };
    return () => {
      if (!copies) return [one(String(index))];
      return copies().map((n) => {
        memory[counter] = n;
        return one(index + ":" + n);
      });
    };
  }
  function geometry(s: Shape, where: string, inner: Scope): () => any {
    if (s.type === "line" || s.type === "polygon" || s.type === "angle") {
      const places = s.points.map((p) => place(where, p, inner));
      return () => ({ type: s.type, points: places.map((p) => p()), ...(s.type === "line" ? { arrow: s.arrow, extend: s.extend } : {}) });
    }
    if (s.type === "rect") {
      const [a, b] = [place(where, s.from, inner), place(where, s.to, inner)];
      return () => {
        const [[x1, y1], [x2, y2]] = [a(), b()];
        return { type: "polygon", box: true, points: [[x1, y1], [x2, y1], [x2, y2], [x1, y2]] };
      };
    }
    if (s.type === "circle" || s.type === "arc") {
      const center = place(where, s.center, inner);
      const r = num(where + ", r", s.r, inner);
      if (s.type === "circle") return () => ({ type: "circle", center: center(), r: Math.abs(r()) });
      const [from, to] = [num(where + ", from", s.from, inner), num(where + ", to", s.to, inner)];
      return () => ({ type: "arc", center: center(), r: Math.abs(r()), from: from(), to: to() });
    }
    if (s.type === "text") {
      const at = place(where, s.at, inner);
      return () => ({ type: "text", at: at() });
    }
    if (entries.has(s.of)) problems.push(`${where}: ${s.of} already means something else. Name the curve’s own variable with “of”.`);
    const ends = [s.from ?? diagram.view.x?.[0], s.to ?? diagram.view.x?.[1]];
    if (ends.includes(undefined)) {
      problems.push(`${where}: give from and to, or view.x.`);
      return () => ({});
    }
    const [from, to] = [num(where + ", from", ends[0]!, inner), num(where + ", to", ends[1]!, inner)];
    const at = slot();
    const local = withLocal(inner, s.of, at);
    const [x, y] = [s.x ?? s.of, s.y].map((e) => attempt(where, () => compile(parse(e), local)));
    if (!x || !y) return () => ({});
    // Drawn from some hundreds of places.
    total += (x.cost + y.cost) * 200;
    return () => {
      // A copy of a repeated curve is evaluated later, with its own number.
      const kept = s.repeat ? [...memory] : memory;
      return { type: "curve", from: from(), to: to(), plain: !s.x, at: (v: number): XY => ((kept[at] = v), [x.run(kept), y.run(kept)]) };
    };
  }

  const dots = diagram.points.map((p) => {
    const where = `points, ${p.name}`;
    const at = place(where, p.name);
    const visible = shown(where, p.show);
    const label = text(where + ", label", p.label);
    const seen = !!(p.drag || p.dot || p.label);
    return (): Dot | undefined => {
      if (!seen || !visible()) return;
      const words = label?.();
      return { name: p.name, at: at(), color: p.color ?? (p.drag ? "accent" : "ink"), dot: !!(p.drag || p.dot), ...(p.drag ? { drag: p.drag } : {}), ...(words ? { label: words } : {}) };
    };
  });
  const notes = diagram.notes.map((n, i) => {
    const visible = shown(`notes[${i}]`, n.show);
    const words = text(`notes[${i}]`, n.text, scope, true);
    return () => (visible() ? words?.() : undefined);
  });
  const frame = { x: [NaN, NaN] as XY, y: [NaN, NaN] as XY };
  for (const axis of ["x", "y"] as const) {
    const range = diagram.view[axis];
    if (!range) continue;
    const ends = range.map((e) => num(`view.${axis}`, e));
    frame[axis] = [NaN, NaN];
    steps.push(() => void (frame[axis] = [ends[0](), ends[1]()]));
  }
  if (total > MAX_TOTAL) problems.push("The diagram takes too much work to draw. Use fewer repeated shapes, sums and areas.");
  if (problems.length) throw new Problems([...new Set(problems)]);

  const set = (state: State) => {
    for (const c of diagram.controls) memory[(entries.get(c.name) as { slot: number }).slot] = state[c.name] ?? c.value;
    for (const step of steps) step();
  };
  const start: State = Object.fromEntries(diagram.controls.map((c) => [c.name, c.value]));
  function evaluate(state: State): Scene {
    gaps = [];
    set(state);
    return {
      shapes: shapes.flatMap((s) => s()).filter((s): s is Drawn => !!s),
      dots: dots.map((d) => d()).filter((d): d is Dot => !!d),
      notes: notes.map((n) => n()),
    };
  }
  const model = {
    diagram,
    start,
    evaluate,
    /** What had no value the last time it was drawn. */
    gaps: () => gaps,
    /** The range asked for, as of the last evaluation. NaN where none was. */
    view: () => frame,
    /** The worked-out numbers and points, without the functions. */
    numbers(state: State): Record<string, number> {
      set(state);
      const out: Record<string, number> = {};
      for (const v of diagram.values) if (!v.of) out[v.name] = memory[(entries.get(v.name) as { slot: number }).slot];
      return out;
    },
    /** Maths that can't be typeset, as it reads at the start. */
    misprints() {
      set(start);
      return texts.flatMap(({ where, text }) => {
        try {
          fill(text, memory, true);
          return [];
        } catch (e) {
          return [`${where}: the maths can’t be typeset. ${(e as Error).message.replace(/^KaTeX parse error: /, "").slice(0, 160)}`];
        }
      });
    },
    /** Where a point is. */
    where(name: string, state: State): XY {
      set(state);
      const { slot } = entries.get(name) as { slot: number };
      return [memory[slot], memory[slot + 1]];
    },
  };
  // So that live values know how long they get.
  for (const state of samples(diagram.controls)) {
    set(state);
    for (const t of texts) observe(t.text, memory);
  }
  return model;
}

/** Where a shape's label belongs, before it is moved out of the way of others. */
function anchor(s: any): XY {
  if (s.type === "text") return s.at;
  if (s.type === "circle") return [s.center[0], s.center[1] + s.r];
  if (s.type === "arc") return [s.center[0] + s.r * Math.cos((s.from + s.to) / 2), s.center[1] + s.r * Math.sin((s.from + s.to) / 2)];
  if (s.type === "angle") return s.points[1];
  if (s.type === "curve") return [NaN, NaN];
  if (s.type === "polygon") {
    const n = s.points.length;
    return [s.points.reduce((t: number, p: XY) => t + p[0], 0) / n, s.points.reduce((t: number, p: XY) => t + p[1], 0) / n];
  }
  const k = Math.floor((s.points.length - 1) / 2);
  const [a, b] = [s.points[k], s.points[k + 1]];
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

/** A value a control can have: whole steps from where it starts, or an end. */
export function settle({ min, max, step, value: start }: Pick<Control, "min" | "max" | "step" | "value">, value: number) {
  const on = Number((start + Math.round((value - start) / step) * step).toPrecision(12));
  // Between the last step and an end, the nearer of the two.
  if (value <= min || on < min) return min;
  if (value >= max || on > max) return max;
  if (max - value < Math.abs(on - value)) return max;
  if (value - min < Math.abs(on - value)) return min;
  return on;
}
/** Settings that stand for all the ones a learner can choose: the start, the
    ends, the corners and an even spread between. Always the same ones. */
export function samples(controls: Control[], count = 150): State[] {
  const start = Object.fromEntries(controls.map((c) => [c.name, c.value]));
  const out: State[] = [start];
  for (const c of controls)
    for (let i = 0; i <= 12; i++) out.push({ ...start, [c.name]: settle(c, c.min + ((c.max - c.min) * i) / 12) });
  const some = controls.slice(0, 6);
  for (let bits = 0; some.length && bits < 1 << some.length; bits++) out.push({ ...start, ...Object.fromEntries(some.map((c, i) => [c.name, bits & (1 << i) ? c.max : c.min])) });
  // Steps of irrational lengths, so that no two controls move together.
  for (let n = 1; controls.length && out.length < count; n++)
    out.push(Object.fromEntries(controls.map((c, i) => [c.name, settle(c, c.min + (c.max - c.min) * ((n * Math.sqrt([2, 3, 5, 7, 11, 13, 17, 19][i % 8])) % 1))])));
  return out;
}
