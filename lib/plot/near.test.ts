import { expect, test } from "vitest";
import { Engine } from "./engine";
import { nearLine, traced } from "./near";
import { layersOf } from "./paint";
import { roundest } from "./numbers";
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
  const made = engine.flat("a", view);
  return layersOf({ rows }, () => ({ drawn: "drawn" in made ? made.drawn : (made as never), view }))[0];
}
/** Where the dot is with the pointer so many pixels beside a place, right and down. */
const dot = (latex: string, [x, y]: [number, number], dx: number, dy: number) => {
  const found = traced(drawn(latex), s, across(s, x) + dx, down(s, y) + dy)!;
  return [found.x, found.y];
};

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
  // Without a pixel to go by it stays as it is, and it always ends.
  expect([0, NaN, Infinity].map((pixel) => roundest(1.2345, pixel))).toEqual([1.2345, 1.2345, 1.2345]);
});
