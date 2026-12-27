import { expect, test } from "vitest";
import { AHEAD, further, wheeled } from "./wheel";

const by = (deltaY: number, more = {}) => wheeled({ deltaY, deltaMode: 0, ctrlKey: false, ...more }).by;
test("a notch is a tenth, a flick no more than one, and a trackpad's small steps add up to the same", () => {
  expect(by(120)).toBeCloseTo(1.1, 9);
  expect(by(-120)).toBeCloseTo(1 / 1.1, 9);
  expect(by(3, { deltaMode: 1 })).toBeCloseTo(1.1, 9);
  expect(by(5000)).toBeCloseTo(1.1, 9);
  expect(by(4) ** 30).toBeCloseTo(1.1, 9);
});
test("a pinch goes with the fingers, and a mouse's wheel with Ctrl is no pinch", () => {
  expect(wheeled({ deltaY: 100 * Math.log(1.2), deltaMode: 0, ctrlKey: true })).toEqual({ by: expect.closeTo(1.2, 9), pinch: true });
  expect(wheeled({ deltaY: 120, deltaMode: 0, ctrlKey: true })).toEqual({ by: expect.closeTo(1.1, 9), pinch: false });
});
test("where it is going stays near, and what was asked for before isn't taken back", () => {
  let left = 1;
  for (let i = 0; i < 40; i++) left = further(left, 1.1);
  expect(left).toBe(AHEAD);
  for (let i = 0; i < 40; i++) left = further(left, 1 / 1.1);
  expect(left).toBeCloseTo(1 / AHEAD, 9);
  expect(further(2, 1.1)).toBe(2);
  expect(further(2, 1 / 1.1)).toBeCloseTo(2 / 1.1, 9);
});
