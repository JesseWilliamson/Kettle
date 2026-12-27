import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { answer, type Ask } from "./ask";
import { Engine } from "./engine";
import { patchOf, putBelow, teachersId } from "./hand";
import { emptyPlot, maths, type Maths, type Plot } from "./state";

/** The worker, in this thread. */
class Here {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror = null;
  private engine = new Engine();
  postMessage(ask: Ask) {
    const data = answer(this.engine, ask);
    setTimeout(() => this.onmessage?.({ data }));
  }
  terminate() {
    this.onmessage = null;
  }
}
vi.mock("@/lib/draw/panel", () => ({ openPad: vi.fn(), panelNow: () => ({ side: false, open: true, tool: "plot" }) }));
vi.mock("./render", () => ({ renderPlot: async (plot: Plot) => ({ plot, picture: { src: "data:,", w: 1, h: 1 }, text: "" }) }));

const key = "c_1/message";
let mod: typeof import("./teach");
let plots: typeof import("./drafts").plots;
let createPad: typeof import("./pad").createPad;
const wait = (ms = 20) => new Promise((done) => setTimeout(done, ms));
beforeEach(async () => {
  vi.resetModules();
  const stored = new Map<string, string>();
  vi.stubGlobal("Worker", Here);
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {} }));
  vi.stubGlobal("localStorage", { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v), removeItem: (k: string) => stored.delete(k) });
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("document", { querySelector: () => null, documentElement: { dataset: {} } });
  vi.stubGlobal("location", { pathname: "/c/c_1" });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  mod = await import("./teach");
  ({ plots } = await import("./drafts"));
  ({ createPad } = await import("./pad"));
});
afterEach(() => vi.unstubAllGlobals());

const row = (latex: string) => ({ ...maths(latex), id: teachersId() }) as Maths;
const start = (): Plot => ({ ...emptyPlot(), rows: [{ ...maths("y=x"), id: "own" }] });
const adds = (before: Plot, latex: string, seen = {}) => {
  const after = { ...before, rows: putBelow(before.rows, row(latex)) };
  return { after, patch: patchOf(before, after, seen) };
};
const latexes = (plot?: Plot) => plot?.rows.map((r) => (r as Maths).latex);
/** The calculator, open with what there is. */
function open() {
  const pad = createPad(plots.newest(key).plot ?? emptyPlot(), { changed: () => plots.changed(key, pad.store.getState().plot), drawn() {} });
  plots.setLive({ key, flush: async () => {}, show() {}, pad });
  return { pad, now: () => latexes(pad.store.getState().plot) };
}
const goes = () => plots.goesAlong(plots.state(key));

test("closed, it is put with the chat's plot, isn't sent for the person, and is undone step by step once it opens", async () => {
  const one = adds(start(), "y=1");
  plots.set(key, { plot: start(), picture: { src: "", w: 1, h: 1 }, text: "" });
  plots.markSent(key);
  mod.calculatorNow(key);
  mod.teach(key, one.patch);
  mod.teach(key, adds(one.after, "y=2").patch);
  await wait();
  expect(latexes(plots.newest(key).plot)).toEqual(["y=x", "y=1", "y=2"]);
  expect(goes()).toBe(false);
  const { pad, now } = open();
  expect(now()).toEqual(["y=x", "y=1", "y=2"]);
  pad.undo();
  expect(now()).toEqual(["y=x", "y=1"]);
  pad.undo();
  expect(now()).toEqual(["y=x"]);
  pad.close();
});

test("what the person has changed and not sent still goes with their next message", async () => {
  plots.set(key, { plot: start(), picture: { src: "", w: 1, h: 1 }, text: "" });
  expect(goes()).toBe(true);
  mod.calculatorNow(key);
  mod.teach(key, adds(start(), "y=1").patch);
  await wait();
  expect(goes()).toBe(true);
  expect(latexes((await plots.take(key))?.plot)).toEqual(["y=x", "y=1"]);
});

test("open, the view goes along, unless the person looks around themselves", async () => {
  plots.set(key, { plot: start(), picture: { src: "", w: 1, h: 1 }, text: "" });
  plots.markSent(key);
  const { pad } = open();
  mod.calculatorNow(key);
  const seen = { view: { x: [0, 4] as [number, number], y: [0, 4] as [number, number] } };
  mod.teach(key, adds(start(), "y=1", seen).patch);
  await wait();
  expect(pad.store.getState().plot.view.y[0]).toBeCloseTo(0);
  expect(goes()).toBe(false);
  await wait(420);
  pad.look({ view: { x: [50, 60], y: [50, 60], ratio: 1 } });
  expect(goes(), "now it is the person's").toBe(true);
  mod.teach(key, adds(pad.store.getState().plot, "y=2", seen).patch);
  await wait();
  expect(pad.store.getState().plot.view.x).toEqual([50, 60]);
  expect(latexes(pad.store.getState().plot)).toEqual(["y=x", "y=1", "y=2"]);
  expect(mod.calculatorNow(key).calculator?.missed).toEqual(["view"]);
  expect(mod.calculatorNow(key).calculator?.missed, "told once").toBeUndefined();
  pad.close();
});
