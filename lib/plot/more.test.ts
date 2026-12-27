// What the calculator has beyond curves: labels with values, its axes, chance,
// charts, and how things are dragged.
import { describe as group, expect, test } from "vitest";
import { law } from "./chance";
import { end, start, type Path, type View } from "./curves";
import { describe } from "./describe";
import { Engine, type Drawn } from "./engine";
import { axisStep, marks, snappedOn, stepFrom, told } from "./numbers";
import { emptyPlot, readPlot, SETTINGS, type Maths, type Row, type Settings, type Table } from "./state";
import { homeOf, isHome, logsOf, rescaled } from "./view";

const view: View = { x: [-10, 10], y: [-10, 10], px: 0.025, py: 0.025 };
const rowsOf = (rows: (string | Partial<Maths> | Partial<Table>)[]) => rows.map((r, i) => ({ id: "r" + i, kind: "maths", color: "$red", ...(typeof r === "string" ? { latex: r } : r) }) as Row);
function read(rows: Parameters<typeof rowsOf>[0], settings: Partial<Settings> = {}, space = false) {
  const engine = new Engine();
  const plot = { rows: rowsOf(rows), space, settings: { ...SETTINGS, ...settings } };
  const readings = engine.read(plot);
  return { engine, plot, readings, all: Object.values(readings) };
}
const value = (latex: string, ...more: string[]) => {
  const [first] = read([latex, ...more]).all;
  return first.wrong ?? first.value ?? first;
};
const points = (path: Path) => Array.from({ length: path.at.length / 2 }, (_, i) => [path.at[2 * i], path.at[2 * i + 1]]);
const lines = (drawn: Drawn[]) => drawn.flatMap((d) => (d.as === "line" ? [d.path] : []));
const fn = (name: string, inside: string) => `\\operatorname{${name}}\\left(${inside}\\right)`;

group("labels", () => {
  const label = (rows: Parameters<typeof rowsOf>[0]) => read(rows).all[0].labels?.[0];
  test("what stands in braces is worked out", () => {
    expect(label([{ latex: "y=mx", label: "slope {m}" }, "m=1.5"])).toBe("slope 1.5");
    expect(label([{ latex: "y=mx", label: "{round(sqrt(m), 2)} and {pi}" }, "m=2"])).toBe("1.41 and 3.1416");
    expect(label([{ latex: "\\left(1,2\\right)", label: "({x}, {y})" }])).toBe("(1, 2)");
  });
  test("each point of a list has its own", () => {
    expect(label([{ latex: "\\left(L,L^2\\right)", label: "{y}" }, "L=\\left[1,2,3\\right]"])).toEqual(["1", "4", "9"]);
  });
  test("what can't be worked out stays as it was typed, and nothing is wrong with the row", () => {
    const [row] = read([{ latex: "y=x", label: "a set {q} {1+}" }]).all;
    expect(row).toMatchObject({ labels: { 0: "a set {q} {1+}" } });
    expect(row.wrong ?? row.needs).toBeUndefined();
    expect(label([{ latex: "y=x", label: "plain" }])).toBeUndefined();
  });
});

group("the numbers along an axis", () => {
  const texts = (span: [number, number], least: number, axis = {}) => marks(span, least, axis).named.map((m) => m.text);
  test("in parts of π", () => {
    expect(texts([-7, 7], 1, { pi: true })).toEqual(["−2π", "−3π/2", "−π", "−π/2", "0", "π/2", "π", "3π/2", "2π"]);
    expect(texts([0, 40], 8, { pi: true })).toEqual(["0", "5π", "10π"]);
    expect(axisStep(0.1, { pi: true }).step).toBeCloseTo(Math.PI / 24);
  });
  test("with a step of one's own, unless its lines would run together", () => {
    expect(texts([0, 1], 0.2, { step: 0.25 })).toEqual(["0", "0.25", "0.5", "0.75", "1"]);
    expect(axisStep(100, { step: 0.3 }).step).toBeGreaterThan(10);
    expect(axisStep(100, { step: 0.3 }).step / 0.3).toBeCloseTo(50);
    expect(stepFrom("pi/4")).toEqual({ step: Math.PI / 4, pi: true });
    expect(stepFrom("3π/2")!.step).toBeCloseTo(4.712, 3);
    expect(stepFrom("0,5")).toEqual({ step: 0.5 });
    expect([stepFrom(""), stepFrom("-1"), stepFrom("x"), stepFrom("1/0")]).toEqual([undefined, undefined, undefined, undefined]);
  });
  test("powers of ten: from far away, near, and so near that they are evenly spaced", () => {
    expect(texts([-1, 3], 0.5, { log: true })).toEqual(["0.1", "1", "10", "100", "1000"]);
    expect(texts([0, 1], 0.2, { log: true })).toEqual(["1", "10", "2", "5"]);
    expect(texts([0, 30], 5, { log: true })).toEqual(["1", "10⁵", "10¹⁰", "10¹⁵", "10²⁰", "10²⁵", "10³⁰"]);
    expect(texts([Math.log10(20), Math.log10(30)], 0.05, { log: true })).toEqual(["20", "25", "30"]);
    expect(told(0, 1, { pi: true })).toBe("0");
    expect(10 ** snappedOn(true, Math.log10(2.0004), 0.001)).toBeCloseTo(2, 9);
  });
});

group("axes of powers", () => {
  const logs = { axis: { x: { log: true }, y: { log: true } } };
  test("everything on the plot is in powers of ten", () => {
    const { engine } = read(["y=x^2", "\\left(100,1000\\right)", "xy=100"], logs);
    const at: View = { x: [-1, 3], y: [-1, 5], px: 0.005, py: 0.005 };
    for (const [u, v] of points(lines(engine.flat("r0", at))[0])) expect(Math.abs(v - 2 * u)).toBeLessThan(1e-6);
    expect(engine.flat("r1", at)).toMatchObject([{ as: "points", at: [[2, 3]] }]);
    for (const [u, v] of points(lines(engine.flat("r2", at))[0])) expect(Math.abs(u + v - 2)).toBeLessThan(1e-3);
    expect(engine.value("r0", 0, 1)).toBeCloseTo(2, 12);
  });
  test("what is below 0 has no place there", () => {
    const { engine } = read(["y=\\sin x"], { axis: { y: { log: true } } });
    const [path] = lines(engine.flat("r0", { ...view, y: [-2, 1] }));
    expect(path.starts.length).toBeGreaterThan(2);
    expect(points(path).every(([x]) => Math.sin(x) > -1e-9)).toBe(true);
  });
  test("the view goes along, and back", () => {
    const [plain, both] = [{ x: false, y: false }, { x: true, y: true }];
    const from = { x: [1, 100] as [number, number], y: [0.1, 10] as [number, number], ratio: 1 };
    const there = rescaled(from, plain, both);
    expect(there).toMatchObject({ x: [0, 2], y: [-1, 1] });
    const back = rescaled(there, both, plain);
    expect(back.x[1]).toBeCloseTo(100);
    expect(back.ratio).toBeCloseTo(1);
    expect(rescaled({ x: [-10, 10], y: [-5, 5], ratio: 1 }, plain, both).x).toEqual([-2, 1]);
    const settings = { ...SETTINGS, ...logs };
    expect(isHome(homeOf(settings), settings)).toBe(true);
    expect(logsOf(readPlot({ settings }).settings)).toEqual(both);
  });
  test("the teacher gets the numbers, not the powers", () => {
    const { plot, readings } = read(["y=x"], logs);
    expect(describe({ ...emptyPlot(), ...plot, view: { x: [-1, 2], y: [0, 3], ratio: 1 } }, readings)).toContain("x from 0.1 to 100 (logarithmic), y from 1 to 1000 (logarithmic)");
  });
});

group("equations that only touch 0", () => {
  const seen = (latex: string) => lines(read([latex]).engine.flat("r0", view)).flatMap(points);
  test("are drawn, as a square or multiplied out", () => {
    for (const latex of ["\\left(x-y\\right)^2=0", "\\left|x-y\\right|=0", "0=-3\\left(x-y\\right)^{4}", "x^2-2xy+y^2=0"]) {
      const all = seen(latex);
      expect(all.length, latex).toBeGreaterThan(100);
      expect(Math.max(...all.map(([x, y]) => Math.abs(x - y))), latex).toBeLessThan(0.005);
    }
    const two = seen("\\left(x-1\\right)^2\\left(y+x\\right)=0");
    expect(two.some(([x, y]) => Math.abs(x - 1) < 1e-6 && y > 5)).toBe(true);
    expect(two.some(([x, y]) => Math.abs(x + y) < 1e-6 && y > 5)).toBe(true);
  });
  test("and what never gets there isn't", () => {
    expect(seen("x^2+y^2+1=0")).toEqual([]);
    expect(seen("\\left(x-y\\right)^2+0.01=0")).toEqual([]);
  });
});

group("with, filters and a dot for functions", () => {
  test("with", () => {
    expect(value("a^2+b\\operatorname{with}a=3,b=1")).toBe("10");
    expect(value("\\left(a^2\\operatorname{with}a=3\\right)+1")).toBe("10");
    expect(value("a^2\\operatorname{with}")).toMatch(/After “with”/);
  });
  test("what must hold after for", () => {
    expect(value("\\left[n^2\\operatorname{for}n=\\left[1...6\\right],n>3\\right]")).toBe("[16, 25, 36]");
    expect(value("\\left[a+10b\\operatorname{for}a=\\left[1...3\\right],b=\\left[1...3\\right],a<b,b>2\\right]")).toBe("[31, 32]");
    expect(value("\\left[\\left(n,1\\right)\\operatorname{for}n=\\left[1...4\\right],\\operatorname{mod}\\left(n,2\\right)=0\\right]")).toBe("[(2, 1), (4, 1)]");
  });
  test("L.mean is mean(L)", () => {
    expect(value("L.\\operatorname{mean}", "L=\\left[1,2,6\\right]")).toBe("3");
    expect(value("L.\\operatorname{total}\\left(\\right)+1", "L=\\left[1,2,6\\right]")).toBe("10");
    expect(value(fn("quartile", "\\left[1,2,3,4,5\\right],1"))).toBe("2");
    expect(value(fn("stats", "\\left[1,2,3,4,5\\right]"))).toBe("[1, 2, 3, 4, 5]");
    expect(value(fn("spearman", "\\left[1,2,3\\right],\\left[1,4,9\\right]"))).toBe("1");
  });
});

group("chance", () => {
  const close = (a: number, b: number) => expect(Math.abs(a - b), `${a} for ${b}`).toBeLessThan(1e-9 * Math.max(1, Math.abs(b)));
  test("distributions, against known values", () => {
    const [normal, t, poisson, binomial] = [law("normaldist", [0, 1]), law("tdist", [5]), law("poissondist", [4]), law("binomialdist", [10, 0.3])];
    close(normal.under(1.96), 0.9750021048517795);
    close(normal.under(-6), 9.865876450376981e-10);
    close(normal.at(0.975), 1.959963984540054);
    close(t.under(2), 0.9490302605850709);
    close(t.at(0.975), 2.5705818366147395);
    close(poisson.under(2), 0.23810330555354436);
    close(poisson.density(4), 0.19536681481316454);
    close(binomial.under(3), 0.6496107184);
    close(binomial.density(3), 0.266827932);
    expect([binomial.at(0.5), poisson.at(0.5), binomial.at(1), binomial.at(0)]).toEqual([3, 4, 10, 0]);
    close(law("uniformdist", [2, 6]).under(3), 0.25);
  });
  test("in a row: with a dot, between two numbers, and by a name", () => {
    expect(value("D.\\operatorname{cdf}\\left(-1,1\\right)", `D=${fn("normaldist", "0,1")}`)).toBe("0.6826894921");
    expect(value(fn("binomialdist", "10,0.3") + ".\\operatorname{cdf}\\left(3,3\\right)")).toBe("0.266827932");
    expect(value(fn("normaldist", "0,-1"))).toMatch(/spread above 0/);
    expect(value(fn("pdf", "3,1"))).toMatch(/needs a distribution/);
    const { engine } = read([fn("normaldist", "0,1"), fn("binomialdist", "4,0.5"), fn("cdf", `${fn("normaldist", "")},-1,1`)]);
    expect(engine.flat("r0", view)).toMatchObject([{ as: "line" }]);
    expect(engine.flat("r1", view)).toMatchObject([{ as: "lines", closed: true, path: { starts: { length: 5 } } }]);
    expect(engine.flat("r2", view)).toMatchObject([{ as: "line", shade: "axis" }]);
  });
  const list = (rows: string[], settings = {}, row = 0) => JSON.stringify(read(rows, settings).all[row].value);
  test("random numbers stay the same until others are asked for, and each row has its own", () => {
    const five = fn("random", "5");
    expect(list([five])).toBe(list([five]));
    expect(list([five], { seed: 1 })).not.toBe(list([five]));
    expect(list([five, five], {}, 1)).not.toBe(list([five, five]));
    expect(list([fn("random", "5,7")])).toBe(list(["1", fn("random", "5,7")], {}, 1));
    expect(read([five, "1"]).all.map((r) => r.random)).toEqual([true, undefined]);
  });
  test("they spread as they should", () => {
    const [mean, deviation] = [value(`${fn("random", "9000")}.\\operatorname{mean}`), value(fn("stdevp", `${fn("random", `${fn("normaldist", "3,2")},9000`)}`))].map(Number);
    expect(Math.abs(mean - 0.5)).toBeLessThan(0.02);
    expect(Math.abs(deviation - 2)).toBeLessThan(0.06);
    expect(value(fn("sort", fn("shuffle", "\\left[1...5\\right]")))).toBe("[1, 2, 3, 4, 5]");
    expect(value(fn("unique", fn("sort", fn("random", "\\left[1...3\\right],200"))))).toBe("[1, 2, 3]");
  });
  test("each thing of a list has other ones, also through a function and a sum", () => {
    const different = (latex: string, ...more: string[]) => (value(`\\operatorname{length}\\left(\\operatorname{unique}\\left(${latex}\\right)\\right)`, ...more) as string);
    expect(different(`\\left[${fn("mean", fn("random", "\\left[1...6\\right],30"))}\\operatorname{for}i=\\left[1...100\\right]\\right]`)).not.toBe("1");
    expect(Number(different(`\\left[f\\left(2\\right)\\operatorname{for}i=\\left[1...50\\right]\\right]`, `f\\left(k\\right)=${fn("total", fn("random", "k"))}`))).toBe(50);
    expect(Number(value(`\\sum_{n=1}^{1000}${fn("random", "")}`))).toBeGreaterThan(450);
    expect(Number(value(`\\sum_{n=1}^{1000}${fn("random", "")}`))).toBeLessThan(550);
  });
});

group("charts", () => {
  test("a histogram: bars from 0, and how many are in each in words", () => {
    const { engine, readings, plot } = read([fn("histogram", "\\left[1,1.500,2,3,3,3\\right],1")]);
    const [bars] = engine.flat("r0", view) as (Drawn & { as: "lines" })[];
    expect(bars).toMatchObject({ as: "lines", closed: true });
    expect([...bars.path.starts].map((s, i) => points(bars.path).slice(s, end(bars.path, i)))).toEqual([
      [[1, 0], [1, 2], [2, 2], [2, 0], [1, 0]],
      [[2, 0], [2, 1], [3, 1], [3, 0], [2, 0]],
      [[3, 0], [3, 3], [4, 3], [4, 0], [3, 0]],
    ]);
    expect(start(bars.path, 1)).toBe(5);
    expect(describe({ ...emptyPlot(), ...plot }, readings)).toContain("bars 1 wide, how many from where: 1: 2, 2: 1, 3: 3, red");
  });
  test("dots on top of each other, and boxes one above the other", () => {
    const { engine, readings } = read([fn("dotplot", "\\left[1,2,2\\right]"), fn("boxplot", "\\left[1,2,3,4,5\\right]"), fn("boxplot", "\\left[1,2\\right]")]);
    expect(engine.flat("r0", view)).toMatchObject([{ as: "points", at: [[1, 1], [2, 1], [2, 2]] }]);
    expect(readings.r1.says).toBe("least 1, quarters end at 2, 3 and 4, greatest 5");
    const high = (id: string) => (engine.flat(id, view)[0] as Drawn & { as: "lines" }).path.at[1];
    expect(high("r2") - high("r1")).toBeCloseTo(1);
  });
  test("neither from nothing nor from a million bars", () => {
    expect(value(fn("histogram", "\\left[\\right]"))).toBe("The list is empty.");
    expect(value(fn("histogram", "\\left[0,1000000\\right],1"))).toMatch(/Make them wider/);
    expect(value(fn("histogram", "3"))).toMatch(/must be a list/);
  });
});

group("best fits", () => {
  const table = { kind: "table", columns: [{ latex: "x_1", color: "$ink", cells: ["0", "1", "2", "3"] }, { latex: "y_1", color: "$ink", cells: ["1", "2.2", "3.9", "9"], drag: "y" }] } as Partial<Table>;
  test("by logarithms: the line through ln y", () => {
    const [, plain, logs] = read([table, "y_1\\sim ab^{x_1}", { latex: "y_1\\sim cd^{x_1}", logs: true }]).all;
    expect(plain.fit).toMatchObject({ curved: true, over: "x_1" });
    const at = [1, 2.2, 3.9, 9].map(Math.log);
    const slope = (at[1] * -0.5 + at[0] * -1.5 + at[2] * 0.5 + at[3] * 1.5) / 5;
    expect(logs.fit!.params[1].value).toBeCloseTo(Math.exp(slope), 6);
    expect(plain.fit!.params[1].value).not.toBeCloseTo(Math.exp(slope), 2);
    expect(read([table, { latex: "y_1-2\\sim ab^{x_1}", logs: true }]).all[1].wrong).toMatch(/above 0/);
  });
  test("the points of a column that can be dragged know their line", () => {
    expect(read([table]).all[0].lines).toEqual({ 1: [0, 1, 2, 3] });
  });
});

test("dragging one way leaves the other number as it is", () => {
  const by = (latex: string, drag?: Maths["drag"], ...more: string[]) => read([{ latex, drag }, ...more]).all[0].moves?.by;
  expect(by("\\left(1,2\\right)")).toEqual(["number", "number"]);
  expect(by("\\left(1,2\\right)", "x")).toEqual(["number", { stays: 2 }]);
  expect(by("\\left(a,2\\right)", "y", "a=1")).toEqual([{ stays: "a" }, "number"]);
  expect(by("\\left(1,2\\right)", "none")).toBeUndefined();
});

test("new settings are read back, and nothing else that is stored in their place", () => {
  const stored = { rows: [{ id: "a", kind: "maths", latex: "y=x", color: "$red", opacity: 0.5, fill: 0.4, drag: "x", logs: true }, { id: "b", kind: "maths", latex: "y=x", color: "$red", opacity: 7, fill: "x", drag: "z", logs: 1 }], settings: { axis: { x: { step: 0.5, pi: true }, y: { step: -1, log: true }, z: { log: true }, q: 1 }, seed: 3 } };
  const { rows, settings } = readPlot(stored);
  expect(rows[0]).toEqual(stored.rows[0]);
  expect(rows[1]).toEqual({ id: "b", kind: "maths", latex: "y=x", color: "$red" });
  expect(settings.axis).toEqual({ x: { step: 0.5, pi: true }, y: { log: true } });
  expect(settings.seed).toBe(3);
});

test("however dense a surface is, what is drawn of it stays small enough to turn", () => {
  const { engine } = read(["\\sin x+\\sin y+\\sin z=0", "x^2+y^2+z^2=\\left[1...40\\right]"], {}, true);
  const triangles = (id: string, half: number, detail: number) => {
    const side: [number, number] = [-half, half];
    return engine.solid(id, { x: side, y: side, z: side }, detail).reduce((all, b) => all + (b.as === "mesh" ? b.mesh.index.length / 3 : 0), 0);
  };
  for (const half of [5, 60, 400]) {
    expect(triangles("r0", half, 1)).toBeLessThan(70_000);
    expect(triangles("r0", half, 1)).toBeGreaterThan(10_000);
    expect(triangles("r0", half, 0.35)).toBeLessThan(20_000);
  }
  expect(triangles("r1", 7, 1)).toBeLessThan(100_000);
});
