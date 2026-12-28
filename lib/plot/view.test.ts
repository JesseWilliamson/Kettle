import { describe, expect, it } from "vitest";
import { anchorOf, axesAt, kept, stretched, unitsAt, type Axes, type Shown, type Sides } from "./view";

const open: Sides = { top: 0, right: 0, bottom: 0, left: 0 };
/** −10 to 10 both ways, 40 pixels a unit: 0, 0 is at (400, 400). */
const start: Shown = { w: 800, h: 800, left: -10, top: 10, px: 0.025, py: 0.025 };
const ranges = (s: Shown, covered = open) => {
  const { x, y } = kept(s, covered);
  return [...x, ...y].map((v) => Number(v.toFixed(6)));
};

describe("an axis taken by hand", () => {
  it("is the one whose numbers are near, y first, or both", () => {
    const at = (X: number, Y: number, s = start, covered = open) => axesAt(s, covered, { X, Y });
    expect([at(600, 400), at(600, 435), at(600, 436), at(600, 365), at(600, 364)]).toEqual(["x", "x", "both", "x", "both"]);
    expect([at(400, 100), at(435, 100), at(436, 100), at(400, 400)]).toEqual(["y", "y", "both", "y"]);
    // Out of sight it counts at the edge, where its numbers are, and beside what covers the canvas.
    const far = { ...start, left: 100 };
    expect([at(20, 100, far), at(300, 100, far)]).toEqual(["y", "both"]);
    expect([at(20, 100, far, { ...open, left: 200 }), at(220, 100, far, { ...open, left: 200 })]).toEqual(["both", "y"]);
  });
  it("is meant by two fingers when both are by it", () => {
    const at = (...places: [number, number][]) => axesAt(start, open, ...places.map(([X, Y]) => ({ X, Y })));
    // One of them may be close to the other axis as well.
    expect([at([300, 410], [600, 380]), at([410, 410], [600, 380]), at([300, 410], [600, 300])]).toEqual(["x", "x", "both"]);
    expect([at([390, 200], [420, 700]), at([200, 200], [600, 600])]).toEqual(["y", "both"]);
  });
  it("is scaled about 0, with the number that was taken under the pointer", () => {
    const from = [600, 410] as const;
    for (const X of [500, 601, 700, 790]) expect(unitsAt(stretched(start, open, "x", from, [X, 300]), X, 0)[0]).toBeCloseTo(5, 9);
    expect(ranges(stretched(start, open, "x", from, [720, 300]))).toEqual([-6.25, 6.25, -10, 10]);
    expect(ranges(stretched(start, open, "y", [390, 240], [300, 80]))).toEqual([-10, 10, -5, 5]);
    expect(ranges(stretched(start, open, "both", [560, 240], [720, 80]))).toEqual([-5, 5, -5, 5]);
  });
  it("ends just before 0, and goes on evenly from beside it", () => {
    const by = (axes: Axes, from: readonly [number, number], to: readonly [number, number]) => stretched(start, open, axes, from, to).px / start.px;
    expect(by("x", [500, 400], [407, 400])).toBeCloseTo(100 / 7, 9);
    for (const X of [406, 400, 200]) expect(by("x", [500, 400], [X, 400])).toBeCloseTo(100 / 6, 9);
    expect(by("both", [400, 400], [460, 480])).toBeCloseTo(6 / 100, 9);
    expect([by("x", [402, 400], [340, 400]), by("x", [402, 400], [460, 400])].map((v) => Number(v.toFixed(9)))).toEqual([0.1, 0.1]);
  });
  it("is scaled about the edge nearest to 0 when that is out of sight", () => {
    const far = { ...start, left: 100 };
    expect(anchorOf(far, open)).toEqual({ X: 0, Y: 400 });
    expect(ranges(stretched(far, open, "x", [400, 400], [600, 400]))).toEqual([100, 113.333333, -10, 10]);
  });
});
