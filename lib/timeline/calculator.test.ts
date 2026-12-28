// The calculator the whole way: somebody works on its pad, and this is what the
// teacher is told and shown of it with what they say. Nothing is given by hand.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { answer, type Ask } from "@/lib/plot/ask";
import { Engine } from "@/lib/plot/engine";
import type { Maths, Plot } from "@/lib/plot/state";
import { FIDELITIES, LEVELS } from "@/lib/schema/moments";
import type { Word } from "@/lib/schema/timeline";
import { describeTimeline } from "@/lib/server/timeline";
import { choose } from "./moments";

/** The worker, in this thread. */
class Here {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  private engine = new Engine();
  postMessage(ask: Ask) {
    const data = answer(this.engine, ask);
    setTimeout(() => this.onmessage?.({ data }));
  }
  terminate() {
    this.onmessage = null;
  }
}
const levels = FIDELITIES.filter((f) => f !== "off");
const key = "c_1/message";
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
let open: { close(): void } | undefined;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  vi.stubGlobal("Worker", Here);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  vi.stubGlobal("requestAnimationFrame", (run: (now: number) => void) => setTimeout(() => run(performance.now()), 8));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  vi.resetModules();
});
afterEach(() => {
  open?.close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Somebody at the calculator with these rows, which they put there a while ago. */
async function atWork(...latex: string[]) {
  const { createPad } = await import("@/lib/plot/pad");
  const { plots } = await import("@/lib/plot/drafts");
  const { emptyPlot, maths } = await import("@/lib/plot/state");
  const { statesOf } = await import("./states");
  const { takeTimeline } = await import("./log");
  const pad = createPad({ ...emptyPlot(), rows: latex.map((l) => maths(l)) }, { changed: () => plots.changed(key, pad.store.getState().plot), drawn() {} });
  open = pad;
  const now = () => pad.store.getState().plot;
  /** Has the rows read, as the canvas does: until then nobody knows which are sliders. */
  const read = () => {
    const { rows, space, settings, box } = now();
    pad.work.want({ rows, space, settings, box });
  };
  plots.changed(key, now());
  takeTimeline(key);
  read();
  await pass(3000);
  const said: Word[] = [];
  const row = (i: number) => now().rows[i] as Maths;
  return {
    pad,
    read,
    row,
    say: (text: string) => said.push(...text.split(" ").map((text, i) => ({ text, at: Date.now() + i * 300 }))),
    /** Drags the slider in a row, a tenth every 50 ms. */
    async slide(i: number, to: number) {
      const from = Number(row(i).latex.split("=")[1]);
      const steps = Math.round(Math.abs(to - from) * 10);
      for (let n = 1; n <= steps; n++) {
        pad.slide(row(i).id, Number((from + ((to - from) * n) / steps).toFixed(1)));
        await pass(50);
      }
    },
    shown: (level: (typeof levels)[number]) => choose(statesOf(key, "plot"), said, LEVELS[level]).map((s) => s.plot!),
    told: () => describeTimeline(takeTimeline(key, said).timeline ?? {}, { calculator: { plot: now() } }).split("\n"),
  };
}
const latex = (i: number) => (plot: Plot) => (plot.rows[i] as Maths).latex;

test("a slider: from where, where it stopped and where to, with a picture of each", async () => {
  for (const [from, stop, to] of [[1, 4, 8], [8, 4, 0], [1, 10, 20]]) {
    vi.resetModules();
    const { say, slide, shown, told } = await atWork("y=x^2-4x+c", "c=" + from);
    say("okay I'm moving it");
    await slide(1, stop);
    say("now it touches the axis");
    await pass(1300);
    await slide(1, to);
    for (const level of levels) expect(shown(level).map(latex(1)), level).toEqual(expect.arrayContaining(["c=" + from, "c=" + stop]));
    await pass(1500);
    const lines = told();
    expect(lines.filter((l) => l.includes("changed")).map((l) => l.replace(/^\S+ /, ""))).toEqual([`changed row 2 from $c=${from}$ to $c=${stop}$`, `changed row 2 from $c=${stop}$ to $c=${to}$`]);
    expect(lines.findIndex((l) => l.includes("touches"))).toBe(lines.findIndex((l) => l.includes(`to $c=${stop}$`)) + 1);
  }
});

test("a slider that never stops: how it was when a sentence began, and where it turned", async () => {
  const { say, slide, shown, told } = await atWork("y=ax^2", "a=1");
  await slide(1, 3);
  say("here it gets steep");
  await slide(1, 6);
  await slide(1, 1);
  for (const level of ["usual", "detailed"] as const) {
    const [first, then, ...rest] = shown(level).map(latex(1));
    expect([first, rest]).toEqual(["a=1", []]);
    expect(Math.abs(Number(then.slice(2)) - 3), "within a quarter of a second").toBeLessThanOrEqual(0.5);
  }
  expect(told().filter((l) => l.includes("changed")).map((l) => l.replace(/^\S+ /, ""))).toEqual(["changed row 2 from $a=1$ to $a=6$", "changed row 2 from $a=6$ to $a=1$"]);
  // One that plays, or a hand that isn't quite still, doesn't fill the list.
  for (let i = 0; i < 40; i++) await slide(1, i % 2 ? 1 : 3);
  expect(told().filter((l) => l.includes("changed")).length).toBeLessThanOrEqual(4);
});

test("a slider that is moved as soon as it is there has moved, once it has stood", async () => {
  const { pad, row, read, slide, told } = await atWork("y=ax");
  pad.change({ rows: [row(0), { ...row(0), id: "slider1", latex: "a=1" }] });
  read();
  await pass(1200);
  await slide(1, 3);
  expect(told().map((l) => l.replace(/^\S+ /, ""))).toEqual(["added row 2", "changed row 2 from $a=1$ to $a=3$"]);
});

test("another part of it, degrees and axes are told, and shown as they were", async () => {
  const { pad, say, shown, told } = await atWork("y=\\sin(x)");
  say("this one goes up and down");
  await pass(4000);
  for (let i = 1; i <= 6; i++) {
    pad.look({ view: { x: [-10 * 2 ** i, 10 * 2 ** i], y: [-10 * 2 ** i, 10 * 2 ** i], ratio: 1 } });
    await pass(250);
  }
  await pass(500);
  say("why does it look like a block now");
  for (const level of levels) expect(shown(level).map((p) => p.view.x), level).toEqual([[-10, 10]]);
  await pass(2000);
  pad.change((plot) => ({ settings: { ...plot.settings, degrees: true } }));
  await pass(2000);
  expect(shown("usual").map((p) => [p.view.x[1], p.settings.degrees])).toEqual([[10, false], [640, false]]);
  expect(told().filter((l) => l.includes("changed")).map((l) => l.replace(/^\S+ /, ""))).toEqual(["changed the view from x −10 to 10, y −10 to 10 to x −640 to 640, y −640 to 640", "changed the settings from radians to degrees"]);
});
