import { describe, expect, it } from "vitest";
import { latexOf, niceStep, snapped, written } from "./numbers";
import { nameLatex, shownName } from "./read";
import { CYCLE, emptyPlot, isEmpty, maths, nextColor, readPlot, SETTINGS, START, START_BOX, type Plot } from "./state";

describe("a stored plot", () => {
  it("is read back as it was", () => {
    const rows: Plot["rows"] = [
      { id: "a1", kind: "maths", latex: "y=x^2", color: "$red", width: 2, line: "dashed", label: "up", hidden: true },
      { id: "b2", kind: "maths", latex: "a=1", color: "$accent", slider: { min: -5, max: 5, step: 0.5, time: 3, once: true } },
      { id: "c3", kind: "maths", latex: "(\\cos t,\\sin t)", color: "$#aabbcc", ranges: { t: ["0", "\\pi"] } },
      { id: "d4", kind: "note", text: "Look here" },
      { id: "f6", kind: "folder", text: "Waves", closed: true, hidden: true },
      { id: "g7", in: "f6", kind: "maths", latex: "y=2", color: "$red" },
      { id: "e5", in: "f6", kind: "table", columns: [{ latex: "x_1", cells: ["1", "2"], color: "$accent" }, { latex: "y_1", cells: ["3", ""], color: "$green", joined: true, dot: "open" }] },
    ];
    const plot: Plot = { version: 2, rows, space: true, view: { x: [-1, 1], y: [0, 5], ratio: 2 }, box: { x: [0, 1], y: [0, 2], z: [0, 3], turn: 1, tilt: 0.1 }, settings: { grid: "polar", axes: false, numbers: true, degrees: true, names: ["t", "", ""], clear: true } };
    expect(readPlot(JSON.parse(JSON.stringify(plot)))).toEqual(plot);
  });
  it("from before there were folders is read as it was", () => {
    const old = { rows: [{ id: "a1", kind: "maths", latex: "y=x", color: "$red" }], space: false, view: START, box: START_BOX, settings: SETTINGS };
    expect(readPlot(old)).toEqual({ ...old, version: 2 });
  });
  it("has only rows in a folder that is right above them", () => {
    const row = (id: string, folder?: string) => ({ id, kind: "note", text: id, in: folder });
    const { rows } = readPlot({ rows: [row("a", "f"), { id: "f", kind: "folder", in: "f" }, row("b", "f"), row("c"), row("d", "f"), row("e", "x")] });
    expect(rows.map((r) => r.in)).toEqual([undefined, undefined, "f", undefined, undefined, undefined]);
  });
  it("becomes an empty one when it is anything else", () => {
    for (const odd of [undefined, null, 3, "plot", [], {}, { rows: "x" }, { rows: [null, 1, { kind: "image" }, { kind: "table", columns: [] }] }]) expect(readPlot(odd)).toEqual(emptyPlot());
  });
  it("loses only what can't be used", () => {
    const plot = readPlot({
      rows: [
        { id: "../x", kind: "maths", latex: 5, color: "red", width: 9, slider: { min: 3, max: 1 }, ranges: { w: ["0", "1"], t: ["0"] } },
        { id: "same", kind: "note", text: 1 },
        { id: "same", kind: "maths", latex: "y=x" },
      ],
      view: { x: [1, -1], y: [0, Infinity], ratio: 0 },
      box: { tilt: 9 },
      settings: { grid: "round", names: "xyz" },
    });
    expect(plot.rows).toHaveLength(3);
    expect(new Set(plot.rows.map((r) => r.id)).size).toBe(3);
    expect(plot.rows[0]).toEqual({ id: expect.stringMatching(/^[0-9a-z]{8}$/), kind: "maths", latex: "", color: "$accent" });
    expect(plot.view).toEqual(START);
    expect(plot.box).toEqual({ ...START_BOX, tilt: Math.PI / 2 });
    expect(plot.settings).toEqual(SETTINGS);
  });
  it("is empty as long as nothing is written", () => {
    expect(isEmpty({ ...emptyPlot(), rows: [maths(""), maths("\\placeholder{}"), { id: "n", kind: "note", text: " " }] })).toBe(true);
    expect(isEmpty({ ...emptyPlot(), rows: [maths("x")] })).toBe(false);
  });
  it("gives new rows one colour after the other", () => {
    const rows: Plot["rows"] = [];
    for (let i = 0; i < CYCLE.length + 1; i++) rows.push(maths("x", rows));
    expect(rows.map((r) => r.kind === "maths" && r.color)).toEqual([...CYCLE, CYCLE[0]]);
    expect(nextColor([maths("x", [], { color: "$#123456" })])).toBe(CYCLE[0]);
  });
});

describe("numbers", () => {
  it("are written as LaTeX that reads as the same number", () => {
    const all: [number, string][] = [[0, "0"], [-0, "0"], [1.25, "1.25"], [-3, "-3"], [0.1 + 0.2, "0.3"], [1234567, "1234567"], [1e-5, "0.00001"], [2.5e15, "2.5\\cdot10^{15}"], [-1e-9, "-1\\cdot10^{-9}"], [NaN, "0"], [Infinity, "0"]];
    for (const [v, latex] of all) expect(latexOf(v)).toBe(latex);
    expect(latexOf(1 / 3, 4)).toBe("0.3333");
  });
  it("are moved to one that reads well where a pixel is this wide", () => {
    expect(snapped(1.2487, 0.04)).toBe(1.2);
    expect(snapped(1.2487, 0.004)).toBe(1.25);
    expect(snapped(-0.004, 0.04)).toBe(0);
    expect(snapped(1234.5, 40)).toBe(1200);
    expect(Number.isFinite(snapped(1, 0))).toBe(true);
  });
  it("are written for people", () => {
    expect([1.5e10, 0.5, -3, 1e-7, NaN, Infinity].map((v) => written(v))).toEqual(["1.5 × 10¹⁰", "0.5", "−3", "1 × 10⁻⁷", "undefined", "∞"]);
    expect([0.03, 0.7, 1, 1.5, 4, 80].map((v) => niceStep(v).step)).toEqual([0.05, 1, 1, 2, 5, 100]);
  });
});

it("writes names for a sentence and as LaTeX", () => {
  expect(["x", "x_1", "theta", "a_max", "Omega_12"].map(shownName)).toEqual(["x", "x₁", "θ", "a_max", "Ω₁₂"]);
  expect(["x", "x_1", "theta", "a_max", "rate"].map(nameLatex)).toEqual(["x", "x_{1}", "\\theta", "a_{max}", "\\operatorname{rate}"]);
});
