import { describe, expect, test } from "vitest";
import { advice, checkDiagram, summary } from "./check";
import { examples, mast, tangent } from "./examples";
import { dragTo, nudge, spotOf } from "./drag";
import { fit, frameOf, isEqual, ticks, trace } from "./frame";
import { placeLabels } from "./labels";
import { paddingOf } from "./lay";
import { createModel, Problems, samples } from "./model";

const problems = (input: any): string[] => {
  try {
    checkDiagram(input);
  } catch (e) {
    if (e instanceof Problems) return e.list;
    throw e;
  }
  return [];
};
const dot = { name: "P", at: ["a", 0], dot: true };
const slider = { name: "a", label: "A", min: 0, max: 10, value: 5 };
const small = (more: object = {}) => ({ title: "T", alt: "A dot.", controls: [slider], points: [dot], ...more });
const line = (more: object = {}) => ({ type: "line", points: [[0, 0], ["a", 1]], ...more });

describe("checking", () => {
  test.each(Object.entries(examples))("the %s example passes", (_, example) => {
    const { model, ignored } = checkDiagram(example);
    expect(ignored).toEqual([]);
    expect(createModel(model.diagram).evaluate(model.start).shapes.length).toBeGreaterThan(2);
  });
  test.each<[string, object, RegExp]>([
    ["an unknown name", { shapes: [line({ points: [[0, 0], ["b", 1]] })] }, /shapes\[0\] \(line\): There is nothing called b/],
    ["an unknown point", { shapes: [line({ points: ["Q", "P"] })] }, /no point called Q/],
    ["a cycle", { values: [{ name: "b", expr: "c + a" }, { name: "c", expr: "b" }] }, /depends on itself \(b → c → b\)/],
    ["two things with one name", { points: [dot, { ...dot, name: "a" }] }, /a is the name of two things/],
    ["a name that is taken", { values: [{ name: "pi", expr: "3" }] }, /pi is already/],
    ["a name that isn't one", { values: [{ name: "constructor()", expr: "3" }] }, /can’t be a name/],
    ["hostile text", { values: [{ name: "b", expr: 'constructor.constructor("alert(1)")()' }] }, /can’t be used here/],
    ["a value with nothing under the root", { values: [{ name: "h", expr: "sqrt(8^2 - a^2)" }], shapes: [line({ points: [[0, 0], [0, "h"]] })] }, /h has no value when a = 8\.\d+.*Narrow/],
    ["a division by zero in a label", { shapes: [line({ label: "{{1/a}}" })] }, /1\/a has no value when a = 0/],
    ["a start outside the range", { controls: [{ ...slider, value: 12 }] }, /value 12 must be from min 0 to max 10/],
    ["a control without a way to use it", { controls: [{ ...slider, label: undefined }] }, /give it a label.*or name it in the drag/],
    ["a control that does nothing", { controls: [slider, { ...slider, name: "b" }] }, /nothing on the diagram changes with it/],
    ["a point that can't be dragged there", { controls: [slider, { ...slider, name: "b" }], points: [{ ...dot, drag: ["b"] }], shapes: [line({ points: [[0, 0], ["b", 1]] })] }, /can’t change b/],
    ["bad maths", { notes: ["$\\frac{1$"] }, /can’t be typeset/],
    ["a single brace", { notes: ["a is {a}"] }, /\{\{a\}\}/],
    ["a dollar alone", { notes: ["$x is a"] }, /\$ is missing its partner/],
    ["an unknown shape", { shapes: [{ type: "star" }] }, /must be one of line, polygon/],
    ["an unknown colour", { shapes: [line({ color: "pink" })] }, /must be one of ink/],
    ["a curve without ends", { shapes: [{ type: "curve", y: "x" }] }, /give from and to, or view\.x/],
    ["a curve out of sight", { shapes: [{ type: "curve", y: "x + 100", from: 0, to: 1 }], view: { x: [0, 10], y: [0, 2] } }, /none of it is in view/],
    ["a curve's variable that is taken", { shapes: [{ type: "curve", of: "a", y: "a", from: 0, to: 1 }] }, /another|own variable/],
    ["too many copies", { shapes: [line({ repeat: ["i", 1, "100*a"] })] }, /more than 240 copies/],
    ["a tiny start", { controls: [{ ...slider, min: 0, max: 1000, value: 5 }], shapes: [{ type: "circle", center: [0, 0], r: "a" }] }, /fills only/],
    ["no title", { title: "" }, /title: is missing/],
    ["too much", { shapes: Array(60).fill(line()) }, /keep it to 40/],
  ])("%s is refused, and says why", (_, more, why) => expect(problems(small(more)).join("\n")).toMatch(why));
  test("everything wrong is told at once, up to a limit", () => {
    expect(problems(small({ title: "", alt: "", shapes: [line({ color: "x" })] }))).toHaveLength(3);
    expect(problems(small({ values: Array.from({ length: 20 }, (_, i) => ({ name: "v" + i, expr: "zz" })) })).at(-1)).toMatch(/and 12 more/);
  });
  test("what is hidden where it has no value passes, and so does a curve with a gap", () => {
    expect(problems(small({ shapes: [line({ label: "{{1/a}}", show: "a > 0" }), { type: "curve", from: -5, to: 5, y: "1/x" }] }))).toEqual([]);
  });
  test("small slips are mended or passed over", () => {
    const { diagram, ignored } = checkDiagram({ ...small(), shapes: JSON.stringify([line({ width: 3 })]), notes: ["$\frac{1}{2}a$"], colour: 1 });
    expect(diagram.shapes).toHaveLength(1);
    expect(diagram.notes[0].text).toBe("$\\frac{1}{2}a$");
    expect(ignored).toEqual(["shapes[0].width", "colour"]);
    expect(diagram.controls[0].step).toBe(0.1);
  });
  test("the teacher is told what comes out", () => {
    expect(summary(checkDiagram(mast).model)).toEqual({ "d = 6": { h: 8 }, "d = 2": { h: 9.798 }, "d = 9.5": { h: 3.1225 } });
  });
});

describe("text", () => {
  const note = (text: string, a: number, control: object = slider) => checkDiagram(small({ controls: [control], notes: [text] })).model.evaluate({ a }).notes[0]!;
  const signed = { ...slider, min: -10, step: 1 };
  test("signs read as they are written by hand", () => {
    expect(note("$x + {{a}}$", -2, signed).plain).toMatch(/x − ?\s*2/);
    expect(note("$x - {{a}}$", -2, signed).plain).toMatch(/x \+ ?2/);
    expect(note("$-{{a}}$", -2, signed).plain).toBe("2");
    expect(note("${{a}}^2$", -2, signed).plain).toContain("(−2)");
    expect(note("$3 \\cdot {{a}}$", -2, signed).plain).toContain("(−2)");
  });
  test("a rounded number isn't said to be equal", () => {
    expect(note("$r = {{sqrt(a)|1}}$", 4).plain).toContain("=");
    expect(note("$r = {{sqrt(a)|1}}$", 5).plain).toMatch(/≈ ?2\.2/);
    expect(note("${{sqrt(a)|1}}^2 = {{a}} = {{a}}$", 5).plain).toMatch(/≈.*=/);
  });
  test("amounts of money are words", () => {
    expect(note("From $5 to ${{a}} at ${{2*a}}", 5).plain).toBe("From $5 to $5.0 at $10.0");
    expect(note("$a = {{a}}$ costs $5", 5).plain).toMatch(/^a ?= ?5\.0 costs \$5$/);
  });
  test("a note keeps its decimals and never writes HTML", () => {
    const { model } = checkDiagram(small({ notes: ["n = {{a}} <img src=x> **b**", "$\\dfrac{ {{a}} }{2}$"] }));
    const { notes } = model.evaluate({ a: 5 });
    expect(notes[0]!.html).toContain("n = 5.0 &#60;img");
    expect(notes[0]!.html).toContain("<strong>b</strong>");
    expect(notes[1]!.plain).toMatch(/^\( ?5.0 ?\)\/\(2\)$/);
  });
});

describe("the view", () => {
  test("holds everything the controls can reach, and stays still", () => {
    const { model } = checkDiagram(mast);
    const { x, y } = frameOf(model);
    expect(x).toEqual([-1, 11]);
    expect(y[0]).toBe(0);
    expect(y[1]).toBeGreaterThan(9.7);
  });
  test("an asymptote doesn't flatten the rest", () => {
    const { model } = checkDiagram(small({ shapes: [{ type: "curve", y: "1/x", from: -5, to: 5 }], view: { axes: true } }));
    const { y } = frameOf(model);
    expect(y[1]).toBeLessThan(40);
    const curve = model.evaluate(model.start).shapes[0] as any;
    expect(trace(curve, y[1] - y[0])).toHaveLength(2);
  });
  test("circles stay round", () => {
    const { model } = checkDiagram(examples.circle);
    expect(isEqual(model)).toBe(true);
    const f = fit(frameOf(model), 340, 420, true, { left: 20, right: 20, top: 20, bottom: 20 });
    expect(f.unit[0]).toBe(f.unit[1]);
    expect(f.back(f.x(2), f.y(0.5))[0]).toBeCloseTo(2);
  });
  test("has the same room beside it as when it was drawn first", () => {
    // Diagrams in chats are laid out anew each time, so the words of a label mustn't change either.
    const { model } = checkDiagram(small({ points: [{ ...dot, at: [0, 0], label: "$\\sin\\theta$" }, { ...dot, name: "Q" }] }));
    expect(paddingOf(model, frameOf(model), 600)).toEqual({ left: 70, right: 22, top: 28, bottom: 28 });
  });
  test("ticks are round numbers, or parts of π", () => {
    expect(ticks([-1, 1], 0.45).map((t) => t.label)).toEqual(["−1.0", "−0.5", "0", "0.5", "1.0"]);
    expect(ticks([0, 2 * Math.PI], 1.2, true).map((t) => t.label)).toEqual(["0", "π/2", "π", "3π/2", "2π"]);
  });
});

describe("dragging", () => {
  const setup = (input: any) => {
    const { model } = checkDiagram(input);
    return { model, view: fit(frameOf(model), 600, 420, isEqual(model), { left: 20, right: 20, top: 20, bottom: 20 }) };
  };
  test("along an axis, on the control's steps and within its range", () => {
    const { model, view } = setup(mast);
    const to = (x: number) => dragTo(model, "peg", ["d"], model.start, view, { x: view.x(x), y: 0 }).d;
    expect(to(7.6)).toBe(7.5);
    expect(to(40)).toBe(9.5);
    expect(to(-3)).toBe(2);
  });
  test("round a circle and along a curve", () => {
    const round = setup(examples.circle);
    expect(dragTo(round.model, "P", ["a"], round.model.start, round.view, { x: round.view.x(-3), y: round.view.y(0) }).a).toBe(180);
    const { model, view } = setup(tangent);
    expect(dragTo(model, "P", ["a"], model.start, view, { x: view.x(-2), y: view.y(1) }).a).toBe(-2);
  });
  test("anywhere", () => {
    const { model, view } = setup(small({ controls: [{ ...slider, label: undefined }, { ...slider, label: undefined, name: "b" }], points: [{ name: "P", at: ["a + b", "a - b"], drag: ["a", "b"] }] }));
    const next = dragTo(model, "P", ["a", "b"], model.start, view, { x: view.x(10), y: view.y(4) });
    expect(next).toEqual({ a: 7, b: 3 });
  });
  test("arrow keys go the way they point", () => {
    const { model, view } = setup(examples.circle);
    const at = (a: number) => ({ a });
    expect(nudge(model, "P", ["a"], at(0), view, { x: 0, y: -1 }).a).toBe(5);
    expect(nudge(model, "P", ["a"], at(180), view, { x: 0, y: -1 }).a).toBe(175);
    expect(nudge(model, "P", ["a"], at(90), view, { x: 1, y: 0 }).a).toBe(85);
    expect(spotOf(model, "P", at(90), view).y).toBeCloseTo(view.y(1));
  });
});

test("labels keep clear of each other and inside", () => {
  const spots = [{ x: 50, y: 40 }, { x: 50, y: 70 }, { x: 95, y: 40 }];
  const placed = placeLabels([{ key: "a", w: 30, h: 16, spots }, { key: "b", w: 30, h: 16, spots }], [], [], { width: 100, height: 100 });
  const [a, b] = [placed.get("a")!, placed.get("b")!];
  expect(Math.abs(a.y - b.y) >= 16 || Math.abs(a.x - b.x) >= 30).toBe(true);
  for (const p of placed.values()) expect(p.x + 15).toBeLessThanOrEqual(100);
});
test("the settings tried are the same every time and all allowed", () => {
  const { diagram } = checkDiagram(examples.market).model;
  const all = samples(diagram.controls);
  expect(all).toEqual(samples(diagram.controls));
  expect(all.every((s) => s.s % 5 === 0 && (s.cap === 0 || s.cap === 1))).toBe(true);
});

test("the teacher hears of labels that don't fit on a phone", () => {
  for (const example of Object.values(examples)) expect(advice(checkDiagram(example).model)).toEqual([]);
  const triangle = (x: number) => ["bottom", "side", "slope"].map((label, i) => ({ type: "line", label: `The ${label}`, points: [[[x, 0], [x + 1, 0]], [[x, 0], [x, "a/10"]], [[x, "a/10"], [x + 1, 0]]][i] }));
  expect(advice(checkDiagram(small({ points: [], shapes: [0, 3, 6, 9].flatMap(triangle) })).model).join()).toMatch(/On a phone.*“The/);
});
