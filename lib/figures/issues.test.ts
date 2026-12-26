import { describe, expect, test } from "vitest";
import { checkDiagram } from "@/lib/diagram/check";
import { examples } from "@/lib/diagram/examples";
import type { Seen } from "@/lib/diagram/lay";
import { laySketch } from "@/lib/sketch/check";
import { sketches } from "@/lib/sketch/examples";
import { isSame, liveIssues, shownOf, showsCode, sketchIssues, type Issue, type Layout } from "./issues";
import { styleWith, type Changes } from "./style";

const said = (issues: Issue[]) => issues.map((i) => `${i.kind}: ${i.what}${i.when ? ` (${i.when})` : ""}`);

describe("a sketch", () => {
  const look = async (source: string, layout: Layout = "wide", changes: Changes = {}) => {
    const { sketch } = styleWith(changes);
    const { wide, narrow } = await laySketch(source, sketch);
    const shown = shownOf({ wide: wide.picture, narrow: narrow.picture }, layout) === wide.picture ? wide : narrow;
    return sketchIssues(shown, layout, sketch);
  };
  test("that is fine has none", async () => {
    for (const name of ["triangle", "incline", "circuit"] as const) for (const layout of ["wide", "narrow"] as const) expect(await look(sketches[name].sketch, layout), name).toEqual([]);
  });
  test("whose words are on a line says which, and where", async () => {
    // On a phone the point's name finds no place beside the curve.
    expect(await look(sketches.parabola.sketch)).toEqual([]);
    const issues = await look(sketches.parabola.sketch, "narrow");
    expect(said(issues)).toEqual(["struck: “(1, 0)”"]);
    expect(issues[0].at!.w).toBeGreaterThan(30);
  });
  test("whose words lie on each other says both, and formulas in words", async () => {
    const large = said(await look(sketches.turning.sketch, "narrow", { sketch: { text: 30, phoneText: 26 } }));
    expect(large.find((i) => i.startsWith("touching"))).toMatch(/^touching: “R = .*” and “R ?vec v”$/);
    expect(large.join()).toContain("θ");
    expect(large.join()).not.toMatch(/\\|theta/);
  });
  test("with tiny words says so", async () => {
    expect((await look(sketches.parabola.sketch, "wide", { sketch: { text: 12, numbers: 45 } })).map((i) => i.kind)).toContain("small");
  });
});

/** Labels by the letters that show, as a page measures them (look.ts). */
const seen: Seen = { sizeOf: ({ html }) => [html.replace(/<[^>]*>/g, "").length * 7.2 + 6, 19], high: Infinity };

describe("an interactive diagram", () => {
  const look = (input: Record<string, unknown>, layout: Layout = "wide", changes: Changes = {}) => {
    const { title, model } = checkDiagram(input);
    return liveIssues(model, layout, styleWith(changes).live, title, seen);
  };
  test("that is fine has none", () => {
    const { size, issues } = look(examples.mast);
    expect(issues).toEqual([]);
    expect(size.w).toBe(678);
  });
  const strip = {
    title: "A counter on a strip",
    alt: "Six squares side by side with a counter on one of them.",
    controls: [{ name: "n", label: "Square", min: 1, max: 6, step: 1, value: 1 }],
    points: [{ name: "C", at: ["n", "0.4"], dot: true, label: "Counter" }],
    shapes: [{ type: "rect", from: ["k-1/2", "0"], to: ["k+1/2", "1"], color: "muted", repeat: ["k", "1", "6"] }],
    view: { x: ["0", "7"], y: ["-1", "2"], axes: false, equal: true },
  };
  test("has no lines between cells, which are only filled", () => {
    expect(said(look(strip, "narrow").issues).filter((i) => i.startsWith("struck"))).toEqual([]);
    const walls = { type: "line", points: [["k-1/2", "0"], ["k-1/2", "1"]], repeat: ["k", "1", "7"] };
    expect(said(look({ ...strip, shapes: [...strip.shapes, walls] }, "narrow").issues).some((i) => i.startsWith("struck: “Counter”"))).toBe(true);
  });
  test("is looked through with its controls moved, and says how", () => {
    const { issues } = look(examples.circle);
    const struck = issues.find((i) => i.kind === "struck")!;
    expect(struck.when).toBe("a = 0");
    expect(struck.state).toEqual({ a: 0 });
    // Said once, for the first setting that shows it.
    for (const [i, issue] of issues.entries()) expect(issues.findIndex((other) => isSame(other, issue))).toBe(i);
  });
  test("with room to spare, or code in its title, says so", () => {
    const flat = { ...strip, title: 'The \\"best\\" path', view: { ...strip.view, y: ["-8", "8"], equal: false } };
    const kinds = look({ ...flat, shapes: [{ type: "line", points: [["0", "0"], ["4", "0"]] }] }).issues.map((i) => i.kind);
    expect(kinds).toContain("room");
    expect(kinds).toContain("code");
  });
});

test("code is told from words", () => {
  for (const text of ['A \\"quoted\\" word', "x_{2}", "$y$", "**bold**", "a&nbsp;b", "one<br>two", "\\theta", "10^{3}"]) expect(showsCode(text), text).toBe(true);
  for (const text of ["$5 and $6", "a < b and b > c", "snake_case", "5 * 3", "R&D", "x² − 1", "f(0) = 0", "50 %"]) expect(showsCode(text), text).toBe(false);
});
