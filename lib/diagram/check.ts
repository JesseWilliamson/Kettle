// Makes a diagram from the teacher's call, or says precisely what is wrong with
// it, all at once, so that it can be put right in one go. Then tries it over the
// whole range of its controls: what passes can't show up broken.
import { COLORS, type Color, type Control, type Diagram, type Place, type Point, type Shape, type Value } from "@/lib/schema/diagram";
import { FUNCTION_NAMES, isName, isTaken, Mistake, parse, compile } from "./expression";
import { extent, frameOf, trace } from "./frame";
import type { Style } from "@/lib/figures/style";
import { crowded } from "./lay";
import { typeset } from "./text";
import { createModel, Problems, samples, settle, type Model, type Scene, type State } from "./model";

export const LIMITS = Object.freeze({ title: 80, alt: 600, label: 160, note: 300, controls: 8, options: 6, values: 30, points: 30, shapes: 40, notes: 6, bytes: 16_000 });
const MOST_PROBLEMS = 8;
type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => !!v && typeof v === "object" && !Array.isArray(v);
const TYPES = ["line", "polygon", "rect", "circle", "arc", "angle", "curve", "text"] as const;

/** TeX whose backslashes were eaten by JSON: a form feed was once \f of \frac. */
const mended = (s: string) =>
  s.replace(/\f/g, "\\f").replace(/[\b]/g, "\\b").replace(/\t(?=[a-z])/g, "\\t").replace(/\r(?=[a-z])/g, "\\r").replace(/\p{Cc}/gu, " ").toWellFormed().trim();

export type Checked = { title: string; diagram: Diagram; model: Model; /** Fields that mean nothing here. */ ignored: string[] };
export function checkDiagram(input: Raw): Checked {
  const problems: string[] = [];
  const ignored: string[] = [];
  const say = (where: string, what: string) => void problems.push(`${where}: ${what}`);
  const only = (where: string, raw: Raw, fields: string[]) => {
    for (const key of Object.keys(raw)) if (!fields.includes(key) && raw[key] !== null) ignored.push(`${where}.${key}`);
  };
  const text = (where: string, value: unknown, max: number): string | undefined => {
    if (value === undefined || value === null || value === "") return undefined;
    if (typeof value !== "string" && typeof value !== "number") return void say(where, "must be text.");
    const clean = mended(String(value));
    if (clean.length > max) say(where, `has ${clean.length} characters; keep it to ${max}.`);
    return clean || undefined;
  };
  const expr = (where: string, value: unknown): string => {
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    if (typeof value === "boolean") return value ? "1" : "0";
    if (typeof value === "string" && value.trim()) return value.trim();
    say(where, value === undefined ? "is missing." : "must be a number or an expression.");
    return "0";
  };
  const maybe = (where: string, value: unknown) => (value === undefined || value === null || value === "" ? undefined : expr(where, value));
  /** A number worked out once, such as 2*pi. */
  const fixed = (where: string, value: unknown): number => {
    const source = expr(where, value);
    try {
      const v = compile(parse(source), { get: () => undefined, slot: () => 0 }).run([]);
      if (Number.isFinite(v)) return v;
      say(where, `${source} isn’t a finite number.`);
    } catch (e) {
      if (!(e instanceof Mistake)) throw e;
      say(where, e.message + " It must be a fixed number.");
    }
    return 0;
  };
  const list = (name: string, value: unknown, max: number): Raw[] => {
    let items = value ?? [];
    if (typeof items === "string") {
      try {
        items = JSON.parse(items);
      } catch {}
    }
    if (!Array.isArray(items)) return say(name, "must be a list."), [];
    if (items.length > max) say(name, `has ${items.length} entries; keep it to ${max}.`);
    return items.slice(0, max).filter((item, i) => isObject(item) || say(`${name}[${i}]`, "must be an object.")) as Raw[];
  };
  const pair = (where: string, value: unknown): [string, string] => {
    if (!Array.isArray(value) || value.length !== 2) return say(where, 'must be two expressions, like ["a", "0"].'), ["0", "0"];
    return [expr(where, value[0]), expr(where, value[1])];
  };
  const place = (where: string, value: unknown): Place => (typeof value === "string" && isName(value.trim()) ? value.trim() : pair(where, value));
  const color = (where: string, value: unknown): { color?: Color } => {
    if (value === undefined || value === null) return {};
    if (COLORS.includes(value as Color)) return { color: value as Color };
    say(where + ".color", `must be one of ${COLORS.join(", ")}.`);
    return {};
  };

  const names = new Set<string>();
  const name = (where: string, value: unknown) => {
    const n = typeof value === "string" ? value.trim() : value;
    if (!isName(n)) say(where, `${JSON.stringify(value) ?? "a missing name"} can’t be a name. Use letters, digits and _, starting with a letter, at most 20.`);
    else if (isTaken(n)) say(where, `${n} is already a constant or a function here. Choose another name.`);
    else if (names.has(n)) say(where, `${n} is the name of two things.`);
    else names.add(n);
    return String(n);
  };

  const title = text("title", input.title, LIMITS.title) ?? (say("title", "is missing."), "");
  const alt = text("alt", input.alt, LIMITS.alt) ?? (say("alt", "is missing."), "");

  const controls = list("controls", input.controls, LIMITS.controls).map((c, i): Control => {
    const where = `controls[${i}]`;
    only(where, c, ["name", "label", "unit", "min", "max", "step", "value", "options", "play"]);
    const base = { name: name(where, c.name), ...pick("label", text(where + ".label", c.label, LIMITS.label)) };
    if (c.options !== undefined && c.options !== null) {
      const options = Array.isArray(c.options) ? c.options.map((o, k) => text(`${where}.options[${k}]`, o, 60) ?? "") : [];
      if (options.length < 2 || options.length > LIMITS.options || options.includes("")) say(where + ".options", `must be 2 to ${LIMITS.options} short texts.`);
      const value = c.value === undefined ? 0 : typeof c.value === "string" && options.includes(c.value) ? options.indexOf(c.value) : fixed(where + ".value", c.value);
      if (!Number.isInteger(value) || value < 0 || value >= options.length) say(where + ".value", "must be the index of an option, from 0.");
      if (!base.label) say(where, "a choice needs a label.");
      return { ...base, kind: "choice", options, min: 0, max: Math.max(1, options.length - 1), step: 1, value };
    }
    if (typeof c.value === "boolean") {
      if (!base.label) say(where, "a switch needs a label.");
      return { ...base, kind: "switch", min: 0, max: 1, step: 1, value: Number(c.value) };
    }
    const [min, max, value] = [fixed(where + ".min", c.min), fixed(where + ".max", c.max), fixed(where + ".value", c.value)];
    if (!(min < max)) say(where, "min must be less than max.");
    else if (value < min || value > max) say(where, `value ${value} must be from min ${min} to max ${max}.`);
    const step = c.step === undefined || c.step === null ? roundStep((max - min) / 100) : fixed(where + ".step", c.step);
    if (!(step > 0) || step > max - min) say(where + ".step", "must be more than 0 and at most the range.");
    return { ...base, kind: "slider", ...pick("unit", text(where + ".unit", c.unit, 20)), min, max, step, value, ...(c.play === true ? { play: true } : {}) };
  });

  const values = list("values", input.values, LIMITS.values).map((v, i): Value => {
    const where = `values[${i}]`;
    only(where, v, ["name", "expr", "edit"]);
    const f = typeof v.name === "string" ? /^\s*([A-Za-z]\w*)\s*\(\s*([A-Za-z]\w*)\s*\)\s*$/.exec(v.name) : null;
    if (f && isTaken(f[2])) say(where, `${f[2]} can’t be a variable. Use another letter.`);
    if (v.edit === true && !f) say(where, 'only a function can be edited. Name it with its variable, like "f(x)".');
    return { name: name(where, f ? f[1] : v.name), ...(f ? { of: f[2] } : {}), expr: expr(where + ".expr", v.expr), ...(v.edit === true && f ? { edit: true } : {}) };
  });

  const points = list("points", input.points, LIMITS.points).map((p, i): Point => {
    const where = `points[${i}]`;
    only(where, p, ["name", "at", "drag", "dot", "label", "color", "show"]);
    const drag = p.drag === undefined || p.drag === null || p.drag === false ? undefined : ((Array.isArray(p.drag) ? p.drag : [p.drag]) as unknown[]);
    if (drag && (!drag.length || drag.length > 2 || drag.some((d) => !controls.some((c) => c.name === d && c.kind === "slider"))))
      say(where + ".drag", "must name the one or two controls with min and max that dragging this point changes.");
    return {
      name: name(where, p.name),
      at: pair(where + ".at", p.at),
      ...(drag ? { drag: drag.map(String) } : {}),
      ...(p.dot === true ? { dot: true } : {}),
      ...pick("label", text(where + ".label", p.label, LIMITS.label)),
      ...color(where, p.color),
      ...pick("show", maybe(where + ".show", p.show)),
    };
  });

  const shapes = list("shapes", input.shapes, LIMITS.shapes).flatMap((s, i): Shape[] => {
    const type = s.type as Shape["type"];
    const where = `shapes[${i}] (${String(type)})`;
    if (!TYPES.includes(type)) return say(`shapes[${i}].type`, `must be one of ${TYPES.join(", ")}.`), [];
    const mine = { line: ["points", "arrow", "extend"], polygon: ["points"], rect: ["from", "to"], circle: ["center", "r"], arc: ["center", "r", "from", "to"], angle: ["points"], curve: ["of", "from", "to", "x", "y"], text: ["at"] }[type];
    only(`shapes[${i}]`, s, ["type", "label", "color", "dashed", "fill", "show", "repeat", ...mine]);
    const look = {
      ...pick("label", text(where + ".label", s.label, LIMITS.label)),
      ...color(where, s.color),
      ...(s.dashed === true ? { dashed: true } : {}),
      ...(typeof s.fill === "boolean" ? { fill: s.fill } : {}),
      ...pick("show", maybe(where + ".show", s.show)),
      ...(s.repeat ? { repeat: repeat(where + ".repeat", s.repeat) } : {}),
    };
    const several = (min: number, max: number) => {
      const given = Array.isArray(s.points) ? s.points : [];
      if (given.length < min || given.length > max) say(where + ".points", min === max ? `must be ${min} places.` : `must be ${min} to ${max} places.`);
      return given.map((p, k) => place(`${where}.points[${k}]`, p));
    };
    if (type === "line") return [{ type, points: several(2, 40), ...(s.arrow === true ? { arrow: true } : {}), ...(s.extend === true ? { extend: true } : {}), ...look }];
    if (type === "polygon") return [{ type, points: several(3, 40), ...look }];
    if (type === "angle") return [{ type, points: several(3, 3), ...look }];
    if (type === "rect") return [{ type, from: place(where + ".from", s.from), to: place(where + ".to", s.to), ...look }];
    if (type === "circle") return [{ type, center: place(where + ".center", s.center), r: expr(where + ".r", s.r), ...look }];
    if (type === "arc") return [{ type, center: place(where + ".center", s.center), r: expr(where + ".r", s.r), from: expr(where + ".from", s.from), to: expr(where + ".to", s.to), ...look }];
    if (type === "text") {
      if (!look.label) say(where, "needs a label: the text to show.");
      return [{ type, at: place(where + ".at", s.at), ...look }];
    }
    const of = s.of === undefined || s.of === null ? "x" : String(s.of);
    if (!isName(of) || isTaken(of)) say(where + ".of", `${of} can’t be a variable.`);
    return [{ type, of, ...pick("from", maybe(where + ".from", s.from)), ...pick("to", maybe(where + ".to", s.to)), ...pick("x", maybe(where + ".x", s.x)), y: expr(where + ".y", s.y), ...look }];
  });
  function repeat(where: string, value: unknown): [string, string, string] {
    if (!Array.isArray(value) || value.length !== 3 || !isName(value[0]) || isTaken(value[0])) return say(where, 'must be a letter, the first number and the last, like ["i", 1, "n"].'), ["i", "1", "1"];
    return [value[0], expr(where, value[1]), expr(where, value[2])];
  }

  const rawNotes = Array.isArray(input.notes) ? input.notes.map((n) => (typeof n === "string" ? { text: n } : n)) : input.notes;
  const notes = list("notes", rawNotes, LIMITS.notes).map((n, i) => {
    only(`notes[${i}]`, n, ["text", "show"]);
    return { text: text(`notes[${i}]`, n.text, LIMITS.note) ?? (say(`notes[${i}]`, "needs text."), ""), ...pick("show", maybe(`notes[${i}].show`, n.show)) };
  });

  const rawView = isObject(input.view) ? input.view : {};
  only("view", rawView, ["x", "y", "axes", "grid", "equal", "xlabel", "ylabel"]);
  const flag = (key: "axes" | "grid" | "equal") => (typeof rawView[key] === "boolean" ? { [key]: rawView[key] as boolean } : {});
  const view: Diagram["view"] = {
    ...(rawView.x ? { x: pair("view.x", rawView.x) } : {}),
    ...(rawView.y ? { y: pair("view.y", rawView.y) } : {}),
    ...flag("axes"), ...flag("grid"), ...flag("equal"),
    ...pick("xlabel", text("view.xlabel", rawView.xlabel, 60)),
    ...pick("ylabel", text("view.ylabel", rawView.ylabel, 60)),
  };
  const known = ["title", "alt", "controls", "values", "points", "shapes", "notes", "view", "base"];
  for (const key of Object.keys(input)) if (!known.includes(key)) ignored.push(key);

  for (const c of controls) if (!c.label && !points.some((p) => p.drag?.includes(c.name))) say(`controls, ${c.name}`, "give it a label to get a slider, or name it in the drag of a point.");
  if (!shapes.length && !points.some((p) => p.drag || p.dot || p.label)) say("shapes", "nothing is drawn.");
  const diagram: Diagram = { alt, controls, values, points, shapes, notes, view };
  if (JSON.stringify(diagram).length > LIMITS.bytes) say("the diagram", "is too big. Show less at once.");
  stop(problems);

  const model = attemptModel(diagram);
  const fixedTexts: [string, string | undefined][] = [
    ...controls.flatMap((c, i): [string, string | undefined][] => [[`controls[${i}].label`, c.label], [`controls[${i}].unit`, c.unit], ...(c.options ?? []).map((o): [string, string] => [`controls[${i}].options`, o])]),
    ["view.xlabel", view.xlabel],
    ["view.ylabel", view.ylabel],
  ];
  for (const [where, words] of fixedTexts)
    try {
      if (words) typeset(words, true);
    } catch (e) {
      say(where, (e as Error).message.replace(/^KaTeX parse error: /, "").slice(0, 160));
    }
  stop([...problems, ...model.misprints(), ...tried(model)]);
  return { title: title.replace(/\s+/g, " "), diagram, model, ignored };
}
const pick = <K extends string, V>(key: K, value: V | undefined) => (value === undefined ? {} : { [key]: value }) as { [k in K]?: V };
function roundStep(size: number) {
  if (!(size > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(size));
  return Number(([5, 2, 1].find((k) => k * power <= size * 1.001)! * power).toPrecision(3));
}
function stop(problems: string[]) {
  if (!problems.length) return;
  const more = problems.length - MOST_PROBLEMS;
  throw new Problems([...problems.slice(0, MOST_PROBLEMS), ...(more > 0 ? [`and ${more} more.`] : [])]);
}
function attemptModel(diagram: Diagram) {
  try {
    return createModel(diagram);
  } catch (e) {
    if (e instanceof Problems) {
      const unknown = e.list.some((p) => /no function called/.test(p));
      stop([...e.list, ...(unknown ? ["The functions are: " + FUNCTION_NAMES.join(", ") + "."] : [])]);
    }
    throw e;
  }
}

// --- trying it over the controls' ranges ---------------------------------
const setting = (controls: Control[], state: State) => {
  const said = controls.map((c) => `${c.name} = ${Number(state[c.name].toPrecision(6))}`).join(", ");
  return said || "the start";
};
/** What someone would see, to tell two settings apart. */
const seen = (scene: Scene) =>
  JSON.stringify([
    scene.shapes.map((s) => (s.type === "curve" ? [s.key, ...Array.from({ length: 12 }, (_, i) => s.at(s.from + ((s.to - s.from) * (i + 0.37)) / 12)).flat(), s.from, s.to, s.label?.plain] : [s])),
    scene.dots,
    scene.notes,
  ]);

function tried(model: Model): string[] {
  const { diagram } = model;
  const { controls } = diagram;
  const problems = new Map<string, string>();
  for (const state of samples(controls)) {
    model.evaluate(state);
    for (const { where, expr } of model.gaps())
      if (!problems.has(where + expr)) problems.set(where + expr, `${where}: ${expr} has no value when ${setting(controls, state)}. Narrow the controls’ ranges, or hide this with show.`);
  }
  if (problems.size) return [...problems.values()];

  const out: string[] = [];
  const bounds = frameOf(model);
  const start = model.evaluate(model.start);
  const tall = bounds.y[1] - bounds.y[0];
  for (const s of start.shapes) {
    if (s.type !== "curve") continue;
    const inside = trace(s, tall, 80, 4).flat().some(([x, y]) => x >= bounds.x[0] && x <= bounds.x[1] && y >= bounds.y[0] && y <= bounds.y[1]);
    if (!inside) out.push(`shapes[${s.key}] (curve): none of it is in view at the start. Check its expression and view.y.`);
  }
  const filled = fills(model);
  if (filled < 0.15) out.push(tooSmall(filled));

  const others = controls.filter((c) => c.kind !== "slider");
  const settings = [model.start, ...others.flatMap((c) => Array.from({ length: c.max + 1 }, (_, v) => ({ ...model.start, [c.name]: v }))), ...samples(controls).slice(-12)];
  for (const c of controls) {
    const matters = settings.some((s) => {
      const views = [c.min, (c.min + c.max) / 2, c.max].map((v) => seen(model.evaluate({ ...s, [c.name]: settle(c, v) })));
      return new Set(views).size > 1;
    });
    if (!matters) out.push(`controls, ${c.name}: nothing on the diagram changes with it. Use it, or leave it out.`);
  }
  for (const p of diagram.points)
    for (const d of p.drag ?? []) {
      const c = controls.find((c) => c.name === d)!;
      const spots = settings.some((s) => String(model.where(p.name, { ...s, [d]: c.min })) !== String(model.where(p.name, { ...s, [d]: settle(c, c.min + (c.max - c.min) * 0.37) })));
      if (!spots) out.push(`points, ${p.name}: dragging it can’t change ${d}, because where it is doesn’t depend on ${d}.`);
    }
  model.evaluate(model.start);
  return out;
}

/** How much of the view, made for all its controls can do, the drawing fills at the start. */
function fills(model: Model) {
  const start = model.evaluate(model.start);
  const [first, bounds] = [extent(start), frameOf(model)];
  model.evaluate(model.start);
  const [wide, tall] = (["x", "y"] as const).map((axis) => (first[axis][1] - first[axis][0]) / (bounds[axis][1] - bounds[axis][0]));
  const share = (wide + tall) / 2;
  // A graph fills its axes, and a point alone has no size to go by.
  return model.diagram.view.x || share === 0 || start.shapes.some((s) => s.type === "curve") ? 1 : share;
}
const tooSmall = (share: number) => `At the start the drawing fills only ${Math.round(100 * share)} % of the view, which has room for the biggest the controls can make it. Narrow their ranges, make the options closer in size, or start on a bigger one.`;

/** What would make a diagram that works better, above all on a phone. */
export function advice(model: Model, live?: Style["live"]): string[] {
  const { controls } = model.diagram;
  const states = [model.start, ...controls.flatMap((c) => (c.kind === "slider" ? [c.min, c.max] : Array.from({ length: c.max + 1 }, (_, v) => v)).map((v) => ({ ...model.start, [c.name]: v })))];
  const labels = crowded(model, states, live);
  const filled = fills(model);
  return [
    ...(filled < 0.4 ? [tooSmall(filled)] : []),
    ...(labels.length > 1
      ? [`On a phone, 340 px wide, there is no room for the labels ${labels.slice(0, 6).map((k) => `“${k}”`).join(", ")}. Put shapes above one another or on a shared corner instead of side by side, narrow the ranges so that everything is bigger, or label fewer things and give the numbers in a note.`]
      : []),
  ];
}

const short = (v: number) => (Number.isFinite(v) ? Number(v.toPrecision(5)) : "no value");
/** The worked-out numbers for the teacher: at the start, and at each control's ends. */
export function summary(model: Model): Record<string, Record<string, number | string>> {
  const numbers = (state: State) => Object.fromEntries(Object.entries(model.numbers(state)).map(([k, v]) => [k, short(v)]));
  if (!model.diagram.values.some((v) => !v.of)) return {};
  const out: Record<string, Record<string, number | string>> = { [setting(model.diagram.controls, model.start)]: numbers(model.start) };
  for (const c of model.diagram.controls.slice(0, 4)) for (const v of [c.min, c.max]) out[`${c.name} = ${short(v)}`] = numbers({ ...model.start, [c.name]: v });
  return out;
}
