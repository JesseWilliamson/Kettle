import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { examples } from "@/lib/diagram/examples";
import { style } from "@/lib/figures/style";
import { mermaids, sketches } from "@/lib/sketch/examples";
import { draw, keep, note, written } from "./lab";

const was = process.cwd();
let folder: string;
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "learnbetter-lab-"));
  // Not there yet, as before the first chat.
  process.env.LEARNBETTER_DEV_DATA = join(folder, "data");
  // The kept style is a file of the project one is in.
  process.chdir(folder);
});
afterAll(() => {
  process.chdir(was);
  rmSync(folder, { recursive: true, force: true });
});
const json = (file: string) => JSON.parse(readFileSync(join(folder, file), "utf8"));

describe("drawing", () => {
  const drawings = [
    { id: "a", kind: "sketch" as const, source: sketches.parabola.sketch },
    { id: "b", kind: "boxes" as const, source: mermaids.leaf.mermaid },
    { id: "c", kind: "live" as const, source: written(examples.mast) },
  ];
  test("each kind comes out as in a chat", async () => {
    const { a, b, c } = await draw({ style: {}, drawings });
    if (a.type !== "still" || b.type !== "still" || c.type !== "live") throw Error("They weren't drawn.");
    expect(a.pictures.wide.w).toBeGreaterThan(a.pictures.narrow.w);
    expect(b.pictures.wide.marks.length).toBeGreaterThan(10);
    expect(c.title).toBe(examples.mast.title);
  });
  test("a style is only for what is asked with it", async () => {
    const wide = async (style: object) => ((await draw({ style, drawings: [drawings[0]] })).a as { pictures: { wide: { w: number } } }).pictures.wide.w;
    const usual = await wide({});
    expect(await wide({ sketch: { width: 400 } })).toBeLessThan(usual);
    expect(await wide({})).toBe(usual);
  });
  test("what is wrong is said as the teacher hears it", async () => {
    const { a, b, c } = await draw({
      style: {},
      drawings: [{ id: "a", kind: "sketch", source: "scribble (1, 2)" }, { id: "b", kind: "live", source: "{ no" }, { id: "c", kind: "live", source: written({ ...examples.mast, values: [{ name: "h", expr: "sqrt(" }] }) }],
    });
    expect(a).toMatchObject({ type: "wrong", problems: [expect.stringContaining("“scribble” isn’t something to draw")] });
    expect(b).toMatchObject({ type: "wrong", problems: [expect.stringContaining("This isn’t JSON")] });
    expect(c.type).toBe("wrong");
  });
});

test("a diagram is written with a line for each thing, and reads back the same", () => {
  const text = written({ ...examples.mast, notes: [], hint: undefined });
  expect(text).not.toContain("notes");
  expect(text.split("\n").length).toBeGreaterThan(8);
  const { notes: _, ...rest } = examples.mast as Record<string, unknown>;
  expect(JSON.parse(text)).toEqual(rest);
});

test("a kept style is in the project and in the server that is running", () => {
  const usual = style();
  expect(keep({ hand: { wobble: 2, weight: 1 }, live: { line: 99 } })).toEqual({ kept: { hand: { wobble: 2 } } });
  expect(json("lib/figures/style.json")).toEqual({ hand: { wobble: 2 } });
  expect(style().hand.wobble).toBe(2);
  keep({});
  expect(json("lib/figures/style.json")).toEqual({});
  expect(style()).toEqual(usual);
});

test("a note is kept until it is emptied", () => {
  note("triangle", " The label is too close. ");
  note("cell", "Fine");
  expect(json("data/drawing-notes.json")).toEqual({ triangle: "The label is too close.", cell: "Fine" });
  note("triangle", "  ");
  expect(json("data/drawing-notes.json")).toEqual({ cell: "Fine" });
  for (const wrong of [3, undefined, "x".repeat(2001)]) expect(() => note("cell", wrong)).toThrow(/at most 2,000/);
});
