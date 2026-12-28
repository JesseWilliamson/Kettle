import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Engine } from "./engine";
import { answer, type Ask } from "./ask";
import { emptyPlot, maths, START, type Maths, type Plot, type Row } from "./state";

/** The worker, in this thread. */
class Here {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror = null;
  private engine = new Engine();
  postMessage(ask: Ask) {
    const data = answer(this.engine, ask);
    setTimeout(() => this.onmessage?.({ data }));
  }
  terminate() {
    this.onmessage = null;
  }
}
let createPad: typeof import("./pad").createPad;
let sliderOf: typeof import("./pad").sliderOf;
let stepped: typeof import("./pad").stepped;
const open = new Set<{ close(): void }>();
beforeEach(async () => {
  vi.stubGlobal("Worker", Here);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("requestAnimationFrame", (run: (now: number) => void) => setTimeout(() => run(performance.now()), 8));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  ({ createPad, sliderOf, stepped } = await import("./pad"));
});
afterEach(() => {
  open.forEach((p) => p.close());
  open.clear();
  vi.unstubAllGlobals();
});
const make = (...latex: string[]) => {
  const rows: Row[] = [];
  for (const one of latex) rows.push(maths(one, rows));
  const changed = vi.fn();
  const pad = createPad({ ...emptyPlot(), rows } as Plot, { changed, drawn() {} });
  open.add(pad);
  const latexes = () => pad.store.getState().plot.rows.map((r) => (r as Maths).latex);
  /** Has the rows read, as the canvas does. */
  const read = async () => {
    const { rows, space, settings, box } = pad.store.getState().plot;
    pad.work.want({ rows, space, settings, box });
    await pad.work.done();
  };
  return { pad, latexes, read, changed, id: (i: number) => pad.store.getState().plot.rows[i].id };
};

test("typing in one row is one step to undo, and another row another", () => {
  const { pad, latexes, id } = make("", "");
  for (const l of ["y", "y=", "y=x"]) pad.setLatex(id(0), l);
  for (const l of ["y", "y=2"]) pad.setLatex(id(1), l);
  pad.undo();
  expect(latexes()).toEqual(["y=x", ""]);
  pad.undo();
  expect(latexes()).toEqual(["", ""]);
  expect(pad.store.getState()).toMatchObject({ canUndo: false, canRedo: true });
  pad.redo();
  pad.redo();
  expect(latexes()).toEqual(["y=x", "y=2"]);
});
test("where the person looks is a step of its own, and undoing a formula leaves it", () => {
  const { pad, latexes, id, changed } = make("y=x");
  const at = (left: number) => ({ view: { ...START, x: [left, left + 20] as [number, number] } });
  const left = () => pad.store.getState().plot.view.x[0];
  pad.setLatex(id(0), "y=2x");
  // A drag, another, and a turn of the wheel in three parts.
  for (const [x, as] of [[-9, "hand 1"], [-8, "hand 1"], [-5, "hand 2"], [-4, "wheel"], [-3, "wheel"], [-2, "wheel"]] as const) pad.look(at(x), as);
  pad.setLatex(id(0), "y=3x");
  expect(changed).toHaveBeenCalledTimes(8);
  const seen = () => [latexes()[0], left()];
  const back = Array.from({ length: 5 }, () => (pad.undo(), seen()));
  expect(back).toEqual([["y=2x", -2], ["y=2x", -5], ["y=2x", -8], ["y=2x", -10], ["y=x", -10]]);
  expect(pad.store.getState().canUndo).toBe(false);
  const on = Array.from({ length: 5 }, () => (pad.redo(), seen()));
  expect(on).toEqual([["y=2x", -10], ["y=2x", -8], ["y=2x", -5], ["y=2x", -2], ["y=3x", -2]]);
});
test("a click that shook the paper is no step, and nobody hears of it", () => {
  const { pad, id, changed } = make("y=x");
  pad.setLatex(id(0), "y=2x");
  pad.undo();
  const { view } = pad.store.getState().plot;
  changed.mockClear();
  pad.look({ view: { ...START, x: [-9.9, 10.1] } }, "hand 1", true);
  expect(pad.store.getState().plot.view.x[0], "it goes with the first pixel").toBe(-9.9);
  expect(changed).not.toHaveBeenCalled();
  pad.unlook("hand 1");
  expect(pad.store.getState()).toMatchObject({ canUndo: false, canRedo: true });
  expect(pad.store.getState().plot.view).toBe(view);
  pad.look({ view: { ...START, x: [-9, 11] } }, "hand 2");
  expect(changed).toHaveBeenCalled();
});
/** Lets a slider that plays go on by one frame. */
const frame = async (latexes: () => string[], i = 0) => {
  const was = latexes()[i];
  await vi.waitFor(() => expect(latexes()[i]).not.toBe(was));
};
test("what is done while a slider plays is one step, not one for every frame", async () => {
  const { pad, latexes, read, id } = make("a=1", "b=2", "y=1");
  await read();
  pad.setLatex(id(2), "y=2");
  pad.play(id(0));
  await frame(latexes);
  for (let i = 1; i <= 8; i++) {
    pad.slide(id(1), 2 + i);
    await frame(latexes);
  }
  pad.play(id(0), false);
  pad.undo();
  expect(latexes()[1]).toBe("b=2");
  pad.undo();
  expect(latexes()).toEqual(["a=1", "b=2", "y=2"]);
  pad.undo();
  expect(latexes()).toEqual(["a=1", "b=2", "y=1"]);
  expect(pad.store.getState().canUndo).toBe(false);
});
test("a finger that scrolls the list over a slider leaves it alone, also while another plays", async () => {
  const { pad, latexes, read, id } = make("a=1", "b=2");
  await read();
  pad.play(id(0));
  await frame(latexes);
  pad.slide(id(1), 7);
  await frame(latexes);
  pad.unslide(id(1));
  expect(latexes()[1]).toBe("b=2");
});
test("another number typed gives a slider its own ends back", async () => {
  const { pad, read, id } = make("a=1000");
  await read();
  pad.slide(id(0), 990);
  await read();
  expect(pad.store.getState().reach[id(0)]).toMatchObject({ max: 1000 });
  pad.setLatex(id(0), "a=2");
  expect(pad.store.getState().reach).toEqual({});
});
test("moving the paper while a slider plays is one step beside its own", async () => {
  const { pad, latexes, read, id } = make("a=0");
  await read();
  pad.play(id(0));
  for (let i = 1; i <= 5; i++) {
    const was = latexes()[0];
    await vi.waitFor(() => expect(latexes()[0]).not.toBe(was));
    pad.look({ view: { ...START, x: [-10 + i, 10 + i] } }, "hand 1");
  }
  pad.undo();
  expect(pad.store.getState().plot.view).toEqual(START);
  expect(latexes()).not.toEqual(["a=0"]);
  pad.undo();
  expect(latexes()).toEqual(["a=0"]);
  expect(pad.store.getState().canUndo).toBe(false);
});
test("a view that the person didn't move is no step, and stays through undo", () => {
  const { pad, id, changed } = make("y=x");
  pad.setLatex(id(0), "y=2x");
  pad.look({ view: { ...START, x: [0, 5] } });
  expect(changed).toHaveBeenCalledTimes(2);
  pad.undo();
  expect(pad.store.getState().plot.view.x).toEqual([0, 5]);
  pad.home();
  expect(pad.store.getState().plot.view).toEqual(START);
});
test("there is always a row to type in", () => {
  const { pad, latexes, id } = make("y=x");
  pad.remove(id(0), "before");
  expect(latexes()).toEqual([""]);
  pad.undo();
  expect(latexes()).toEqual(["y=x"]);
  pad.clear();
  expect(latexes()).toEqual([""]);
});
test("a new row takes the place of an empty last one", () => {
  const { pad, id } = make("y=x", "");
  pad.addMaths();
  expect(pad.store.getState().plot.rows).toHaveLength(2);
  expect(pad.store.getState().focus?.id).toBe(id(1));
  pad.addTable([["1", "2"]]);
  expect(pad.store.getState().plot.rows.map((r) => r.kind)).toEqual(["maths", "table"]);
});
test("rows are moved and copied", () => {
  const { pad, latexes, id } = make("a=1", "b=2", "c=3");
  pad.move(id(0), {});
  expect(latexes()).toEqual(["b=2", "c=3", "a=1"]);
  pad.duplicate(id(0));
  expect(latexes()).toEqual(["b=2", "b=2", "c=3", "a=1"]);
  expect(new Set(pad.store.getState().plot.rows.map((r) => r.id)).size).toBe(4);
});
test("folders: rows go in and out, and what is done to one counts for all in it", () => {
  const { pad, latexes, id } = make("a=1", "b=2");
  pad.addFolder(id(0));
  const folder = id(1);
  expect(pad.store.getState().focus?.id).toBe(folder);
  pad.addMaths(folder, "c=3");
  pad.addMaths(id(2), "d=4");
  const inside = () => pad.store.getState().plot.rows.flatMap((r) => (r.in === folder && r.kind === "maths" ? [r.latex] : []));
  expect(inside()).toEqual(["c=3", "d=4"]);
  pad.step(id(0), 1);
  expect(inside()).toEqual(["a=1", "c=3", "d=4"]);
  pad.duplicate(folder);
  expect(latexes()).toHaveLength(9);
  pad.remove(id(4));
  expect(latexes()).toHaveLength(5);
  // Going to a row in a closed one opens it.
  pad.patch(folder, { closed: true });
  pad.focus(id(2));
  expect(pad.find(folder)).not.toHaveProperty("closed", true);
  pad.ungroup(folder);
  expect(latexes()).toEqual(["a=1", "c=3", "d=4", "b=2"]);
  expect(inside()).toEqual([]);
  pad.undo();
  expect(inside()).toEqual(["a=1", "c=3", "d=4"]);
  pad.remove(folder);
  expect(latexes()).toEqual(["b=2"]);
});
test("a point that is dragged writes its numbers and its sliders", async () => {
  const { pad, latexes, read, id } = make("(a,2)", "a=1", "P=(3,4)");
  await read();
  pad.drag(id(0), -2.5, 7);
  pad.drag(id(2), 0, -1);
  // The row with the slider isn't touched: its 2 was typed.
  expect(latexes()).toEqual(["(a,2)", "a=-2.5", "P=\\left(0,-1\\right)"]);
});
test("a point that is dragged keeps to the ends and the steps of its slider", async () => {
  const { pad, latexes, read, id } = make("(a,b)", "a=1", "b=1");
  await read();
  const drag = (x: number, y: number) => (pad.drag(id(0), x, y), latexes().slice(1));
  // One that nobody has given ends goes as far as the point does.
  expect(drag(520, -13.37)).toEqual(["a=520", "b=-13.37"]);
  pad.setSlider(id(1), { min: 0, max: 4 });
  pad.setSlider(id(2), { min: -2, max: 3, step: 0.5 });
  expect(drag(5.5, 1.3)).toEqual(["a=4", "b=1.5"]);
  expect(drag(-2.3, 3.3)).toEqual(["a=0", "b=3"]);
  expect(drag(1.2345, -9)).toEqual(["a=1.2345", "b=-2"]);
});
test("a point whose number follows from a slider is dragged by that one", async () => {
  const { pad, latexes, read, id } = make("(3-2a,b+1)", "a=1", "b=1");
  await read();
  const drag = (x: number, y: number) => (pad.drag(id(0), x, y), latexes().slice(1));
  expect(drag(-2, 4.2)).toEqual(["a=2.5", "b=3.2"]);
  pad.setSlider(id(1), { min: 0, max: 4 });
  expect(drag(5, 0)).toEqual(["a=0", "b=-1"]);
  expect(latexes()[0]).toBe("(3-2a,b+1)");
});
test("sliders are added below the row that needs them", async () => {
  const { pad, latexes, read, id } = make("y=mx+b", "y=x");
  await read();
  expect(pad.store.getState().readings[id(0)].needs).toEqual(["m", "b"]);
  pad.addSliders(["m", "b"], id(0));
  expect(latexes()).toEqual(["y=mx+b", "m=1", "b=1", "y=x"]);
});
test("a slider that plays runs between its ends, and is one step to undo", async () => {
  const { pad, latexes, read, id } = make("a=0");
  await read();
  pad.setSlider(id(0), { min: 0, max: 1, time: 0.2, once: true });
  pad.play(id(0));
  await vi.waitFor(() => expect(pad.store.getState().playing.size).toBe(0), 3000);
  expect(latexes()).toEqual(["a=1"]);
  pad.undo();
  expect(latexes()).toEqual(["a=0"]);
});
test("a slider goes out to a value beyond its ends, and stays there when it is moved back", async () => {
  const { pad, latexes, read, id } = make("a=25", "(b,2)", "b=1", "c=25");
  await read();
  const ends = (i: number) => {
    const { plot, readings, reach } = pad.store.getState();
    const { min, max } = sliderOf(plot.rows[i] as Maths, readings[id(i)].slider!, reach[id(i)]);
    return [min, max];
  };
  expect(ends(0)).toEqual([-10, 25]);
  pad.slide(id(0), 22.6);
  await read();
  expect([latexes()[0], ends(0)]).toEqual(["a=22.6", [-10, 25]]);
  pad.drag(id(1), -40, 2);
  pad.drag(id(1), 5, 2);
  await read();
  expect([latexes()[2], ends(2)]).toEqual(["b=5", [-40, 10]]);
  // It plays on from there, and doesn't jump.
  pad.play(id(0));
  await vi.waitFor(() => expect(latexes()[0]).not.toBe("a=22.6"));
  expect(Number(latexes()[0].slice(2))).toBeGreaterThan(20);
  // Ends that somebody has set stay, and none of this is stored.
  pad.setSlider(id(3), { min: 0, max: 5 });
  expect(ends(3)).toEqual([0, 5]);
  expect((pad.store.getState().plot.rows[0] as Maths).slider).toBeUndefined();
});
test("a slide that wasn't meant leaves no trace, not even in what can be done again", async () => {
  const { pad, latexes, read, id } = make("a=1", "y=x");
  await read();
  pad.setLatex(id(1), "y=2x");
  pad.undo();
  pad.settle();
  pad.slide(id(0), -6.6);
  pad.slide(id(0), -6.5);
  pad.unslide(id(0));
  expect(latexes()).toEqual(["a=1", "y=x"]);
  expect(pad.store.getState()).toMatchObject({ canUndo: false, canRedo: true });
  // Without one going on it does nothing.
  pad.unslide(id(0));
  pad.redo();
  expect(latexes()).toEqual(["a=1", "y=2x"]);
});
test("a point that is taken stops the sliders it goes with, and no others", async () => {
  const { pad, latexes, read, id } = make("(a,2)", "a=1", "b=1");
  await read();
  pad.play(id(1));
  pad.play(id(2));
  await vi.waitFor(() => expect(latexes()[1]).not.toBe("a=1"));
  pad.grasp(id(0));
  expect([...pad.store.getState().playing]).toEqual([id(2)]);
});
test("a best fit takes letters that are free", async () => {
  const { pad, latexes, read, id } = make("m=2");
  pad.addTable([["1", "2"], ["2", "4"]]);
  await read();
  pad.addFit(id(1), (x, n) => `${n("m")}${x}+${n("b")}`);
  expect(latexes().at(-1)).toBe("y_{1}\\sim m_{1}x_{1}+b");
});
test("another plot from outside can't be undone, and isn't a change by the person", () => {
  const { pad, latexes, changed } = make("y=x");
  pad.show({ ...emptyPlot(), rows: [maths("y=3")] });
  expect(latexes()).toEqual(["y=3"]);
  expect(pad.store.getState().canUndo).toBe(false);
  expect(changed).not.toHaveBeenCalled();
});
test("a slider stops at values that read well", () => {
  expect(stepped(1.2345, { min: -10, max: 10 })).toBe(1.2);
  expect(stepped(0.123456, { min: 0, max: 1 })).toBe(0.12);
  expect(stepped(3.3, { min: 1, max: 10, step: 2 })).toBe(3);
  expect(stepped(99, { min: 1, max: 10, step: 2 })).toBe(10);
});
test("an axis of powers shows the same numbers, and undo brings the plain one back", () => {
  const { pad } = make("y=x");
  const plot = () => pad.store.getState().plot;
  pad.look({ view: { x: [1, 100], y: [0, 5], ratio: 1 } });
  pad.axis("x", { log: true });
  expect(plot().view.x).toEqual([0, 2]);
  pad.axis("x", { step: 5 });
  expect(plot().settings.axis).toEqual({ x: { log: true, step: 5 } });
  pad.undo();
  pad.undo();
  expect(plot().view.x[1]).toBeCloseTo(100);
  expect(plot().settings.axis).toBeUndefined();
  pad.axis("y", { pi: true });
  pad.axis("y", { pi: undefined });
  expect(plot().settings.axis).toBeUndefined();
});
test("a point that may only go sideways, and the points of a table", async () => {
  const { pad, latexes, id, read } = make("\\left(1,2\\right)");
  pad.patch<Maths>(id(0), { drag: "x" });
  await read();
  pad.drag(id(0), 3, 9);
  expect(latexes()).toEqual(["\\left(3,2\\right)"]);
  pad.addTable([["1", "2"], ["3", "4"]]);
  const table = id(1);
  const cells = () => (pad.store.getState().plot.rows[1] as Extract<Row, { kind: "table" }>).columns.map((c) => c.cells);
  await read();
  expect(pad.freeIn(table, 1)).toEqual([false, false]);
  pad.column(table, 1, { drag: "y" });
  await read();
  expect(pad.freeIn(table, 1)).toEqual([false, true]);
  pad.dragCell(table, 1, 1, 7, 8);
  expect(cells()).toEqual([["1", "3"], ["2", "8"]]);
});
test("what a best fit leaves over, as points", async () => {
  const { pad, latexes, id, read } = make("");
  pad.addTable([["1", "2"], ["3", "4"], ["4", "6"]]);
  pad.addMaths(undefined, "y_1\\sim mx_1+b");
  await read();
  pad.addResiduals(id(1));
  expect(latexes()[2]).toBe("\\left(x_{1},y_1-\\left(mx_1+b\\right)\\right)");
  await read();
  expect(pad.store.getState().readings[id(2)].value).toMatch(/^\[\(1, /);
});

test("an action does its part each time, also when it is pressed faster than it is read", async () => {
  const { pad, latexes, read, id } = make("a\\to2a", "a=1");
  const stop = pad.store.subscribe(() => void read());
  await read();
  for (let i = 0; i < 4; i++) pad.act(id(0));
  await expect.poll(() => latexes()[1]).toBe("a=16");
  pad.undo();
  expect(latexes()[1]).toBe("a=8");
  stop();
});
test("one that repeats goes on until it is stopped, as one step to undo", async () => {
  const { pad, latexes, read, id } = make("a\\to a+1", "a=1");
  pad.patch<Maths>(id(0), { every: 0.02 });
  const stop = pad.store.subscribe(() => void read());
  await read();
  expect(latexes()[1]).toBe("a=1");
  pad.play(id(0));
  await expect.poll(() => Number(latexes()[1].slice(2))).toBeGreaterThan(4);
  pad.play(id(0));
  await read();
  const now = latexes()[1];
  await new Promise((done) => setTimeout(done, 60));
  expect(latexes()[1]).toBe(now);
  pad.undo();
  expect(latexes()[1]).toBe("a=1");
  stop();
});
