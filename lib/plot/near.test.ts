import { expect, test } from "vitest";
import { Engine } from "./engine";
import { nearLine, nearPoint, traced } from "./near";
import { layersOf } from "./paint";
import { roundest, roundestOn } from "./numbers";
import { SETTINGS, type Row } from "./state";
import { across, down, viewOf, type Shown } from "./view";

/** −10 to 10 on 864 pixels, more of it drawn than is seen, as on the page. */
const s: Shown = { w: 864, h: 756, left: -10, top: 8.75, px: 20 / 864, py: 20 / 864 };
function drawn(latex: string) {
  const rows: Row[] = [{ id: "a", kind: "maths", latex, color: "$red" }];
  const engine = new Engine();
  engine.read({ rows, space: false, settings: SETTINGS });
  const { x, y, px, py } = viewOf(s);
  const view = { x: [x[0] - 5, x[1] + 5] as [number, number], y: [y[0] - 5, y[1] + 5] as [number, number], px, py };
  return layersOf({ rows }, (id) => ({ drawn: engine.flat(id, view), view }))[0];
}
/** Where the dot is with the pointer so many pixels beside a place, right and down. */
const dot = (latex: string, [x, y]: [number, number], dx: number, dy: number) => {
  const found = traced(drawn(latex), s, across(s, x) + dx, down(s, y) + dy)!;
  return [found.x, found.y];
};

test("of points on top of each other the one that is seen is taken", () => {
  const at = (row: string, x: number) => ({ ...drawn("(1,2)"), row, shape: { as: "points" as const, at: [[x, 2] as [number, number]] } });
  const taken = (...layers: ReturnType<typeof at>[]) => nearPoint(layers, s, across(s, 1), down(s, 2), 12)?.row;
  expect(taken(at("first", 1), at("last", 1))).toBe("last");
  expect(taken(at("first", 1), at("last", 1.1))).toBe("first");
});
test("a trace goes to the place near the pointer, however steep the curve is there", () => {
  const parabola = (dx: number, dy: number) => dot("y=x^2-3", [2.5, 3.25], dx, dy)[0];
  // Measured in Desmos: 2.53, 2.56, 2.60, 2.32 and 2.67.
  expect([20, 40, 80].map((dx) => parabola(dx, 0))).toEqual([2.537, 2.573, 2.642].map((x) => expect.closeTo(x, 2)));
  expect(parabola(0, 40)).toBeCloseTo(2.326, 2);
  expect(parabola(0, -40)).toBeCloseTo(2.666, 2);
  expect(dot("y=x^2-3", [2.5, 3.25], 0, 0)).toEqual([expect.closeTo(2.5, 4), expect.closeTo(3.25, 3)]);
  // x = f(y) is the same thing lying down.
  expect(dot("x=y^2-3", [3.25, 2.5], 0, -40)[1]).toBeCloseTo(2.573, 2);
});
test("on a straight piece it is the nearest place, also of a line with a corner", () => {
  for (const [latex, dx, dy, x] of [["y=x", 40, 0, 2.463], ["y=x", 0, 40, 1.537], ["y=\\left|x\\right|", 20, 0, 2.231], ["y=\\left|x\\right|", 40, 0, 2.463], ["y=\\left|x\\right|", 0, 40, 1.537], ["y=\\left|x\\right|", 0, -40, 2.463]] as const) expect(dot(latex, [2, 2], dx, dy)[0], `${latex} ${dx} ${dy}`).toBeCloseTo(x, 2);
  expect(dot("y=3", [1, 3], 30, 25)).toEqual([expect.closeTo(1 + (30 * 20) / 864, 6), expect.closeTo(3, 6)]);
});
test("a trace stays in sight, by the branch that is near and at the end of what is defined", () => {
  // Off to the side of tan's asymptote and beyond the top.
  for (const [x, y] of [[1.55, 1.56], [1.7, 8], [3, 12], [30, 1]]) {
    const [atX, atY] = dot("y=\\tan\\left(x\\right)", [x, y], 0, 0);
    expect(Math.abs(atX) <= 10.001 && Math.abs(atY) <= 8.751, `${x}, ${y}: ${atX}, ${atY}`).toBe(true);
  }
  expect(dot("y=\\tan\\left(x\\right)", [1.55, 1.56], 0, 0)[0]).toBeCloseTo(1.07, 1);
  expect(dot("y=\\sqrt{x}", [-4, 1], 0, 0)[0]).toBeCloseTo(0, 2);
  // From x = −10 to 10 it is one piece, whose ends are outside.
  expect(dot("y=9x", [3, 9], 0, 0)[1]).toBeLessThan(8.751);
});
test("the nearest place of a line that isn't followed is as far as it is", () => {
  const line = drawn("y=x");
  const at = (dx: number, within: number) => nearLine([line], s, across(s, 2) + dx, down(s, 2), within)?.away;
  expect(at(10, 8)).toBeCloseTo(10 / Math.SQRT2, 6);
  expect(at(12, 8)).toBeUndefined();
});
test("a number that is dragged is the roundest that stays under the pointer", () => {
  // As measured in Desmos, 1 to 12 pixels on from 0.
  const from = (pixel: number) => Array.from({ length: 12 }, (_, i) => roundest((i + 1) * pixel, pixel));
  expect(from(20 / 864)).toEqual([0.02, 0.05, 0.07, 0.1, 0.12, 0.14, 0.16, 0.19, 0.2, 0.23, 0.25, 0.28]);
  expect(from(4.005)).toEqual([4, 10, 12, 16, 20, 24, 30, 32, 36, 40, 44, 50]);
  expect(roundest(-0.004, 0.04)).toBe(0);
  expect(Object.is(roundest(-0.004, 0.04), 0)).toBe(true);
});
test("rounding always ends, also without a number, without a pixel, and where a pixel is less than the last digit", () => {
  for (const v of [NaN, Infinity, -Infinity]) for (const pixel of [0.02, 0, NaN, Infinity]) expect(roundest(v, pixel)).toBe(v);
  expect([0, NaN, Infinity].map((pixel) => roundest(1.2345, pixel))).toEqual([1.2345, 1.2345, 1.2345]);
  for (const v of [0, 0.1 + 0.2, -Math.PI / 2, 1e300 / 3, 5e-324, 1.7e308, 1234.503]) for (let k = -330; k < 309; k += 0.5) {
    const near = roundest(v, 10 ** k);
    expect(Math.abs(near - v), `${v} at 1e${k}`).toBeLessThanOrEqual(10 ** k / 2 + Math.abs(v) * 1e-14);
  }
  // On an axis of powers too, past the largest and the smallest number.
  for (const u of [400, -400, 2, NaN]) expect(roundestOn(true, u, 1)).toBe(u);
  expect(roundestOn(true, Infinity, 0.01)).toBe(Infinity);
  // Of 3a − 1 it is the a that is round.
  expect(roundestOn(false, 2.31, 0.03, [3, -1])).toBeCloseTo(3 * 1.1 - 1, 12);
  expect(roundestOn(true, Math.log10(7.005), 0.001, [2, 0])).toBeCloseTo(Math.log10(2 * 3.5), 12);
});
test("what isn't a place on a line is passed over", () => {
  const line = drawn("y=x");
  const shape = line.shape as typeof line.shape & { as: "line" };
  const holed = (bad: number) => ({ ...line, shape: { ...shape, path: { ...shape.path, at: shape.path.at.map((v, i) => (i % 40 === 6 ? bad : v)) } } });
  for (const bad of [NaN, Infinity, -Infinity]) {
    const layer = holed(bad);
    for (const found of [traced(layer, s, across(s, 2) + 10, down(s, 2)), nearLine([layer], s, across(s, 2) + 10, down(s, 2), 30)]) {
      expect(found?.x).toBeCloseTo(2 + (5 * 20) / 864, 1);
      expect(found?.away).toBeLessThan(12);
    }
  }
  for (const [X, Y] of [[NaN, 3], [3, NaN], [Infinity, 3]]) expect(traced(line, s, X, Y)).toBeUndefined();
  expect(nearLine([line], { ...s, px: NaN }, 3, 3, 30)).toBeUndefined();
});
