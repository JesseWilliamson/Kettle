// The view in 3D as far as it goes without a screen: where the box and its
// numbers are, turning and zooming, what is under the pointer, and the shading of
// a picture. What it looks like needs a browser.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { colors, mix, rgb, STROKES } from "@/lib/draw/palette";
import { recolor } from "@/lib/draw/recolor";
import { Engine } from "./engine";
import type { Shown } from "./space";
import { find, labels } from "./space-find";
import { takeInHand } from "./space-hand";
import { SHADE } from "./space-shaders";
import { around, eyeOf, moved, pivotOf, placeIn, seen, sight, STEEPEST, steps, turnedBy, zoomedBy, type Eye, type Turned, type V3, type Written } from "./space-view";
import { boxSteps } from "./solids";
import { SETTINGS, START_BOX, type Look, type Row, type Span } from "./state";

const NONE = { top: 0, right: 0, bottom: 0, left: 0 };
const size = { w: 500, h: 520 };
const at = (box: Turned = START_BOX, on = size, covered = NONE) => eyeOf(box, on, covered, true);
const corners = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z): V3 => [x, y, z])));
const turns = Array.from({ length: 25 }, (_, i) => -Math.PI + (i * Math.PI) / 12 + (i % 3) * 0.02);
const tilts = [-STEEPEST, -1.2, -0.42, -0.05, 0, 0.05, 0.42, 0.95, 1.4, STEEPEST];
const sizes = [size, { w: 390, h: 300 }, { w: 900, h: 620 }, { w: 320, h: 260 }];
const every = (check: (box: Turned, on: typeof size) => void, of: Partial<Turned> = {}) => {
  for (const on of sizes) for (const turn of turns) for (const tilt of tilts) check({ ...START_BOX, ...of, turn, tilt }, on);
};

describe("the box on the screen", () => {
  test("it stays on the canvas however it is turned, in the middle of what isn't covered", () => {
    const covered = { top: 10, right: 0, bottom: 60, left: 40 };
    every((box, on) => {
      const eye = at(box, on, covered);
      for (const c of corners) {
        const { x, y } = seen(eye, c);
        expect(x).toBeGreaterThan(covered.left);
        expect(x).toBeLessThan(on.w);
        expect(y).toBeGreaterThan(covered.top);
        expect(y).toBeLessThan(on.h - covered.bottom);
      }
      expect(eye.x).toBe(40 + (on.w - 40) / 2);
    });
  });
  test("0 stays where it is on the screen while it is turned, whatever the axes hold, and all of the box is seen", () => {
    const start = START_BOX;
    const boxes: Partial<Turned>[] = [{}, zoomedBy({ ...start, x: [-1, 9], z: [-3, 4] }, 0.9), { x: [0, 10], y: [0, 10], z: [0, 10] }, { x: [-8, 0.5], z: [-100, 1] }];
    for (const of of boxes)
      for (const covered of [NONE, { top: 0, right: 0, bottom: 60, left: 40 }])
        for (const on of sizes) {
          const box = { ...start, ...of };
          const zero = (["x", "y", "z"] as const).map((k) => -(box[k][0] + box[k][1]) / (box[k][1] - box[k][0])) as V3;
          const place = seen(at(box, on, covered), zero);
          for (const turn of turns)
            for (const tilt of tilts) {
              const eye = at({ ...box, turn, tilt }, on, covered);
              const now = seen(eye, zero);
              expect(Math.hypot(now.x - place.x, now.y - place.y)).toBeLessThan(1e-6);
              for (const { x, y } of corners.map((c) => seen(eye, c))) {
                expect(Math.min(x - covered.left, on.w - x)).toBeGreaterThan(0);
                expect(Math.min(y, on.h - covered.bottom - y)).toBeGreaterThan(0);
              }
            }
        }
  });
  test("where 0 isn't in the box, it is turned about what is nearest to it", () => {
    expect(pivotOf({ x: [2, 4], y: [-9, -3], z: [-1, 3] })).toEqual([-1, 1, -0.5]);
    const eye = at({ ...START_BOX, x: [2, 4], y: [-9, -3], z: [-1, 3], turn: 2, tilt: -0.3 });
    expect(seen(eye, [-1, 1, -0.5])).toMatchObject({ x: expect.closeTo(eye.x, 9), y: expect.closeTo(eye.y, 9) });
  });
  test("it is as large from every side, and whatever it holds", () => {
    const { unit } = at();
    for (const turn of turns) for (const tilt of tilts) expect(at({ ...START_BOX, turn, tilt }).unit).toBe(unit);
    expect(at(zoomedBy(START_BOX, 7)).unit).toBe(unit);
  });
  test("from the front, x goes right, y away and z up", () => {
    const eye = at({ ...START_BOX, turn: 0, tilt: 0 });
    const [o, x, y, z] = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]].map((p) => seen(eye, p as V3));
    expect(x.x).toBeGreaterThan(o.x + 50);
    expect(z.y).toBeLessThan(o.y - 50);
    expect(y.near).toBeLessThan(o.near);
  });
  test("a line of sight goes through the place it is asked for", () => {
    const eye = at({ ...START_BOX, x: [-1, 9], turn: 2.1, tilt: -0.7 });
    for (const p of [[0.3, -0.8, 0.5], [-1, 1, 1]] as V3[]) {
      const { x, y, near } = seen(eye, p);
      const { from, to } = sight(eye, x, y);
      const t = (eye.away - near) / eye.away;
      from.forEach((v, k) => expect(v + to[k] * t).toBeCloseTo(p[k], 9));
    }
  });
  test("no canvas to speak of is no reason to fail", () => {
    for (const on of [{ w: 0, h: 0 }, { w: 40, h: 5000 }]) expect(at(START_BOX, on, { ...NONE, bottom: 100 }).unit).toBeGreaterThan(0);
  });
});

describe("another box", () => {
  test("an old shape is where it was in the plot", () => {
    const [from, to] = [{ ...START_BOX }, { ...START_BOX, x: [-1, 9] as Span, y: [-20, 20] as Span }];
    const { scale, shift } = moved(from, to);
    const old: V3 = [0.4, -0.2, 0.9];
    const now = old.map((v, k) => v * scale[k] + shift[k]) as V3;
    placeIn(to, now).forEach((v, k) => expect(v).toBeCloseTo(placeIn(from, old)[k], 9));
  });
  test("turning stops straight above and below, and goes round for ever", () => {
    expect(turnedBy(START_BOX, 0, 99).tilt).toBe(STEEPEST);
    expect(turnedBy(START_BOX, 0, -99).tilt).toBe(-STEEPEST);
    let box = START_BOX;
    for (let i = 0; i < 100; i++) box = turnedBy(box, 1, 0);
    expect(Math.abs(box.turn)).toBeLessThanOrEqual(Math.PI);
    expect(Math.cos(box.turn)).toBeCloseTo(Math.cos(START_BOX.turn + 100), 9);
  });
  test("zooming holds as much more on every side, about 0 or what is nearest to it, in readable numbers", () => {
    const box = zoomedBy({ ...START_BOX, y: [-1, 4], z: [100, 102] }, 1 / 1.3);
    expect(box.x).toEqual([-3.84615, 3.84615]);
    expect(box.y).toEqual([-0.76923, 3.07692]);
    expect(box.z).toEqual([100, 101.538462]);
    expect(zoomedBy({ ...START_BOX, z: [-9, -4] }, 2).z).toEqual([-14, -4]);
    expect(zoomedBy(zoomedBy(START_BOX, 1.25), 0.8)).toEqual(START_BOX);
  });
  test("0 stays where it is drawn, however often and far it is zoomed", () => {
    const at = (box: Turned) => seen(eyeOf(box, { w: 700, h: 500 }, { top: 0, right: 0, bottom: 0, left: 0 }, true), moved({ x: [-1, 1], y: [-1, 1], z: [-1, 1] }, box).shift);
    const share = ([a, b]: Span) => a / (b - a);
    for (const start of [START_BOX, { ...START_BOX, x: [-9, 29], y: [-9, 29], z: [-9, 29] } as Turned, { ...START_BOX, x: [-1, 9], y: [-30, 2] } as Turned]) {
      const from = at(start);
      let box = start;
      const steps = Array.from({ length: 60 }, (_, i) => 1.5 ** Math.abs(Math.sin(i + 1)));
      for (const by of [...steps, ...steps.map((s) => 1 / s), ...steps.map((s) => 1 / s), ...steps]) {
        box = zoomedBy(box, by);
        const { x, y } = at(box);
        expect(Math.hypot(x - from.x, y - from.y)).toBeLessThan(0.1);
      }
      for (const k of ["x", "y", "z"] as const) expect(share(box[k])).toBeCloseTo(share(start[k]), 4);
    }
  });
  test("a box around 0 is still around it after going very far out and back", () => {
    let box = START_BOX;
    for (let i = 0; i < 37; i++) box = zoomedBy(box, 1.5);
    expect(box.x[1]).toBeGreaterThan(1e7);
    for (let i = 0; i < 34; i++) box = zoomedBy(box, 1 / 1.5);
    for (const k of ["x", "y", "z"] as const) expect(box[k][0]).toBe(-box[k][1]);
  });
  test("zooming has two ends, and always a way back", () => {
    for (const [factor, back] of [[0.5, 2], [2, 0.5]]) {
      let box: Turned = { ...START_BOX, y: [1000, 1001] };
      for (let i = 0; i < 300; i++) box = zoomedBy(box, factor);
      for (const k of ["x", "y", "z"] as const) {
        expect(box[k][0]).toBeLessThan(box[k][1]);
        expect(box[k].every(Number.isFinite)).toBe(true);
      }
      expect(zoomedBy(box, factor)).toEqual(box);
      expect(zoomedBy(box, back)).not.toEqual(box);
    }
    expect(zoomedBy(START_BOX, NaN)).toEqual(START_BOX);
  });
});

/** The gap between a text and the outline of the box, below 0 where it is on it. Neither has a dent, so some line keeps them apart. */
const gap = (eye: Eye, t: Written) => {
  const hull = corners.map((c) => seen(eye, c));
  const sides = hull.flatMap((p) => hull.map((q) => [q.y - p.y, p.x - q.x])).concat([[1, 0], [-1, 0], [0, 1], [0, -1]]);
  return Math.max(...sides.filter(([a, b]) => Math.hypot(a, b) > 0.5).map(([a, b]) => {
    const [nx, ny] = [a / Math.hypot(a, b), b / Math.hypot(a, b)];
    return t.x * nx + t.y * ny - (Math.abs(nx) * t.w + Math.abs(ny) * t.h) / 2 - Math.max(...hull.map((p) => p.x * nx + p.y * ny));
  }));
};
const width = (text: string, name: boolean) => text.length * (name ? 7.5 : 6.3);
const over = (a: Written, b: Written) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2;

describe("numbers and names", () => {
  test("their steps are those of the lines on the surfaces", () => {
    for (const box of [START_BOX, zoomedBy(START_BOX, 0.013), { ...START_BOX, x: [0, 7] as Span }]) expect(steps(box)).toEqual(boxSteps(box));
  });
  const boxes: Partial<Turned>[] = [{}, { x: [0, 100_000], y: [1000.1, 1000.2], z: [-1e-6, 1e-6] }, { x: [-0.5, 0.25], y: [-300, 300], z: [0, 1] }];
  test("from every side, they are around the box, on the canvas and clear of each other", () => {
    for (const of of boxes)
      every((box, on) => {
        const eye = at(box, on);
        const { texts } = around(eye, box, SETTINGS, width);
        texts.forEach((t, i) => {
          for (const other of texts.slice(i + 1)) expect(over(t, other)).toBe(false);
          expect(t.x - t.w / 2).toBeGreaterThanOrEqual(0);
          expect(t.x + t.w / 2).toBeLessThanOrEqual(on.w);
          expect(t.y - t.h / 2).toBeGreaterThanOrEqual(0);
          expect(t.y + t.h / 2).toBeLessThanOrEqual(on.h);
          // Long ones that would leave a small canvas are moved onto it, so only the short ones are sure to be beside the box.
          if (of === boxes[0]) expect(gap(eye, t), `${JSON.stringify(t)} ${on.w} × ${on.h}, ${box.turn} ${box.tilt}`).toBeGreaterThan(3);
        });
        expect(texts.filter((t) => t.name).length).toBeGreaterThanOrEqual(2);
      }, of);
  });
  test("at the start there are enough of them, with their marks", () => {
    const { texts, ticks } = around(at(), START_BOX, SETTINGS, width);
    expect(texts.filter((t) => t.name).map((t) => t.text).sort()).toEqual(["x", "y", "z"]);
    expect(texts.filter((t) => !t.name).length).toBeGreaterThanOrEqual(13);
    expect(texts.map((t) => t.text)).toContain("−4");
    expect(ticks).toHaveLength(texts.length - 3);
  });
  test("the side that points at the eye has none", () => {
    const above = { ...START_BOX, tilt: STEEPEST };
    expect(around(at(above), above, SETTINGS, width).texts.filter((t) => t.name).map((t) => t.text).sort()).toEqual(["x", "y"]);
  });
  test("somebody's own names, and no numbers when they are off", () => {
    const { texts, ticks } = around(at(), START_BOX, { names: ["Time", "", "Height in metres"], numbers: false }, width);
    expect(texts.map((t) => t.text).sort()).toEqual(["Height in metres", "Time", "y"]);
    expect(texts.find((t) => t.upwards)?.text).toBe("Height in metres");
    expect(ticks).toEqual([]);
  });
});

const things = (rows: [string, Partial<Look & { ranges: Record<string, [string, string]> }>?][], box: Turned = START_BOX) => {
  const engine = new Engine();
  const all = rows.map(([latex, more], i): Row => ({ id: "r" + i, kind: "maths", latex, color: "$red", ...more }));
  engine.read({ rows: all, space: true, settings: SETTINGS });
  return all.flatMap((row) => engine.solid(row.id, box, 0.5).map((built): Shown => ({ row: row.id, look: row as Look, words: (row as Look).label, built, box })));
};
describe("what is under the pointer", () => {
  const eye = at();
  const look = (all: Shown[], p: V3, clear = false, box: Turned = START_BOX) => {
    const { x, y } = seen(at(box), p);
    return find(at(box), box, all, x, y, clear);
  };
  test("the side of a surface that is seen, in the numbers of the plot", () => {
    const hit = look(things([["x^2+y^2+z^2=9"]]), [0, 0, 0])!;
    expect(hit.row).toBe("r0");
    expect(Math.hypot(hit.x, hit.y, hit.z)).toBeCloseTo(3, 1);
    expect(hit.x * eye.towards[0] + hit.y * eye.towards[1] + hit.z * eye.towards[2]).toBeGreaterThan(2.9);
    expect(find(eye, START_BOX, things([["x^2+y^2+z^2=9"]]), 5, 5, false)).toBeUndefined();
  });
  test("a point before the surface it lies on, unless the surface is in front of it", () => {
    const all = things([["z=0"], ["\\left(1,2,0\\right)"], ["\\left(1,2,-4\\right)"]]);
    expect(look(all, [0.2, 0.4, 0])).toMatchObject({ row: "r1", x: expect.closeTo(1, 5), y: expect.closeTo(2, 5), z: 0 });
    expect(look(all, [0.2, 0.4, -0.8])?.row).toBe("r0");
    expect(look(all, [0.2, 0.4, -0.8], true)).toMatchObject({ row: "r2", z: expect.closeTo(-4, 5) });
  });
  test("a curve, a little beside it too", () => {
    const all = things([["\\left(t,0,0\\right)", { ranges: { t: ["-5", "5"] } }]]);
    const { x, y } = seen(eye, [0.5, 0, 0]);
    const hit = find(eye, START_BOX, all, x + 2, y + 5, false)!;
    expect([hit.y, hit.z]).toEqual([0, 0]);
    expect(Math.abs(hit.x - 2.5)).toBeLessThan(0.4);
    expect(find(eye, START_BOX, all, x, y + 30, false)).toBeUndefined();
  });
  test("old shapes in a new box, and nothing beyond its sides", () => {
    const all = things([["z=1"], ["\\left(4,4,4\\right)"]]);
    const box = zoomedBy(START_BOX, 0.5);
    expect(look(all, [0, 0, 0.4], false, box)).toMatchObject({ row: "r0", x: expect.closeTo(0, 5), z: expect.closeTo(1, 5) });
    expect(look(all, [1.6, 1.6, 1.6], false, box)?.row).not.toBe("r1");
  });
  test("labels go beside their points, and not over each other or the numbers", () => {
    const all = things([["\\left(1,2,0\\right)", { label: "A" }], ["\\left(1,2,0\\right)", { label: "B" }], ["\\left(9,9,9\\right)", { label: "away" }], ["z=0", { label: "floor" }]]);
    const put = labels(eye, START_BOX, all, (t) => t.length * 7, []);
    expect(put.map((t) => t.text)).toEqual(["A", "B", "floor"]);
    put.forEach((t, i) => put.slice(i + 1).forEach((o) => expect(over(t, o)).toBe(false)));
    const hidden = things([["\\left(1,2,-4\\right)", { label: "under" }], ["z=0"]]);
    expect(labels(eye, START_BOX, hidden, () => 30, [])).toEqual([]);
    expect(labels(eye, START_BOX, hidden, () => 30, [], true)).toHaveLength(1);
    const { x, y } = seen(eye, [0.2, 0.4, 0]);
    expect(Math.hypot(put[0].x - x, put[0].y - y)).toBeLessThan(30);
  });
});

describe("the shading of a picture", () => {
  test("every shade on white is found again as the same share of its colour in the dark", () => {
    const [light, dark] = [false, true].map((d) => colors({ dark: d, accent: "#339cff" }));
    const paper = "#1c1c1c";
    for (const name of STROKES)
      for (let share = SHADE.least; share <= SHADE.lit; share += 0.05) {
        const pixel = new Uint8ClampedArray([...rgb(mix(light[name], "#ffffff", share))!, 255]);
        recolor(pixel, { accent: "#339cff" }, dark, rgb(paper)!);
        const wanted = rgb(mix(dark[name], paper, share))!;
        wanted.forEach((v, i) => expect(Math.abs(v - pixel[i]), `${name} ${share.toFixed(2)}`).toBeLessThan(4));
      }
  });
  test("full in the light and paler in the shade", () => {
    expect(SHADE.lit).toBeGreaterThan(SHADE.dim);
    expect(Math.min(SHADE.dim * SHADE.far, SHADE.least)).toBeGreaterThan(0.1);
  });
});

describe("by hand", () => {
  let frames: ((now: number) => void)[] = [];
  let now = 0;
  const frame = (ms = 16) => {
    now += ms;
    for (const f of frames.splice(0)) f(now);
  };
  beforeEach(() => {
    frames = [];
    now = 0;
    vi.stubGlobal("requestAnimationFrame", (f: (now: number) => void) => frames.push(f));
    vi.stubGlobal("cancelAnimationFrame", () => (frames = []));
    vi.stubGlobal("document", new EventTarget());
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.spyOn(performance, "now").mockImplementation(() => now);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  function held(box: Turned = START_BOX) {
    const canvas = Object.assign(new EventTarget(), { style: {} as Record<string, string>, hasAttribute: () => false, removeAttribute: vi.fn(), setPointerCapture: vi.fn(), tabIndex: -1, clientWidth: 800, clientHeight: 700 });
    const told: { box: Turned; done: boolean }[] = [];
    const hand = takeInHand(canvas as unknown as HTMLCanvasElement, box, { box: (b, done) => told.push({ box: b, done }), radius: () => 200 });
    const fire = (type: string, { later = 0, ...more }: { later?: number; [key: string]: unknown }) => canvas.dispatchEvent(Object.assign(Object.defineProperty(new Event(type, { cancelable: true }), "timeStamp", { value: now + later }), { pointerId: 1, pointerType: "mouse", button: 0, clientX: 0, clientY: 0, deltaMode: 0, deltaY: 0, ...more }));
    /** It is let go after a moment without moving, unless that is said. */
    const pointer = (type: string, clientX: number, clientY = 0, more = {}) => fire("pointer" + type, { clientX, clientY, later: type === "up" ? 200 : 0, ...more });
    return { canvas, hand, told, fire, pointer };
  }
  test("a drag turns it with the hand, once a frame, and says when it is let go", () => {
    const { told, pointer } = held();
    pointer("down", 100);
    pointer("move", 103);
    for (const x of [123, 143, 203]) pointer("move", x, 20);
    expect(told).toEqual([]);
    frame();
    expect(told).toHaveLength(1);
    expect(told[0].box.turn).toBeCloseTo(START_BOX.turn + 0.5, 6);
    expect(told[0].box.tilt).toBeCloseTo(START_BOX.tilt + 0.1, 6);
    pointer("up", 203, 20);
    expect(told.at(-1)).toMatchObject({ done: true, box: told[0].box });
    frame();
    expect(told).toHaveLength(2);
  });
  /** A quick swipe to the right. */
  const swipe = ({ pointer }: ReturnType<typeof held>) => {
    pointer("down", 100);
    [103, 110, 120, 130].forEach((x, i) => pointer("move", x, 0, { later: 16 * i }));
    pointer("up", 130, 0, { later: 50 });
  };
  test("it goes on turning after a swipe, more and more slowly, and says it is done once", () => {
    const all = held();
    swipe(all);
    const { told } = all;
    expect(told.at(-1)!.done).toBe(false);
    const from = told.at(-1)!.box.turn;
    for (let i = 0; i < 200; i++) frame();
    const gone = told.map((t) => t.box.turn);
    expect(gone.at(-1)! - from).toBeGreaterThan(0.3);
    expect(gone.at(-1)! - gone.at(-2)!).toBeLessThan(gone[2] - gone[1]);
    expect(told.map((t) => t.done)).toEqual([...told.slice(1).map(() => false), true]);
  });
  test("a press, a key anywhere or something typed ends that at once, and who wants less motion has none", () => {
    const typed = Object.assign(new Event("keydown"), { key: "x" });
    for (const stop of [(h: ReturnType<typeof held>) => h.pointer("down", 0), () => document.dispatchEvent(typed), (h: ReturnType<typeof held>) => h.hand.halt(), (h: ReturnType<typeof held>) => h.fire("keydown", { key: "x" })]) {
      const all = held();
      swipe(all);
      frame();
      stop(all);
      const n = all.told.length;
      expect(all.told.at(-1)!.done).toBe(true);
      for (let i = 0; i < 5; i++) frame();
      expect(all.told).toHaveLength(n);
      all.hand.close();
    }
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const all = held();
    swipe(all);
    expect(all.told.at(-1)!.done).toBe(true);
    expect(frames).toHaveLength(0);
  });
  test("a tap turns nothing", () => {
    const { told, pointer } = held();
    pointer("down", 100, 0, { pointerType: "touch" });
    pointer("move", 105);
    pointer("up", 105);
    frame();
    expect(told).toEqual([]);
  });
  test("two fingers zoom, and the one that stays goes on turning", () => {
    const { told, pointer } = held();
    pointer("down", 100);
    pointer("down", 200, 0, { pointerId: 2 });
    pointer("move", 300, 0, { pointerId: 2 });
    frame();
    expect(told.at(-1)!.box).toMatchObject({ x: [-2.5, 2.5], y: [-2.5, 2.5], turn: START_BOX.turn });
    pointer("up", 300, 0, { pointerId: 2 });
    pointer("move", 120);
    pointer("up", 120);
    expect(told.at(-1)).toMatchObject({ done: true, box: { x: [-2.5, 2.5], turn: expect.closeTo(START_BOX.turn + 0.1, 6) } });
  });
  test("a key takes it a step on, softly, and it ends where it should", () => {
    const { told, fire } = held();
    fire("keydown", { key: "ArrowRight" });
    for (let i = 0; i < 60; i++) frame();
    expect(told.filter((t) => t.done)).toHaveLength(1);
    expect(told.length).toBeGreaterThan(5);
    expect(told.at(-1)!.box.turn).toBeCloseTo(START_BOX.turn + (7.5 * Math.PI) / 180, 9);
    fire("keydown", { key: "+" });
    for (let i = 0; i < 60; i++) frame();
    expect(told.at(-1)).toMatchObject({ done: true, box: { x: [-4, 4] } });
    fire("keydown", { key: "+", ctrlKey: true });
    expect(frames).toHaveLength(0);
  });
  test("the wheel zooms a tenth a notch, one way and back", () => {
    const { told, fire } = held();
    for (const [deltaY, to] of [[-120, 5 / 1.1], [120, 5]]) {
      fire("wheel", { deltaY });
      for (let i = 0; i < 60; i++) frame();
      expect(told.at(-1)!.box.x[1]).toBeCloseTo(to, 3);
    }
  });
  test("a flick of the wheel takes it no further than half as much again, a pinch as far as the fingers go", () => {
    const { told, fire } = held();
    // All within a frame is one notch.
    for (let i = 0; i < 50; i++) fire("wheel", { deltaY: 900 });
    for (let i = 0; i < 90; i++) frame();
    expect(told.at(-1)!.box.x[1]).toBeCloseTo(5.5, 3);
    for (let i = 1; i < 50; i++) fire("wheel", { deltaY: 900, later: 16 * i });
    for (let i = 0; i < 90; i++) frame();
    expect(told.at(-1)!.box.x[1]).toBeCloseTo(8.25, 3);
    for (let i = 0; i < 50; i++) fire("wheel", { deltaY: -4, ctrlKey: true });
    for (let i = 0; i < 90; i++) frame();
    expect(told.at(-1)!.box.x[1]).toBeCloseTo(8.25 / Math.E ** 2, 3);
  });
  test("a box from elsewhere counts from then on, one that comes back late doesn't", () => {
    const { hand, told, pointer } = held();
    pointer("down", 100);
    pointer("move", 103);
    pointer("move", 123);
    frame();
    pointer("move", 143);
    frame();
    hand.follow(told[0].box);
    pointer("move", 163);
    frame();
    expect(told.at(-1)!.box.turn).toBeCloseTo(START_BOX.turn + 0.3, 6);
    pointer("up", 163);
    hand.follow({ ...START_BOX, turn: 0 });
    pointer("down", 0);
    pointer("move", 3);
    pointer("move", 23);
    pointer("up", 23);
    expect(told.at(-1)!.box.turn).toBeCloseTo(0.1, 6);
  });
  test("it gives back what it took", () => {
    const { canvas, hand, told, pointer } = held();
    expect(canvas.style).toMatchObject({ touchAction: "none", cursor: "grab" });
    hand.close();
    pointer("down", 0);
    pointer("move", 50);
    pointer("move", 90);
    expect(told).toEqual([]);
    expect(canvas.removeAttribute).toHaveBeenCalledWith("tabindex");
  });
});
