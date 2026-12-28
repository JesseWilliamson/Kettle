import { describe, expect, test } from "vitest";
import { AHEAD, further, NOTCH, wheelOf } from "./wheel";

type Event = Parameters<ReturnType<typeof wheelOf>>[0];
/** What a stream of events zooms by, one every so many ms. */
function stream(deltas: number[], every: number, more: Partial<Event> = {}, pace = NOTCH.flat) {
  const turn = wheelOf(pace);
  const all = deltas.map((deltaY, i) => turn({ deltaX: 0, deltaY, deltaMode: 0, ctrlKey: false, shiftKey: false, timeStamp: 1000 + i * every, ...more }));
  return { by: all.reduce((so, { by }) => so * by, 1), pinches: all.filter((a) => a.pinch).length };
}
const notches = (n: number, pace = NOTCH.flat) => expect.closeTo(pace ** n, 9);
/** What a trackpad's pixels come to. */
const pixels = (deltas: number[]) => expect.closeTo(Math.exp(deltas.reduce((a, b) => a + b, 0) * 0.0008), 9);

describe("a mouse's wheel is a notch each time", () => {
  /** Turned slowly, on a Mac. */
  const slow = 4.000244140625;
  test("on a Mac, slowly", () => {
    expect(stream(Array(5).fill(-slow), 100).by).toEqual(notches(-5));
    expect(stream([slow], 0).by).toEqual(notches(1));
    expect(stream([slow, slow], 100, {}, NOTCH.space).by).toEqual(notches(2, 1.1));
  });
  test("on a Mac, faster: larger steps are no more than one", () => {
    const fast = [1, 3, 5, 10, 21, 45, 68, 45, 12, 3, 1].map((n) => n * slow);
    expect(fast.slice(1, 4)).toEqual([12.000732421875, 20.001220703125, 40.00244140625]);
    expect(stream(fast, 16.7).by).toEqual(notches(11));
    // Two within a frame are one.
    expect(stream(fast.slice(0, 10), 8.35).by).toEqual(notches(5));
  });
  test("on a Mac in a page that is zoomed, on a fine screen and on another", () => {
    for (const zoom of [0.9, 1.1, 1.25, 1.5, 3]) for (const screen of [1, 2]) {
      const view = { devicePixelRatio: Math.fround(zoom) * screen };
      expect(stream([1, 3, 68].map((n) => (n * slow) / Math.fround(zoom)), 100, { view }).by, `${zoom} ${screen}`).toEqual(notches(3));
      const trackpad = [1, 2, 4, 8, 12, 4].map((n) => n / Math.fround(zoom));
      expect(stream(trackpad, 16.7, { view }).by, `${zoom} ${screen}, a trackpad`).toEqual(pixels(trackpad));
    }
  });
  test("on Windows and Linux", () => {
    for (const step of [100, 120, 125, 240]) expect(stream([step, step, -step], 50).by).toEqual(notches(1));
    // 3D has a pace of its own.
    expect(stream([120], 0, {}, NOTCH.space).by).toEqual(notches(1, 1.1));
  });
  test("in lines and pages, and by parts of a line for a trackpad", () => {
    expect(stream([3, 3, 1, 1], 50, { deltaMode: 1 }).by).toEqual(notches(4));
    expect(stream([-1], 0, { deltaMode: 2 }).by).toEqual(notches(-1));
    // A tenth of a line as a Mac has it, not made whole.
    expect(stream([slow / 40], 0, { deltaMode: 1 }).by).toEqual(notches(1));
    const parts = [0.05, 0.25, 0.5, 0.25];
    expect(stream(parts, 16.7, { deltaMode: 1 }).by).toEqual(pixels(parts.map((p) => p * 40)));
  });
  test("lines are asked for before the number, or Firefox tells it in pixels", () => {
    const read: string[] = [];
    const told = (name: string, v: number) => (read.push(name), v);
    wheelOf(NOTCH.flat)({ get deltaMode() { return told("mode", 1); }, get deltaY() { return told("y", 1); }, get deltaX() { return told("x", 0); }, ctrlKey: false, shiftKey: false, timeStamp: 0 });
    expect(read[0]).toBe("mode");
  });
  test("with Ctrl it is no pinch, and with Shift it isn't sideways", () => {
    for (const step of [-120, -slow]) expect(stream([step], 0, { ctrlKey: true })).toEqual({ by: notches(-1), pinches: 0 });
    for (const step of [100, slow]) expect(stream([0], 0, { shiftKey: true, deltaX: step }).by).toEqual(notches(1));
    expect(stream([0], 0, { deltaX: 100 }).by).toBe(1);
  });
});

describe("a trackpad goes by its pixels", () => {
  /** A swipe with two fingers on a Mac, and how it runs out: whole pixels. */
  const swipe = [1, 2, 4, 9, 16, 24, 31, 34, 32, 30, 27, 24, 22, 20, 17, 16, 14, 12, 11, 9, 8, 8, 7, 6, 5, 4, 4, 4, 3, 3, 2, 2, 2, 1, 1, 1, 1, 1];
  test("a swipe and its tail, 60 and 120 times a second", () => {
    for (const every of [16.7, 8.35]) expect(stream(swipe, every)).toEqual({ by: pixels(swipe), pinches: 0 });
    expect(stream(swipe, 16.7).by).toBeLessThan(1.5);
    expect(stream(swipe, 16.7, {}, NOTCH.space).by).toEqual(pixels(swipe));
  });
  test("a wheel that spins freely in many small steps adds up to notches, but to no more than one a frame", () => {
    const steps = Array(40).fill(12.5);
    expect(stream(steps, 8).by).toEqual(pixels(steps));
    // 60 pixels every 8 ms would be 1.6 notches a frame.
    const all = stream(Array(60).fill(60), 8).by;
    expect(all).toBeLessThanOrEqual(NOTCH.flat ** 30 + 1e-9);
    expect(all).toBeGreaterThan(NOTCH.flat ** 28);
  });
  test("a flick is no more than a notch, and one back within the same frame goes back", () => {
    expect(stream([600], 0).by).toEqual(notches(1));
    expect(stream([600, -600], 4).by).toEqual(notches(-1));
  });
  test("a pinch goes with the fingers", () => {
    const pinch = [-0.35, -1.2, -2.85, -4.4, -5.13, -3.9, -2.2, -0.75, -0.1];
    const { by, pinches } = stream(pinch, 16.7, { ctrlKey: true });
    expect(pinches).toBe(pinch.length);
    expect(by).toBeCloseTo(Math.exp(pinch.reduce((a, b) => a + b, 0) * 0.01), 9);
    expect(stream([100 * Math.log(1.2)], 0, { ctrlKey: true }).by).toBeCloseTo(1.2, 9);
  });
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
