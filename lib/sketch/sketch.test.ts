import { describe, expect, test } from "vitest";
import { Problems } from "@/lib/diagram/model";
import { Picture, type Mark } from "@/lib/schema/sketch";
import { drawSketch } from "./check";
import { sketches } from "./examples";
import { widthOf } from "./font";

const problems = async (source: string) => {
  try {
    await drawSketch(source);
  } catch (e) {
    if (e instanceof Problems) return e.list;
    throw e;
  }
  return [];
};
const texts = (p: Picture) => p.marks.filter((m): m is Extract<Mark, { type: "text" }> => m.type === "text");
const text = (p: Picture, said: string) => texts(p).find((t) => t.text  === said)!;
const paths = (p: Picture) => p.marks.filter((m): m is Extract<Mark, { type: "path" }> => m.type === "path");
const formulas = (p: Picture) => p.marks.filter((m): m is Extract<Mark, { type: "maths" }> => m.type === "maths");
const reach = (m: { points: number[] }, k: 0 | 1) => {
  const of = m.points.filter((_, i) => i % 2 === k);
  return Math.max(...of) - Math.min(...of);
};

describe("the triangle", async () => {
  const { wide } = await drawSketch(sketches.triangle.sketch);
  const [height] = paths(wide).filter((p) => p.color === "$accent");
  const base = paths(wide).find((p) => p.width === height.width && p !== height)!;
  test("is to scale, and says which side matters", async () => {
    expect(reach(height, 1) / reach(base, 0)).toBeCloseTo(12 / 5, 1);
    expect(paths(wide).some((p) => p.color === "$ink" && p.width! < height.width!)).toBe(true);
  });
  test("has its labels outside, its right angle, its dot and the ground", async () => {
    const left = height.points[0];
    expect(text(wide, "?").x).toBeLessThan(left);
    expect(text(wide, "13 m").x).toBeGreaterThan(left + reach(base, 0) / 2);
    expect(text(wide, "5 m").y).toBeGreaterThan(base.points[1]);
    expect(wide.marks.filter((m) => m.type === "ellipse")).toHaveLength(1);
    const ground = paths(wide).find((p) => reach(p, 0) > reach(base, 0) + 20 && reach(p, 1) < 1);
    expect(ground).toBeTruthy();
  });
});

describe("every example", () => {
  for (const [name, { sketch }] of Object.entries(sketches))
    test(name + " fits, is readable, and always comes out the same", async () => {
      const made = await drawSketch(sketch);
      expect(made.advice).toBeUndefined();
      expect(await drawSketch(sketch)).toEqual(made);
      for (const [picture, most] of [[made.wide, 720], [made.narrow, 430]] as const) {
        expect(Picture.parse(picture)).toEqual(picture);
        expect(picture.w).toBeLessThanOrEqual(most);
        const boxes = texts(picture).map((t) => ({ t, l: t.x - widthOf(t.text, t.size) / 2, r: t.x + widthOf(t.text, t.size) / 2, a: t.y - t.size * 0.4, b: t.y + t.size * 0.4 }));
        for (const [i, a] of boxes.entries()) {
          expect(a.l).toBeGreaterThanOrEqual(-1);
          expect(a.r).toBeLessThanOrEqual(picture.w + 1);
          for (const b of boxes.slice(i + 1)) expect(Math.min(a.r, b.r) - Math.max(a.l, b.l) > 3 && Math.min(a.b, b.b) - Math.max(a.a, b.a) > 3, `${a.t.text} on ${b.t.text}`).toBe(false);
        }
      }
    });
});

describe("the language", () => {
  test("a square is drawn in a right angle and an arc in another", async () => {
    const at = async (c: string) => paths((await drawSketch(`angle (1, 0) (0, 0) ${c}\nline (1, 0) (0, 0) ${c}`)).wide);
    expect((await at("(0, 1)")).some((p) => p.points.length === 6 && !p.curve)).toBe(true);
    expect((await at("(1, 1)")).some((p) => p.curve)).toBe(true);
  });
  test("places are given by name, angle, middle and distance", async () => {
    expect(await problems("A = (0, 0): A\nB = A+(3, 1)\nline A (5 at 30)\nline B mid(A, B)")).toEqual([]);
  });
  test("lines stop at the boxes they join", async () => {
    const { wide } = await drawSketch("box a (0, 0): One\nbox b (3, 0): Two\narrow a b");
    const [one, two] = wide.marks.filter((m) => m.type === "rect");
    const [arrow] = paths(wide);
    expect(arrow.points[0]).toBeGreaterThan(one.x + one.w);
    expect(arrow.points.at(-2)).toBeLessThan(two.x);
    expect(arrow.ends).toEqual([null, "arrow"]);
  });
  test("a long row of boxes goes down on a phone", async () => {
    const { wide, narrow, advice } = await drawSketch("box a (0, 0): Producer\nbox b (5, 0): Consumer\nbox c (10, 0): Decomposer\narrow a b: eaten by\narrow b c: dies");
    expect(advice).toBeUndefined();
    expect(wide.w).toBeGreaterThan(wide.h);
    expect(narrow.w).toBeLessThan(320);
    expect(text(narrow, "Producer").y).toBeLessThan(text(narrow, "Decomposer").y);
  });
  test("labels without room are named to the teacher in its own words", async () => {
    const { advice } = await drawSketch(Array.from({ length: 30 }, (_, i) => `dot (${i % 6}, ${Math.floor(i / 6)}): $\\theta_{${i}}$ has a long name`).join("\n"));
    expect(advice?.join()).toMatch(/no room for the labels “theta_\d+ has a long name”/);
  });
  test("maths is set with its true size, and stands on the line of its words", async () => {
    const { wide } = await drawSketch("dot (0, 0): height $\\frac{1}{2}$\ndot (3, 1): $x$");
    const [half, x] = formulas(wide);
    expect((half.up + half.down) * half.size).toBeGreaterThan(1400 * half.size);
    const said = text(wide, "height");
    // Its middle is above the foot of the letters by as much as it is higher than deep.
    const foot = half.y + ((half.up - half.down) * half.size) / 2000;
    expect(foot - said.y).toBeCloseTo(said.size * 0.256, 0);
    expect(half.x - (half.w * half.size) / 2000).toBeGreaterThan(said.x + widthOf("height", said.size) / 2);
    expect(x.w).toBeLessThan(700);
  });
  test("nothing in maths cuts a line, a label or a name", async () => {
    const { wide } = await drawSketch('A = (0, 0): $A_{1;2}$; B = (4, 0): $B$\nline A B: "$a : b\\;c$"\nline B A+(0, 3): $a, b$');
    expect(formulas(wide)).toHaveLength(4);
    const graph = await drawSketch("axes 0 5 0 5: $f(a, b)$, $y, z$\ncurve x");
    expect(formulas(graph.wide)).toHaveLength(2);
  });
  test("an amount of money stays words", async () => {
    const { wide } = await drawSketch("dot (0, 0): $5 to $6");
    expect(formulas(wide)).toEqual([]);
    expect(text(wide, "$5 to $6")).toBeTruthy();
  });
});

describe("what is wrong is said with its line and what to do", () => {
  for (const [source, said] of [
    ["line A B", /line 1.*A/],
    ["A = (0, 0)\nblob A", /line 2.*blob/s],
    ["line (0, 0) (1, 1): $\\foo x$", /line 1.*foo/],
    ["dot (0, 0)\ndot (1, 1): $\\frac{1}{2$", /line 2.*“}” is missing/],
    ["dot (1, 1): $\\href{https://example.com}{x}$", /line 1.*href/],
    ["axes 0 5 0 5\ncurve x^2 + 90", /line 2.*in view/],
    ["axes 0 5 0 5\ncurve process.exit(1)", /line 2/],
    ["", /./],
  ] as const)
    test(JSON.stringify(source), async () => expect((await problems(source)).join("\n")).toMatch(said));
  test("all at once, but no more than eight and how many are left", async () => {
    const list = await problems(Array.from({ length: 12 }, (_, i) => `line P${i} Q${i}`).join("\n"));
    expect(list.length).toBeLessThanOrEqual(9);
    expect(list.at(-1)).toMatch(/more/);
  });
  test("a sketch too big is refused before it is laid out", async () => {
    expect(await problems("dot (1, 1)\n".repeat(500))).not.toEqual([]);
    expect(await problems("x".repeat(6000))).not.toEqual([]);
  });
});
