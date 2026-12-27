// Nothing that is typed may go missing while its picture is being made.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Plot } from "./state";

/** Pictures are made when the test says so. */
const { waiting } = vi.hoisted(() => ({ waiting: [] as (() => void)[] }));
vi.mock("./render", () => ({
  renderPlot: (plot: Plot) => new Promise((done) => waiting.push(() => done({ plot, picture: { src: "", w: 1, h: 1 }, text: "" }))),
}));
const key = "c_1/message";
const settled = () => new Promise((r) => setTimeout(r, 5));
const made = async () => (await settled(), waiting.shift()!(), await settled());
let plots: typeof import("./drafts").plots;
let keep: typeof import("./keep").keep;
let plot: (latex: string) => Plot;
const latex = (p?: Plot) => p?.rows.map((r) => (r.kind === "maths" ? r.latex : r.kind));
beforeEach(async () => {
  waiting.length = 0;
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.resetModules();
  ({ plots } = await import("./drafts"));
  ({ keep } = await import("./keep"));
  const { emptyPlot, maths } = await import("./state");
  plot = (latex) => ({ ...emptyPlot(), rows: [maths(latex)] });
});
afterEach(() => void vi.unstubAllGlobals());
const open = (at = key) => {
  const kept = keep(() => undefined, () => at);
  plots.setLive({ key: at, flush: kept.flush, show: kept.show });
  return kept;
};
const close = (kept: ReturnType<typeof keep>) => (void kept.flush(), plots.setLive());

test("a calculator that is opened again at once has what was typed, and an older picture doesn't undo what is newer", async () => {
  const first = open();
  first.changed(plot("y=x"));
  close(first);
  expect(latex(plots.newest(key).plot)).toEqual(["y=x"]);
  const second = open();
  second.changed(plot("y=2x"));
  await made();
  expect(latex(plots.newest(key).plot)).toEqual(["y=2x"]);
  expect(plots.state(key).marked).toBe(true);
  close(second);
  await made();
  expect(latex(plots.state(key).draft?.plot)).toEqual(["y=2x"]);
  expect(plots.state(key).marked).toBe(false);
  expect(plots.ahead(key)).toBeUndefined();
});
test("what was closed a moment ago still goes with the message, in a new chat too", async () => {
  close((() => { const kept = open("new/message"); kept.changed(plot("y=x")); return kept; })());
  expect(plots.goesAlong(plots.state("new/message"))).toBe(true);
  plots.move("new/message", key);
  const taken = plots.take(key);
  await made();
  expect(latex((await taken)?.plot)).toEqual(["y=x"]);
  expect(plots.state("new/message").draft).toBeUndefined();
});
test("another plot that is put on the pad isn't replaced by the picture of the last", async () => {
  const kept = open();
  kept.changed(plot("y=x"));
  void kept.flush();
  plots.replace(key, { plot: plot("y=3"), picture: { src: "", w: 1, h: 1 }, text: "" });
  await made();
  expect(latex(plots.state(key).draft?.plot)).toEqual(["y=3"]);
});
test("a page that is left before the picture is there leaves the formulas for the next one", async () => {
  open().changed(plot("y=x"));
  plots.leave(key);
  vi.resetModules();
  const next = await import("./drafts");
  const found = next.plots.newest(key);
  expect([latex(found.plot), found.undrawn]).toEqual([["y=x"], true]);
  next.plots.replace(key);
  expect(next.plots.newest(key).plot).toBeUndefined();
});
