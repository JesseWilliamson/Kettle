// The text the teacher gets with a plot's picture.
import { expect, test } from "vitest";
import { describe } from "./describe";
import { Engine } from "./engine";
import { emptyPlot, SETTINGS, type Maths, type Plot, type Row, type Table } from "./state";

const row = (latex: string, more: Partial<Maths> = {}): Omit<Maths, "id"> => ({ kind: "maths", latex, color: "$red", ...more });
const plot = (rows: Omit<Row, "id">[], more: Partial<Plot> = {}): Plot => ({ ...emptyPlot(), ...more, rows: rows.map((r, i) => ({ ...r, id: "r" + i }) as Row) });
const text = (p: Plot, accent?: string) => describe(p, new Engine().read(p), accent);
const table = (cells: number, more: object = {}): Omit<Table, "id"> => ({
  kind: "table",
  columns: [
    { latex: "x_1", color: "$ink", cells: Array.from({ length: cells }, (_, i) => String(i)) },
    { latex: "y_1", color: "$teal", cells: Array.from({ length: cells }, (_, i) => String(2 * i + 1)), ...more },
  ],
});

test("a flat plot: what is in view, and each row with its formula, look and value", () => {
  const p = plot(
    [
      row("y=a\\sin\\left(bx\\right)", { color: "$accent" }),
      row("a=2.5", { slider: { min: 0, max: 5, step: 0.5 } }),
      row("b=-1"),
      row(""),
      row("x^2+y^2=25", { color: "$grape", line: "dashed", hidden: true }),
      row("\\int_0^1x^2dx", { color: "$ink" }),
      row("\\left(1,2\\right)", { color: "$#7ab8f0", dot: "open", label: "the  start\nhere" }),
      row("\\left(\\cos t,\\sin t\\right)", { ranges: { t: ["0", "\\pi"] } }),
      { kind: "note", text: "Does b change\n2. the height?" } as Row,
    ],
    { view: { x: [-10.38461, 10.38461], y: [-0.5, 1000.7], ratio: 48 }, settings: { ...SETTINGS, names: ["time (s)", "", ""] } },
  );
  expect(text(p, "#339cff").split("\n")).toEqual([
    "2D, x (“time (s)”) from -10.4 to 10.4, y from -1 to 1001, angles in radians",
    "1. $y=a\\sin\\left(bx\\right)$: blue",
    "2. $a=2.5$: slider from 0 to 5, step 0.5",
    "3. $b=-1$: slider from -10 to 10",
    "5. $x^2+y^2=25$: magenta, dashed, hidden",
    "6. $\\int_0^1x^2dx$: value 0.3333333333, black",
    "7. $\\left(1,2\\right)$: value (1, 2), #7ab8f0, open dots, label “the start here”",
    "8. $\\left(\\cos t,\\sin t\\right)$: t from $0$ to $\\pi$, red",
    "9. Note: Does b change 2. the height?",
  ]);
});

test("a table, its best fit, and rows that can't be drawn", () => {
  const p = plot([table(3), row("y_1\\sim mx_1+c", { color: "$purple" }), row("y=kx"), row("y=\\frac{1}{"), row("z=x+y")]);
  const lines = text(p).split("\n").slice(1);
  expect(lines[0]).toBe("1. Table of $x_1$, $y_1$ (teal): (0, 1), (1, 3), (2, 5)");
  expect(lines[1]).toBe("2. $y_1\\sim mx_1+c$: best fit m = 2, c = 1, R² = 1, purple");
  expect(lines[2]).toBe("3. $y=kx$: not drawn: k without a value");
  expect(lines[3]).toMatch(/^4\. \$y=\\frac\{1\}\{\$: not drawn: \S/);
  expect(lines[4]).toBe("5. $z=x+y$: not drawn: This needs 3D.");
});

test("folders are said with the rows in them, and what is in a hidden one is hidden", () => {
  const p = plot([
    row("y=x"),
    { kind: "folder", text: "Waves", hidden: true, closed: true } as Row,
    row("y=\\sin x", { in: "r1" }),
    row("y=\\cos x", { in: "r1" }),
    { kind: "folder", text: "" } as Row,
    row("y=2"),
  ]);
  expect(text(p).split("\n").slice(1)).toEqual([
    "1. $y=x$: red",
    "2. Folder “Waves”: holds rows 3 to 4, hidden with all in it, closed",
    "3. $y=\\sin x$: red, hidden",
    "4. $y=\\cos x$: red, hidden",
    "6. $y=2$: red",
  ]);
});

test("in 3D it is the box, and degrees are said", () => {
  const p = plot([row("z=x^2-y^2", { color: "$accent" })], { space: true, settings: { ...SETTINGS, degrees: true } });
  expect(text(p)).toBe("3D, x from -5 to 5, y from -5 to 5, z from -5 to 5, angles in degrees\n1. $z=x^2-y^2$: the accent colour");
});

test("the accent colour has a name everybody knows", () => {
  const p = plot([row("y=x", { color: "$accent" })]);
  const named = ["#339cff", "#5fd4a8", "#a98bff", "#f27aa0", "#f2a65a", "#888888"].map((accent) => text(p, accent).split(": ").at(-1));
  expect(named).toEqual(["blue", "teal", "purple", "pink", "orange", "grey"]);
});

test("ranges are as exact as the view needs, near and far", () => {
  const seen = (x: [number, number]) => /x (.*?), y/.exec(text(plot([row("y=x")], { view: { x, y: [-1, 1], ratio: 1 } })))![1];
  expect(seen([1000.0012345, 1000.0023456])).toBe("from 1000.00123 to 1000.00235");
  expect(seen([-2e12, 3.14159e12])).toBe("from -2000000000000 to 3141600000000");
  expect(seen([-1e-9, 1e-9])).toBe("from -1e-9 to 1e-9");
  expect(seen([-1e250, 1e250])).toBe("from -1e+250 to 1e+250");
});

test("it is the same for the same plot, and never too long for the server", () => {
  const long = plot([table(1000), table(1000, { latex: "y_1^2" }), ...Array.from({ length: 60 }, (_, i) => row(`y=x+${i}+\\sin x+\\cos x`))]);
  const said = text(long);
  expect(said).toBe(text(structuredClone(long)));
  expect(said.length).toBeLessThanOrEqual(4000);
  expect(said).toMatch(/\(4, 9\)(, \(\d+, \d+\))*, and 9\d\d more lines/);
  expect(said).toContain("62. $y=x+59");
  const more = text(plot(Array.from({ length: 200 }, (_, i) => row(`y=x^{${i}}+` + "x+".repeat(i) + "1"))));
  expect(more.length).toBeLessThanOrEqual(4000);
  expect(more).toMatch(/\n… and \d+ more rows$/);
  expect(text(plot([row("x+".repeat(990) + "1"), row("y=2")]))).toMatch(/…\$: red\n2\. \$y=2\$: red$/);
  expect(describe(plot([row("y=x")]), {})).toMatch(/1\. \$y=x\$: red$/);
});
