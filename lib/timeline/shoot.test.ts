// Pictures are made out of the way of the pen, and no message waits for them long.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Mark } from "@/lib/draw/pads";
import { emptyPlot, maths } from "@/lib/plot/state";
import { MOST_IMAGE } from "@/lib/schema/moments";
import type { Word } from "@/lib/schema/timeline";
import { handwritten } from "../../tests/support/handwriting";
import { prepareMoments, setFidelity, takeMoments } from "./shoot";
import { forgetStates, looksLike, showsAnother, stepped } from "./states";

/** What is painted, how long that takes, and for how long the pen has been up. */
const t = vi.hoisted(() => ({ painted: [] as string[], takes: 5, size: 3, off: 10_000, plot: false, level: "usual" }));
const paint = (what: string) => new Promise((done) => (t.painted.push(what), setTimeout(done, t.takes)));
vi.mock("@/lib/draw/render", () => ({ paintPart: (scene: Mark[]) => paint("board of " + scene.length) }));
vi.mock("@/lib/plot/render", () => ({ paintAlone: () => paint("plot") }));
vi.mock("@/lib/draw/small-png", () => ({ smallPng: async () => new Uint8Array(t.size) }));
vi.mock("@/lib/draw/hands", () => ({ handsOff: () => t.off, atCalculator: () => t.plot }));
vi.mock("@/lib/api", () => ({ api: { moments: async () => ({ level: t.level }) } }));

const key = "c_1/message";
const T = 1_800_000_000_000;
beforeEach(() => {
  vi.useFakeTimers({ now: T });
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("requestIdleCallback", (run: () => void) => setTimeout(run, 1));
  Object.assign(t, { painted: [], takes: 5, size: 3, off: 10_000, plot: false });
  setFidelity("usual");
});
afterEach(() => {
  forgetStates("c_1");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const said: Word[] = [{ text: "this", at: T + 3000 }];
const first = handwritten("3x", 0, 0) as unknown as Mark[];
const wrong = handwritten("+2", 150, 0) as unknown as Mark[];
/** Something is written, a mistake after it is taken back, and the right thing takes its place. */
function correct() {
  const right = handwritten("+5", 150, 0) as unknown as Mark[];
  showsAnother(key, "board", { scene: [] });
  stepped(key, "board", { scene: first }, { at: T, to: T + 1000, gone: [] });
  stepped(key, "board", { scene: [...first, ...wrong] }, { at: T + 2000, to: T + 3000, gone: [] });
  stepped(key, "board", { scene: first }, { at: T + 6000, to: T + 6100, gone: wrong.map((e) => e.id) });
  stepped(key, "board", { scene: [...first, ...right] }, { at: T + 7000, to: T + 8000, gone: [] });
}
/** Resolved by now, or not. */
async function taken(ms: number, out = {}) {
  let done: Awaited<ReturnType<typeof takeMoments>> | "not yet" = "not yet";
  void takeMoments(key, said, out).then((moments) => (done = moments));
  await vi.advanceTimersByTimeAsync(ms);
  return done as typeof done;
}

test("what is made ready while somebody finishes is there at once when they have", async () => {
  correct();
  prepareMoments(key, said);
  await vi.advanceTimersByTimeAsync(500);
  const [lost] = t.painted;
  expect(lost, "what was taken back comes first: the rest may not get its turn").toBe("board of " + (first.length + wrong.length));
  const made = t.painted.length;
  const moments = await taken(0);
  expect(moments).toContainEqual({ at: T + 6000, on: "board", lost: true, part: expect.any(Array), image: "AAAA" });
  expect(moments).toHaveLength(made);
  expect(t.painted, "nothing is painted twice").toHaveLength(made);
});

test("a message waits a quarter of a second at most, and goes with what there is", async () => {
  correct();
  t.takes = 100_000;
  expect(await taken(200)).toBe("not yet");
  expect(await taken(251)).toBeUndefined();
  correct();
  t.takes = 150;
  expect(await taken(251), "one was made in that time").toMatchObject([{ lost: true }]);
  expect(await taken(0), "with nothing to wait for, not at all").toHaveLength(1);
});

test("nothing is painted while the pen is down, or between two strokes of a word", async () => {
  correct();
  t.off = -1;
  prepareMoments(key, said);
  await vi.advanceTimersByTimeAsync(5000);
  t.off = 200;
  await vi.advanceTimersByTimeAsync(1000);
  expect(t.painted).toEqual([]);
  t.off = -1;
  expect(await taken(251)).toBeUndefined();
  expect(t.painted).toEqual([]);
  // That message is gone: the round for it doesn't go on.
  t.off = 10_000;
  await vi.advanceTimersByTimeAsync(5000);
  expect(t.painted).toEqual([]);
  prepareMoments(key, said);
  await vi.advanceTimersByTimeAsync(500);
  expect(t.painted.length).toBeGreaterThan(0);
});

test("on the calculator the slider may still be held, except in 3D", async () => {
  const at = (latex: string, space = false) => ({ plot: { ...emptyPlot(), space, rows: [{ ...maths(latex), id: "r" }] } });
  for (const space of [false, true]) {
    Object.assign(t, { painted: [], off: -1, plot: true });
    showsAnother(key, "plot", at("c=1", space));
    stepped(key, "plot", at("c=2", space), { at: T + 4000, to: T + 4000, gone: ["r"] });
    prepareMoments(key, said);
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.painted).toEqual(space ? [] : ["plot"]);
    expect(await taken(251)).toEqual(space ? undefined : [expect.objectContaining({ on: "plot", lost: true })]);
  }
  // On the whiteboard the pen goes first, whatever the picture shows.
  Object.assign(t, { painted: [], plot: false });
  showsAnother(key, "plot", at("c=1"));
  stepped(key, "plot", at("c=2"), { at: T + 4000, to: T + 4000, gone: ["r"] });
  expect(await taken(251)).toBeUndefined();
});

test("nothing is painted without words, when it is off, or while nobody knows whether it is", async () => {
  correct();
  const nothing = async (words = said, out = {}) => {
    prepareMoments(key, words, out);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await takeMoments(key, words, out)).toBeUndefined();
    expect(t.painted).toEqual([]);
  };
  await nothing([]);
  await nothing(said, { board: true });
  setFidelity("off");
  await nothing();
});

test("nothing is painted until the account has said how much it wants", async () => {
  vi.useRealTimers();
  vi.resetModules();
  const [fresh, states] = await Promise.all([import("./shoot"), import("./states")]);
  states.looksLike(key, "board", { scene: first });
  states.stepped(key, "board", { scene: [] }, { at: T + 6000, to: T + 6000, gone: first.map((e) => e.id) });
  expect(await fresh.takeMoments(key, said)).toBeUndefined();
  expect(t.painted).toEqual([]);
  t.level = "few";
  fresh.askFidelity();
  await new Promise((done) => setTimeout(done));
  expect(await fresh.takeMoments(key, said)).toMatchObject([{ lost: true }]);
  t.level = "off";
  fresh.askFidelity();
  await new Promise((done) => setTimeout(done));
  expect(await fresh.takeMoments(key, said)).toBeUndefined();
});

test("the calculator, and pictures that are too large to go", async () => {
  const plot = (latex: string) => ({ ...emptyPlot(), rows: [{ ...maths(latex), id: "r" }] });
  showsAnother(key, "plot", { plot: plot("y=x^2") });
  stepped(key, "plot", { plot: plot("y=x^3") }, { at: T + 5000, to: T + 5000, gone: ["r"] });
  looksLike(key, "plot", { plot: plot("y=x^3") });
  t.size = MOST_IMAGE;
  expect(await taken(251), "in base64 it is larger").toBeUndefined();
  expect(t.painted).toEqual(["plot"]);
});
