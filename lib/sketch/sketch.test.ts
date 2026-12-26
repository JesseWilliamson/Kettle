import { describe, expect, test } from "vitest";
import { Problems } from "@/lib/diagram/model";
import { Picture, type Mark } from "@/lib/schema/sketch";
import { drawSketch } from "./check";
import { sketches } from "./examples";
import { widthOf } from "./font";

const problems = (source: string) => {
  try {
    drawSketch(source);
  } catch (e) {
    if (e instanceof Problems) return e.list;
    throw e;
  }
  return [];
};
const texts = (p: Picture) => p.marks.filter((m): m is Extract<Mark, { type: "text" }> => m.type === "text");
const text = (p: Picture, said: string) => texts(p).find((t) => t.text  === said)!;
const paths = (p: Picture) => p.marks.filter((m): m is Extract<Mark, { type: "path" }> => m.type === "path");
const reach = (m: { points: number[] }, k: 0 | 1) => {
  const of = m.points.filter((_, i) => i % 2 === k);
  return Math.max(...of) - Math.min(...of);
};

describe("the triangle", () => {
  const { wide } = drawSketch(sketches.triangle.sketch);
  const [height] = paths(wide).filter((p) => p.color === "$accent");
  const base = paths(wide).find((p) => p.width === height.width && p !== height)!;
  test("is to scale, and says which side matters", () => {
    expect(reach(height, 1) / reach(base, 0)).toBeCloseTo(12 / 5, 1);
    expect(paths(wide).some((p) => p.color === "$ink" && p.width! < height.width!)).toBe(true);
  });
  test("has its labels outside, its right angle, its dot and the ground", () => {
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
    test(name + " fits, is readable, and always comes out the same", () => {
      const made = drawSketch(sketch);
      expect(made.advice).toBeUndefined();
      expect(drawSketch(sketch)).toEqual(made);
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
  test("a square is drawn in a right angle and an arc in another", () => {
    const at = (c: string) => paths(drawSketch(`angle (1, 0) (0, 0) ${c}\nline (1, 0) (0, 0) ${c}`).wide);
    expect(at("(0, 1)").some((p) => p.points.length === 6 && !p.curve)).toBe(true);
    expect(at("(1, 1)").some((p) => p.curve)).toBe(true);
  });
  test("places are given by name, angle, middle and distance", () => {
    expect(problems("A = (0, 0): A\nB = A+(3, 1)\nline A (5 at 30)\nline B mid(A, B)")).toEqual([]);
  });
  test("lines stop at the boxes they join", () => {
    const { wide } = drawSketch("box a (0, 0): One\nbox b (3, 0): Two\narrow a b");
    const [one, two] = wide.marks.filter((m) => m.type === "rect");
    const [arrow] = paths(wide);
    expect(arrow.points[0]).toBeGreaterThan(one.x + one.w);
    expect(arrow.points.at(-2)).toBeLessThan(two.x);
    expect(arrow.ends).toEqual([null, "arrow"]);
  });
  test("a long row of boxes goes down on a phone", () => {
    const { wide, narrow, advice } = drawSketch("box a (0, 0): Producer\nbox b (5, 0): Consumer\nbox c (10, 0): Decomposer\narrow a b: eaten by\narrow b c: dies");
    expect(advice).toBeUndefined();
    expect(wide.w).toBeGreaterThan(wide.h);
    expect(narrow.w).toBeLessThan(320);
    expect(text(narrow, "Producer").y).toBeLessThan(text(narrow, "Decomposer").y);
  });
  test("maths is set in the hand, with a space after a comma that has one", () => {
    const { wide } = drawSketch("dot (0, 0): $(2.41, x^2)$\ndot (1, 1)");
    expect(texts(wide).some((t) => t.text.includes("2.41, x"))).toBe(true);
    expect(texts(wide).find((t) => t.text === "2")!.size).toBeLessThan(texts(wide)[0].size);
  });
});

describe("what is wrong is said with its line and what to do", () => {
  for (const [source, said] of [
    ["line A B", /line 1.*A/],
    ["A = (0, 0)\nblob A", /line 2.*blob/s],
    ["line (0, 0) (1, 1): $\\oint x$", /line 1.*oint/],
    ["axes 0 5 0 5\ncurve x^2 + 90", /line 2.*in view/],
    ["axes 0 5 0 5\ncurve process.exit(1)", /line 2/],
    ["", /./],
  ] as const)
    test(JSON.stringify(source), () => expect(problems(source).join("\n")).toMatch(said));
  test("all at once, but no more than eight and how many are left", () => {
    const list = problems(Array.from({ length: 12 }, (_, i) => `line P${i} Q${i}`).join("\n"));
    expect(list.length).toBeLessThanOrEqual(9);
    expect(list.at(-1)).toMatch(/more/);
  });
  test("a sketch too big is refused before it is laid out", () => {
    expect(problems("dot (1, 1)\n".repeat(500))).not.toEqual([]);
    expect(problems("x".repeat(6000))).not.toEqual([]);
  });
});
