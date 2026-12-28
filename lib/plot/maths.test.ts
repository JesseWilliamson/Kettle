import { describe, expect, test } from "vitest";
import { Compiler } from "./compile";
import { Engine } from "./engine";
import { Mistake, read } from "./read";
import { mistakeOf, readSheet } from "./sheet";
import { SETTINGS, START, type Plot, type Row, type Table } from "./state";

const rowsOf = (rows: (string | Row)[]) => rows.map((r, i): Row => (typeof r === "string" ? { id: "r" + i, kind: "maths", latex: r, color: "$red" } : r));
/** What the rows turn out to be, in order. */
const readings = (rows: (string | Row)[], more: Partial<Plot["settings"]> & { space?: boolean } = {}) =>
  readSheet({ rows: rowsOf(rows), space: !!more.space, settings: { ...SETTINGS, ...more } }).entries.map((e) => e.reading);
const sheet = (rows: (string | Row)[], more?: Parameters<typeof readings>[1]) => readings(rows, more)[0];
const worth = (latex: string, degrees = false) => {
  const value = new Compiler({ values: new Map(), functions: new Map(), degrees }).make(read(latex));
  return value.k === "num" ? value.v : value.k === "list" ? value.v : NaN;
};
const table = (...columns: [string, (number | string)[]][]): Table => ({ id: "t", kind: "table", columns: columns.map(([latex, cells]) => ({ latex, cells: cells.map(String), color: "$red" })) });

describe("values", () => {
  test.each<[string, number]>([
    ["1+2\\cdot3", 7], ["-2^2", -4], ["2^{-1}", 0.5], ["2^{3^2}", 512], ["\\frac{1}{4}+\\frac12", 0.75], ["2^34", 32], ["\\left(1+2\\right)3", 9], ["10-4-3", 3], ["8/4/2", 1],
    ["\\sqrt{16}", 4], ["\\sqrt[3]{-27}", -3], ["\\left(-8\\right)^{\\frac{1}{3}}", -2], ["\\left(-8\\right)^{\\frac{2}{3}}", 4], ["\\left|-3\\right|", 3], ["|2-5|", 3], ["2|-3|", 6],
    ["\\sin\\frac{\\pi}{2}", 1], ["\\sin\\pi", 0], ["\\cos\\frac{\\pi}{2}", 0], ["\\sin^2\\left(1\\right)+\\cos^2\\left(1\\right)", 1], ["\\sin^{-1}\\left(1\\right)", Math.PI / 2], ["\\sin2\\cos0", Math.sin(2)],
    ["\\log_28", 3], ["\\log1000", 3], ["\\ln e^2", 2], ["\\log_{3}\\left(81\\right)", 4], ["\\exp\\left(0\\right)", 1], ["5!", 120], ["0!", 1], ["0.5!", Math.sqrt(Math.PI) / 2], ["\\operatorname{nCr}\\left(5,2\\right)", 10],
    ["\\operatorname{nPr}\\left(5,2\\right)", 20], ["20\\%", 0.2], ["\\operatorname{mod}\\left(-1,5\\right)", 4], ["\\operatorname{floor}\\left(-1.5\\right)", -2], ["\\operatorname{round}\\left(2.345,1\\right)", 2.3],
    ["\\sum_{n=1}^{4}n^2", 30], ["\\sum_{n=1}^{0}n", 0], ["\\prod_{n=1}^{5}n", 120], ["\\sum_{i=1}^{3}\\sum_{j=1}^{i}1", 6], ["\\sum_{n=1}^{3}n+1", 7],
    ["\\int_0^3x^2dx", 9], ["\\int_3^0x^2dx", -9], ["\\int_{-\\infty}^{\\infty}e^{-x^2}dx", Math.sqrt(Math.PI)], ["\\int_0^1\\frac{1}{\\sqrt{x}}dx", 2], ["\\int_0^2dx", 2], ["\\int_0^1\\int_0^2xy\\,dx\\,dy", 1],
    ["\\operatorname{mean}\\left(\\left[1,2,6\\right]\\right)", 3], ["\\operatorname{median}\\left(\\left[5,1,2,8\\right]\\right)", 3.5], ["\\operatorname{stdev}\\left(1,2,3,4\\right)", 1.2909944487358056], ["\\max\\left(3,9,4\\right)", 9],
    ["\\left[1,3...9\\right]\\left[3\\right]", 5], ["\\operatorname{total}\\left(\\left[n^2\\operatorname{for}n=\\left[1...3\\right]\\right]\\right)", 14], ["\\operatorname{length}\\left(\\left[1...10\\right]\\right)", 10],
    ["\\left(3,4\\right).y", 4], ["\\operatorname{distance}\\left(\\left(0,0\\right),\\left(3,4\\right)\\right)", 5], ["\\left\\{2>1:5,7\\right\\}", 5], ["\\left\\{2<1:5,7\\right\\}", 7],
    ["3×4−2", 10], ["2π", 2 * Math.PI], ["1.5\\cdot10^2", 150], [".5", 0.5], ["\\tau", 2 * Math.PI], ["\\left\\lfloor2.5\\right\\rfloor", 2], ["\\dfrac{3}{2}\\times2", 3], ["2\\left(3\\right)\\left(4\\right)", 24],
  ])("%s", (latex, wanted) => expect(worth(latex)).toBeCloseTo(wanted, 9));

  test("without a value it is NaN, not an error", () => {
    for (const latex of ["\\sqrt{-1}", "\\frac{0}{0}", "\\ln\\left(-1\\right)", "\\infty-\\infty", "\\int_0^1\\frac{1}{x}dx", "\\left[1,2\\right]\\left[5\\right]", "\\arcsin2", "\\left(-3\\right)!"]) expect(worth(latex), latex).toBeNaN();
  });
  test("in degrees", () => {
    expect(worth("\\sin30", true)).toBeCloseTo(0.5, 12);
    expect(worth("\\arctan1", true)).toBeCloseTo(45, 12);
    expect(worth("\\cos90", true)).toBe(0);
  });
  test("lists", () => {
    expect(worth("\\left[1...5\\right]")).toEqual([1, 2, 3, 4, 5]);
    expect(worth("\\left[0,0.1...0.3\\right]")).toEqual([0, 0.1, 0.2, 0.3]);
    expect(worth("\\left[5...1\\right]")).toEqual([5, 4, 3, 2, 1]);
    expect(worth("\\left[1,2,3\\right]^2+1")).toEqual([2, 5, 10]);
    expect(worth("\\left[1,2,3\\right]\\cdot\\left[4,5\\right]")).toEqual([4, 10]);
    expect(worth("\\left[a+b\\operatorname{for}a=\\left[1,2\\right],b=\\left[10,20\\right]\\right]")).toEqual([11, 12, 21, 22]);
    expect(worth("\\operatorname{sort}\\left(\\left[3,1,2\\right]\\right)")).toEqual([1, 2, 3]);
    expect(worth("\\operatorname{join}\\left(\\left[1,2\\right],3\\right)")).toEqual([1, 2, 3]);
  });
});

describe("derivatives", () => {
  // By the rules, against a slope taken in small steps.
  test.each([
    "x^3-2x", "\\sin x", "\\tan x", "e^{x^2}", "2^x", "\\ln x", "x^x", "\\arctan x", "\\sqrt{x}", "\\left|x\\right|", "\\frac{x}{1+x^2}", "\\sin\\left(x\\right)^2\\cos3x", "\\sum_{n=1}^{4}x^n", "\\int_0^xe^{-t^2}dt", "\\log_2x",
    "x^{\\frac{1}{3}}", "\\left\\{x>1:x^2,2x\\right\\}", "\\max\\left(x,x^2\\right)", "\\sinh x", "\\sec x", "\\operatorname{mod}\\left(x,1\\right)", "x!",
  ])("%s", (body) => {
    const [, ...at] = readings([`f\\left(x\\right)=${body}`, "f'\\left(0.7\\right)", "\\frac{f\\left(0.7+10^{-5}\\right)-f\\left(0.7-10^{-5}\\right)}{2\\cdot10^{-5}}"]).map((r) => Number(r.value?.replace("−", "-")));
    expect(at[0]).toBeCloseTo(at[1], 5);
  });
  test("again and again, and of what is written out", () => {
    expect(sheet(["f''\\left(3\\right)", "f\\left(x\\right)=x^4"]).value).toBe("108");
    expect(sheet(["g\\left(2\\right)", "g\\left(x\\right)=\\frac{d}{dx}x^3"]).value).toBe("12");
    expect(sheet(["g\\left(2\\right)", "g\\left(x\\right)=\\frac{d^2}{dx^2}x^3"]).value).toBe("12");
  });
});

describe("rows together", () => {
  test("a number under a name is a slider, and others work with it, whatever the order", () => {
    expect(readings(["b=2a", "a=-1.5", "f\\left(b\\right)", "f\\left(x\\right)=x^2+a"])).toMatchObject([{ name: "b", value: "−3" }, { name: "a", slider: -1.5 }, { value: "7.5" }, { name: "f" }]);
  });
  test("names without a value are asked for", () => {
    expect(sheet(["y=mx+b"]).needs).toEqual(["m", "b"]);
    expect(sheet(["y=mx+b", "m=2"]).needs).toEqual(["b"]);
    expect(sheet(["x^2+y^2=r_1"]).needs).toEqual(["r_1"]);
  });
  test("x, y, r, t and θ aren't asked for", () => {
    for (const latex of ["y=x", "x=y^2", "r=1+\\cos\\theta", "\\left(\\cos t,\\sin t\\right)", "\\theta=1", "r<2"]) expect(sheet([latex]), latex).not.toHaveProperty("needs");
  });
  test("r is a radius until others take it from its row", () => {
    expect(sheet(["r=2"])).not.toHaveProperty("name");
    expect(sheet(["r=2", "x^2+y^2=r^2"])).toMatchObject({ name: "r", slider: 2 });
  });
  test.each<[string[], RegExp]>([
    [["a=1", "a=2"], /^$/], [["a=b", "b=a"], /b can’t be worked out|depends on itself/], [["f\\left(x\\right)=f\\left(x-1\\right)"], /f uses itself, so it needs a start/], [["f\\left(x\\right)=xy"], /y isn’t in the brackets of f\(x\)/],
    [["f\\left(1,2\\right)", "f\\left(x\\right)=x"], /f works on one thing: f\(x\)/], [["y=g'\\left(x\\right)"], /g isn’t defined/], [["1,2"], /Put a point in brackets/], [["y=x)"], /“\)” too many/], [["2=3"], /no x or y/],
    [["y=x\\ne2"], /can’t be drawn|row of its own/], [["\\left(1,2\\right)\\left(3,4\\right)"], /can’t be multiplied/], [["y=\\left(1,2\\right)"], /not a point/], [["\\sin"], /sin works on: sin\(x\)/], [["y="], /after “=”/],
    [["h=5t"], /h\(t\) = …/], [["t^2"], /\(cos t, sin t\)/], [["\\sum_{n=1}^{\\infty}\\frac{1}{n^2}"], /needs an end/], [["\\left[1,\\left(1,2\\right)\\right]"], /not both/], [["\\frac{x}{}"], /empty box/], [["y=\\sum n"], /starts below it/],
  ])("%s", (rows, why) => expect(sheet(rows).wrong ?? "").toMatch(why));
  test("what isn't finished yet is told from what is wrong", () => {
    for (const latex of ["y=", "\\sin", "\\left(1", "\\frac{1}{}", "\\sqrt{\\placeholder{}}", "y=x+", "\\int_0^1x"]) expect(sheet([latex]), latex).toHaveProperty("unfinished", true);
    for (const latex of ["y=x)", "1=2", "x\\ne2"]) expect(sheet([latex]), latex).not.toHaveProperty("unfinished");
  });
  test("the second of two rows for one name says so", () => expect(readings(["a=1", "a=2"])[1].wrong).toMatch(/a already has a row/));
  test("3D is offered for what needs it", () => {
    for (const latex of ["z=x+y", "x^2+y^2+z^2=9", "\\left(1,2,3\\right)", "\\left(u,v,uv\\right)", "\\operatorname{sphere}\\left(\\left(0,0,0\\right),1\\right)", "\\left(\\cos t,\\sin t,t\\right)"]) {
      expect(sheet([latex]), latex).toMatchObject({ space: true });
      expect(sheet([latex], { space: true }), latex).not.toHaveProperty("wrong");
    }
  });
  test("a point is dragged by its numbers or its sliders", () => {
    expect(sheet(["\\left(1,-2\\right)"]).moves).toEqual({ by: ["number", "number"] });
    expect(sheet(["P=\\left(1,-2\\right)"]).moves).toEqual({ name: "P", by: ["number", "number"] });
    expect(sheet(["\\left(a,b\\right)", "a=1", "b=2"]).moves).toEqual({ by: [{ slider: "a" }, { slider: "b" }] });
    expect(sheet(["\\left(a,a^2\\right)", "a=1"]).moves).toEqual({ by: [{ slider: "a" }, "no"] });
    // What was typed beside a slider holds.
    expect(sheet(["\\left(a,2\\right)", "a=1"]).moves).toEqual({ by: [{ slider: "a" }, { stays: 2 }] });
    expect(sheet(["\\left(-5,b\\right)", "b=1"]).moves).toEqual({ by: [{ stays: -5 }, { slider: "b" }] });
    expect(sheet(["\\left(a+1,2a\\right)", "a=1"]).moves).toBeUndefined();
  });
  test("a point goes with a slider that its number follows from in a line", () => {
    const by = (latex: string) => sheet([latex, "a=1", "b=2", "c=a+1"]).moves?.by;
    expect(by("\\left(a+1,b\\right)")).toEqual([{ slider: "a", line: [1, 1] }, { slider: "b" }]);
    expect(by("\\left(3-2a,\\frac{b}{4}\\right)")).toEqual([{ slider: "a", line: [-2, 3] }, { slider: "b", line: [0.25, 0] }]);
    expect(by("\\left(a+\\pi,5\\right)")).toEqual([{ slider: "a", line: [expect.closeTo(1, 12), Math.PI] }, { stays: 5 }]);
    // Not in a line, with another name, or with one that the other number has as well.
    expect(by("\\left(a^2,b\\right)")).toEqual(["no", { slider: "b" }]);
    expect(by("\\left(\\left|a\\right|,b\\right)")).toEqual(["no", { slider: "b" }]);
    expect(by("\\left(a+b,2\\right)")).toBeUndefined();
    expect(by("\\left(c+1,2\\right)")).toBeUndefined();
    expect(by("\\left(a,a+1\\right)")).toEqual([{ slider: "a" }, "no"]);
    expect(by("\\left(0a,2\\right)")).toBeUndefined();
  });
  test("curves say what they run over", () => {
    expect(sheet(["\\left(\\cos t,\\sin t\\right)"]).ranges).toEqual([{ name: "t", range: ["0", "2\\pi"] }]);
    expect(sheet(["\\left(t,t^2\\right)"]).ranges).toEqual([{ name: "t", range: ["-10", "10"] }]);
    expect(sheet(["\\left(t,t^2\\right)\\left\\{0<t<3\\right\\}"]).ranges).toEqual([{ name: "t", range: ["0", "3"] }]);
    expect(sheet([{ id: "a", kind: "maths", color: "$red", latex: "\\left(t,t^2\\right)", ranges: { t: ["2", "1"] } }]).wrong).toMatch(/t must end after it starts/);
  });
});

describe("tables and best fits", () => {
  const data = table(["x_1", [1, 2, 3, 4]], ["y_1", [3, 5, 7, 9]]);
  test("columns are lists for the others, and can be worked out themselves", () => {
    expect(sheet(["\\operatorname{mean}\\left(y_1\\right)", data]).value).toBe("6");
    expect(sheet([table(["x_1", [1, 2, "", 4]], ["x_1^2", []])]).columns).toEqual([undefined, ["1", "4", "undefined", "16"]]);
    expect(sheet([table(["x_1", ["pi", "1/2", "−3", "a"]], ["2x_1", []]), "a=5"]).columns?.[1]).toEqual(["6.28319", "1", "−6", "10"]);
    expect(sheet([table(["x_1", ["one"]])]).wrong).toBeTruthy();
  });
  const fit = (latex: string, x: number[], y: number[]) => {
    const { fit, wrong } = sheet([latex, table(["x_1", x], ["y_1", y])]);
    return (fit ? { ...Object.fromEntries(fit.params.map((p) => [p.name, p.value])), r2: fit.r2 } : { wrong }) as Record<string, number>;
  };
  const x = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  test("a line", () => {
    const found = fit("y_1\\sim mx_1+b", [1, 2, 3, 4], [3, 5, 7, 9]);
    expect(found.m).toBeCloseTo(2, 10);
    expect(found.b).toBeCloseTo(1, 10);
    expect(found.r2).toBeCloseTo(1, 12);
    // From a well-known set of numbers (Anscombe's first).
    const known = fit("y_1\\sim mx_1+b", [10, 8, 13, 9, 11, 14, 6, 4, 12, 7, 5], [8.04, 6.95, 7.58, 8.81, 8.33, 9.96, 7.24, 4.26, 10.84, 4.82, 5.68]);
    expect(known.m).toBeCloseTo(0.50009, 5);
    expect(known.b).toBeCloseTo(3.00009, 5);
    expect(known.r2).toBeCloseTo(0.66654, 5);
  });
  test("a parabola, also far from 0", () => {
    const found = fit("y_1\\sim ax_1^2+bx_1+c", [2000, 2001, 2002, 2003, 2004], [2000, 2001, 2002, 2003, 2004].map((v) => 0.5 * v * v - 3 * v + 7));
    expect(found.a).toBeCloseTo(0.5, 5);
    expect(found.b).toBeCloseTo(-3, 2);
  });
  test("what isn't linear: growth, a wave, a curve that levels off", () => {
    const growth = fit("y_1\\sim ab^{x_1}", x, x.map((v) => 3 * 1.4 ** v));
    expect(growth.a).toBeCloseTo(3, 5);
    expect(growth.b).toBeCloseTo(1.4, 6);
    expect(fit("y_1\\sim a\\sin\\left(bx_1+c\\right)+d", x, x.map((v) => 2 * Math.sin(0.9 * v + 0.4) + 1))).toHaveProperty("r2", expect.closeTo(1, 8));
    expect(fit("y_1\\sim\\frac{a}{1+be^{-cx_1}}", x, x.map((v) => 9 / (1 + 20 * Math.exp(-1.1 * v))))).toHaveProperty("r2", expect.closeTo(1, 6));
  });
  test("what it finds can be used, and is the same each time", () => {
    const rows = [data, "y_1\\sim mx_1+b", "m", "y=mx+b"];
    expect(readings(rows)[2].value).toBe("2");
    expect(readings(rows)).toEqual(readings(rows));
    expect(readings(["m", "y_1\\sim mx_1+b", data])[0].value).toBe("2");
  });
  test("too little to go by", () => {
    expect(fit("y_1\\sim mx_1+b", [1], [2])).toHaveProperty("wrong", expect.stringMatching(/enough numbers/));
    expect(fit("y_1\\sim ax_1^2+bx_1+c", [1, 2], [2, 3])).toHaveProperty("wrong", expect.stringMatching(/one answer/));
    expect(sheet(["y\\sim mx+b"]).wrong).toMatch(/table’s columns/);
    expect(sheet(["y_1\\sim mx_1+b"]).wrong).toBeTruthy();
  });
});

describe("whatever is typed", () => {
  const many = (text: string, n: number) => text.repeat(n);
  const nasty = [
    "", " ", "(", ")", "))))", "=", "==", "<", "y<", "y<<x", "\\", "\\\\", "{", "}", "{}", "[", "]", "[]", "[[1]]", "|", "||", "|||", "'", "''", "x'", "_", "^", "^^", "x_", "x^", "x__1", "x^^2", ".", "..", "...", "1..2", "1.2.3", ",", ";", ":", "!", "!!", "%", "~", "~x",
    many("(", 1000), many("((", 900) + "x" + many("))", 90), many("-", 1999), "y=" + many("-", 1990) + "x", "y=x" + many("!", 1900), "y=x" + many("%", 1900), "y=" + many("x^", 600) + "x", "y=" + many("\\frac{", 150) + "1", "y=" + many("\\sqrt{", 280) + "x" + many("}", 280),
    "y=" + many("\\sin", 400) + "x", "y=" + many("\\sin(", 50) + "x" + many(")", 50), "y=" + many("|", 1001), "y=" + many("x+", 900) + "x", many("9", 1999), "0." + many("0", 1900) + "1", "f(x)=x" + many("'", 1900), many("x", 5000), "y=" + many("[", 900),
    "\\sum_{n=1}^{10^{9}}n", "\\sum_{n=1}^{10^6}\\sum_{m=1}^{10^6}nm", "y=\\sum_{n=1}^{10^7}\\sin(nx)", "y=\\sum_{n=-10^{300}}^{10^{300}}nx", "\\prod_{n=1}^{10^{7}}n", "[1...10^9]", "[1,1...5]", "[1,2...10^{99}]", "[1...\\infty]", "\\sum_{n=1}^{\\infty}n",
    "\\int_0^{10^{300}}\\sin(x^x)dx", "y=\\int_0^x\\int_0^t\\int_0^s\\sin(\\frac{1}{r})drdsdt", "\\int_0^1\\frac{1}{x-0.5}dx", "y=\\int_0^x\\frac{1}{t^2}dt",
    "\\frac{1}{0}", "0^0", "\\frac{0}{0}", "\\infty", "y=\\infty", "y=\\frac{x}{0}", "y=10^{308}\\cdot10^{308}x", "y=x^{x^{x^{x^x}}}", "171!", "(-1)!", "y=x!", "\\operatorname{nCr}(10^{15},10^{14})", "\\gcd(10^{300},7)",
    "y=\\sin(10^{9}x)", "y=\\tan(1000x)", "y=\\sin(\\frac{1}{x})", "y=\\frac{1}{\\sin(\\frac{1}{x})}", "y=\\operatorname{floor}(1000x)", "y=\\operatorname{mod}(1000x,1)", "\\sin(xy)=\\cos(x^2+y^2)", "\\sin(100xy)=0", "\\tan(xy)=x", "\\operatorname{mod}(x,y)=1", "x^y=y^x", "y^x<x^y", "0<\\sin(x^2+y^2)<\\cos(xy)",
    "\\left(\\tan(1000t),\\tan(999t)\\right)", "\\left(t\\cos(t^3),t\\sin(t^3)\\right)", "\\left(10^{300}t,t\\right)", "r=\\tan(100\\theta)", "r=\\frac{1}{\\sin(7\\theta)}", "\\left([1...10000],[1...10000]^2\\right)", "y=[1...300]x", "y=[1...301]x", "\\left(\\cos t,\\sin t\\right)[1...200]",
    "\\operatorname{constructor}", "\\operatorname{__proto__}", "\\operatorname{toString}(x)", "constructor(x)=x", "a_{constructor}=3", "x_{__proto__}=1", "hasOwnProperty=2", "\\operatorname{valueOf}=3", "\\href{javascript:alert(1)}{x}", "\\text{for}", "[x\\text{for}]", "[n\\operatorname{for}n=n]", "[n\\operatorname{for}n=3]",
    "\\placeholder{}", "\\placeholder", "\\operatorname", "\\operatorname{", "\\frac", "\\frac{d}{dx}", "\\frac{d}{dx", "\\frac{d^9}{dx^9}x", "\\frac{d}{dx}\\frac{d}{dx}\\frac{d}{dx}x^x\\sin x^x", "\\int", "\\int_0", "\\int_0^1", "\\int_0^1dx", "\\int_0^1xd", "d", "dx", "\\sum", "\\sum_", "\\sum_{n}", "\\sum_{n=1}", "\\sum_{1}^{2}n", "\\sum_{x=1}^{x}x",
    "\\log_{0}x", "y=\\log_{x}x", "y=\\sqrt[0]{x}", "y=\\sqrt[x]{x}", "x=x", "y=y", "0=0", "0=x-x", "x<x", "e=3", "\\pi=3", "x=3=y", "a=a", "f(x)=f", "f(f)=f", "f(x)=f(f(x))", "x(y)=3", "y(x)=x^2", "f(x,x)=x", "P.x", "P.q", "(1,2).z", "(1,2,3,4)", "()", "(,)", "(1,)", "\\{", "\\{\\}", "\\{x\\}", "\\{x>0:\\}", "\\{x>0:1,x<0:2,3,4\\}",
    "😀", "ｙ＝ｘ", "\u0000", "‮y=x", "y=x²", "<script>alert(1)</script>", "${1}", "`", "\\left(\\left(\\left(", "\\right)", "\\left\\{", "\\polygon", "\\operatorname{polygon}(1,2)", "\\operatorname{polygon}((0,0))", "\\operatorname{circle}((0,0),[1,2])", "\\operatorname{vector}((0,0),(1,2,3))",
  ];
  for (const space of [false, true])
    test(`never hangs and never breaks, in ${space ? "3D" : "2D"}`, { timeout: 240_000 }, () => {
      const box: Plot["box"] = { x: [-5, 5], y: [-5, 5], z: [-5, 5], turn: 0, tilt: 0 };
      for (const latex of nasty) {
        const engine = new Engine();
        const started = performance.now();
        const { r0 } = engine.read({ rows: rowsOf([latex]), space, settings: SETTINGS });
        try {
          if (space) engine.solid("r0", box, 1);
          else engine.flat("r0", { ...START, px: 0.03, py: 0.03 });
          engine.spots("r0", new Set());
        } catch (e) {
          // Only in words for the person.
          expect(mistakeOf(e), latex).toBeTruthy();
        }
        const text = [r0.wrong, r0.value].join(" ");
        expect(text, latex.slice(0, 60)).not.toMatch(/undefined isn|\[object|NaN|=>/);
        // Far more than any of them needs, for a computer that is busy.
        expect(performance.now() - started, `${latex.slice(0, 60)} took too long`).toBeLessThan(20_000);
      }
    });
  test("reading alone throws nothing but mistakes", () => {
    for (const latex of nasty)
      try {
        read(latex);
      } catch (e) {
        expect(e, latex.slice(0, 60)).toBeInstanceOf(Mistake);
      }
  });
  test("what a person is told has no code in it", () => {
    const wrong = nasty.flatMap((latex) => sheet([latex]).wrong ?? []);
    for (const text of wrong) expect(text.replace(/“[^”]*”/gu, "“”")).toMatch(/^[\p{L}“][^\\]*[.”…]$/u);
  });
});
