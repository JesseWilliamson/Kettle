// The whiteboard in words: handwriting as lines of symbols, shapes with what is
// in them, and where there is room.
import { beforeAll, describe as group, expect, test } from "vitest";
import { loadTypesetter } from "@/lib/maths/load";
import { handwritten, shape, stroke } from "../../tests/support/handwriting";
import { describe, itemsOf, thingOf, type Thing } from "./board";
import { hide, join } from "./hand";
import type { Mark } from "./pads";
import { covers, holds, meets, placeFor, pointFrom } from "./place";
import { laid, partIn, wrapped } from "./text";

const things = (...marks: Mark[]) => marks.map(thingOf);
const kinds = (list: Thing[]) => itemsOf(list).map((i) => `${i.kind} ${i.parts.length}`);

group("handwriting", () => {
  test("each line is one thing, and each symbol a part of it, however many strokes it has", () => {
    const list = things(...handwritten("3x+5=14", 40, 20), ...handwritten("3x=9", 40, 95), ...handwritten("x=3", 40, 170));
    expect(kinds(list)).toEqual(["ink 7", "ink 4", "ink 3"]);
    const [line] = itemsOf(list);
    expect(line.parts.map((p) => p.things.length)).toEqual([1, 2, 2, 2, 2, 1, 2]);
  });
  test("a fraction is one symbol, and a gap within a line doesn't cut it", () => {
    const over = [...handwritten("4", 200, 10, 30), stroke([[194, 48], [226, 48]]), ...handwritten("5", 200, 55, 30)];
    expect(kinds(things(...handwritten("sinθ=", 20, 28), ...over))).toEqual(["ink 6"]);
    expect(kinds(things(...handwritten("2x 5", 20, 28)))).toEqual(["ink 3"]);
  });
  test("large strokes are figures, and what is beside them stays writing", () => {
    const triangle = stroke([[100, 100], [400, 100], [400, 300], [102, 101]]);
    const list = things(triangle, ...handwritten("4", 240, 60, 30), ...handwritten("3", 415, 190, 30));
    expect(kinds(list)).toEqual(["drawn 0", "ink 1", "ink 1"]);
    expect(describe(list)).toMatch(/b1: drawn by hand: closed shape with corners \(0, 39\) \(300, 39\) \(300, 239\)/);
  });
  test("a name stays when more is written", () => {
    const before = [...handwritten("x=3", 40, 20), ...handwritten("y=4", 40, 100)];
    const first = itemsOf(things(...before));
    const now = itemsOf(things(...before, ...handwritten("+1", 145, 20)));
    expect(now[0].parts.length).toBe(5);
    expect(now[1].things).toEqual(first[1].things);
  });
});

group("the list", () => {
  test("shapes with their text, arrows with what they join, places in the pixels of the picture", () => {
    const box = shape("rectangle", 100, 100, 120, 60, { id: "box", strokeColor: "$blue", backgroundColor: "$blue-soft" });
    const label = shape("text", 130, 115, 60, 25, { id: "label", text: "Force", originalText: "Force", fontSize: 20, containerId: "box" });
    const other = shape("ellipse", 400, 100, 80, 60, { id: "other" });
    const arrow = shape("arrow", 225, 130, 170, 0, { points: [[0, 0], [170, 0]], startBinding: { elementId: "box" } });
    expect(describe(things(box, label, other, arrow), [76, 76, 0.5]).split("\n")).toEqual([
      "b1: rectangle, x 12–72, y 12–42, with “Force” in it, blue, filled blue",
      "b2: ellipse, x 162–202, y 12–42",
      "b3: arrow from (75, 27) to (160, 27), begins at b1",
    ]);
    expect(describe(things(box, label, other, { ...arrow, startBinding: null } as unknown as Mark))).toMatch(/begins at b1, points to b2$/);
  });
  test("a long board is cut, and says so", () => {
    const many = Array.from({ length: 200 }, (_, i) => shape("rectangle", (i % 20) * 60, Math.floor(i / 20) * 60, 40, 40));
    expect(describe(things(...many))).toMatch(/…and \d+ more\.$/);
  });
});

group("room", () => {
  const near = (list: Thing[], side: Parameters<typeof placeFor>[1], of?: Thing) => placeFor({ w: 100, h: 30 }, side, of, list, { x: 0, y: 0, w: 800, h: 600 })!;
  test("beside, under and in something, without covering anything", () => {
    const list = things(shape("rectangle", 100, 100, 200, 100), shape("rectangle", 320, 100, 90, 100), shape("text", 150, 215, 80, 25, { text: "a" }));
    for (const side of ["right", "left", "above", "below", "in"] as const) {
      const box = near(list, side, list[0]);
      expect(list.some((t) => covers(t, box)), side).toBe(false);
      expect(holds(list[0], box), side).toBe(side === "in");
    }
    expect(placeFor({ w: 300, h: 30 }, "in", list[0], list)).toBeUndefined();
    const free = near(list, "free");
    expect(holds({ x: 0, y: 0, w: 800, h: 600 }, free)).toBe(true);
    expect(list.some((t) => covers(t, free))).toBe(false);
  });
  test("words that point at something stand clear of it and of the rest", () => {
    const list = things(...handwritten("3x+5=14", 200, 200));
    const { parts } = itemsOf(list)[0];
    const { box, arrow } = pointFrom({ w: 120, h: 25 }, parts[3].box, list);
    expect(list.some((t) => meets(t, box))).toBe(false);
    expect(Math.abs(arrow[1][0] - (parts[3].box.x + parts[3].box.w / 2))).toBeLessThan(30);
  });
});

group("text", () => {
  beforeAll(() => loadTypesetter());
  const typed = (text: string, x = 0) => {
    const { width, height, typeset } = laid(text, 20);
    return thingOf(shape("text", x, 0, width, height, { text, originalText: text, fontSize: 20, typeset }));
  };
  test("a part of what is typed can be found, in words and in formulas", () => {
    const words = typed("one two three", 50);
    const two = partIn(words, "two")!;
    expect(two.x).toBeGreaterThan(80);
    expect(two.x + two.w).toBeLessThan(words.x + words.w - 40);
    const formula = typed("$y=\\frac{a+7}{b}-\\pi$");
    const [over, below, pi] = ["a+7", "b", "\\pi"].map((p) => partIn(formula, p)!);
    expect(over.y + over.h).toBeLessThan(below.y + 1);
    expect(pi.x).toBeGreaterThan(over.x + over.w);
    expect(partIn(formula, "c")).toBeUndefined();
  });
  test("lines wrap between words, never in a formula", () => {
    expect(wrapped("the slope is $\\frac{a + b}{c + d}$ here", 20, 120).split("\n").every((l) => (l.match(/\$/g) ?? []).length % 2 === 0)).toBe(true);
    expect(wrapped("short", 20, 200)).toBe("short");
  });
});

group("the teacher's marks and the person's", () => {
  const mark = (id: string, x: number, y: number, more: object = {}) => ({ ...shape("ellipse", x, y, 40, 40, more), id }) as any;
  const [four] = [shape("text", 100, 100, 20, 25, { id: "four", text: "4" })];
  const put = { marks: [mark("teacheraaaaaaaa", 90, 90)], on: [{ id: "four", x: 100, y: 100 }] };
  test("a mark follows what it is about, and isn't made once that is gone", () => {
    const moved = { ...four, x: 160, y: 80 };
    expect(join([moved], { put: [put], gone: [] }, new Set(["four"])).add[0]).toMatchObject({ x: 150, y: 70 });
    expect(join([], { put: [put], gone: [] }, new Set(["four"]))).toEqual({ add: [], gone: [], missed: 1 });
  });
  test("what was to go where they have written since goes elsewhere", () => {
    const note = { marks: [mark("teacherbbbbbbbb", 300, 100)], placed: true as const };
    const since = shape("rectangle", 290, 90, 60, 60, { backgroundColor: "$blue" });
    const { add } = join([four, since], { put: [note], gone: [] }, new Set(["four"]));
    expect(add.map(thingOf).some((t) => covers(thingOf(since), t))).toBe(false);
  });
  test("one of its own that they have moved stays", () => {
    const own = mark("teacheraaaaaaaa", 90, 90);
    const gone = [{ id: own.id, x: 90, y: 90 }];
    expect(join([own], { put: [], gone }, new Set())).toMatchObject({ gone: [own.id], missed: 0 });
    expect(join([{ ...own, x: 200 }], { put: [], gone }, new Set())).toMatchObject({ gone: [], missed: 1 });
  });
  test("hiding touches only the teacher's, and gives them back as they were", () => {
    const own = mark("teacheraaaaaaaa", 90, 90, { opacity: 60, customData: { made: "circle" } });
    expect(hide(four, true)).toBeUndefined();
    const hidden = { ...own, ...hide(own, true) };
    expect(thingOf(hidden).hidden).toBe(true);
    expect({ ...hidden, ...hide(hidden, false) }).toEqual({ ...own, locked: false });
  });
});
