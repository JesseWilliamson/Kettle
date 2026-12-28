import { afterEach, describe, expect, it, vi } from "vitest";
import { answer, type Answer, type Ask } from "./ask";
import type { View } from "./curves";
import { Engine } from "./engine";
import { emptyPlot, maths, type Plot, type Row } from "./state";
import { Work, type Wanted } from "./work";

/** The worker, in the same thread. */
function helper(asked: Ask[], over: (ask: Ask) => Answer | "silence" | undefined = () => undefined, ms: (ask: Ask) => number = () => 0) {
  const engine = new Engine();
  const self = {
    onmessage: null as ((e: { data: Answer }) => void) | null,
    onerror: null,
    gone: false,
    postMessage(ask: Ask) {
      asked.push(ask);
      const own = over(ask);
      if (own === "silence") return;
      setTimeout(() => !self.gone && self.onmessage?.({ data: own ?? answer(engine, ask) }), ms(ask));
    },
    terminate: () => void (self.gone = true),
  };
  return self;
}
const view = { x: [-10, 10] as [number, number], y: [-10, 10] as [number, number], px: 0.05, py: 0.05 };
const row = (id: string, latex: string, more = {}) => maths(latex, [], { id, ...more });
const wanted = (rows: Row[], more: Partial<Wanted> = {}): Wanted => ({ rows, space: false, settings: emptyPlot().settings, view, box: emptyPlot().box, ...more });
const dos = (asked: Ask[]) => asked.map((a) => a.do + ("id" in a ? " " + a.id : ""));

const open: Work[] = [];
function work(over?: Parameters<typeof helper>[1], once = false, ms?: Parameters<typeof helper>[2]) {
  const asked: Ask[] = [];
  const changed = vi.fn();
  const made = new Work(changed, once, () => helper(asked, over, ms));
  open.push(made);
  return { work: made, asked, changed, clear: () => void asked.splice(0) };
}
afterEach(() => {
  open.splice(0).forEach((w) => w.close());
  vi.restoreAllMocks();
});

describe("what the worker is asked", () => {
  it("reads the rows, draws them, and then finds what is worth knowing of the one that leads", async () => {
    const { work: w, asked } = work();
    w.want(wanted([row("a", "y=x^2-4"), row("b", "y=x"), row("c", "k=2"), row("d", "y=\\sin x", { hidden: true })], { lead: "a" }));
    await w.done();
    expect(dos(asked)).toEqual(["read", "flat a", "flat b", "spots a"]);
    expect(w.readings.c.slider).toBe(2);
    const spots = w.worthKnowing().map((s) => [s.x, s.y].map((v) => Math.round(v * 1e6) / 1e6));
    expect(spots).toContainEqual([-2, 0]);
    expect(spots).toContainEqual([0, -4]);
    expect(spots).toHaveLength(5);
  });
  it("finds what is worth knowing of another row at once, and in a view that moves once it rests", async () => {
    vi.useFakeTimers();
    const { work: w, asked, clear } = work();
    const rows = [row("a", "y=x^2-4"), row("b", "y=x")];
    /** The stage makes a new one each time. */
    const anew = (by = 0): View => ({ ...view, x: [-10 + by, 10 + by], y: [...view.y] });
    w.want(wanted(rows, { view: anew() }));
    await vi.advanceTimersByTimeAsync(1000);
    clear();
    w.want(wanted(rows, { view: anew(), lead: "b" }));
    await vi.advanceTimersByTimeAsync(1);
    expect(dos(asked)).toEqual(["spots b"]);
    clear();
    w.want(wanted(rows, { view: anew(9), lead: "b" }));
    await vi.advanceTimersByTimeAsync(200);
    expect(dos(asked)).toEqual(["flat a", "flat b"]);
    await vi.advanceTimersByTimeAsync(50);
    expect(dos(asked)).toEqual(["flat a", "flat b", "spots b"]);
    vi.useRealTimers();
  });
  it("draws only what has changed, also through a slider", async () => {
    const { work: w, asked, clear } = work();
    const rows = [row("a", "k=1"), row("b", "f(x)=kx"), row("c", "y=f(x)+1"), row("d", "y=x")];
    w.want(wanted(rows));
    await w.done();
    clear();
    w.want(wanted([row("a", "k=2"), ...rows.slice(1)]));
    await w.done();
    expect(dos(asked)).toEqual(["read", "flat b", "flat c"]);
    clear();
    // A colour is nothing to it.
    w.want(wanted([row("a", "k=2"), row("b", "f(x)=kx", { color: "$red" }), ...rows.slice(2)]));
    await w.done();
    expect(asked).toEqual([]);
  });
  it("keeps what is there while the view only moves a little, and draws the new part before its edge is seen", async () => {
    const { work: w, asked, clear } = work();
    const rows = [row("a", "y=x")];
    w.want(wanted(rows));
    await w.done();
    clear();
    const moved = (by: number) => ({ ...view, x: [-10 + by, 10 + by] as [number, number] });
    w.want(wanted(rows, { view: moved(2) }));
    await w.done();
    expect(asked).toEqual([]);
    w.want(wanted(rows, { view: moved(4.5) }));
    await w.done();
    expect(dos(asked)).toEqual(["flat a"]);
    expect(w.flat.get("a")!.view.x).toEqual([-10.5, 19.5]);
  });
  it("goes from the flat plot to the solid one and back", async () => {
    const { work: w, asked } = work();
    const rows = [row("a", "z=x^2+y^2"), row("b", "y=x")];
    w.want(wanted(rows));
    await w.done();
    expect(w.readings.a.space).toBe(true);
    w.want(wanted(rows, { space: true }));
    await w.done();
    expect(w.solid.get("a")!.built[0].as).toBe("mesh");
    // Quickly at first, and finely once it rests.
    expect(asked.flatMap((a) => (a.do === "solid" && a.id === "a" ? [a.detail] : []))).toEqual([0.35, 1]);
    w.want(wanted(rows));
    await w.done();
    expect(w.flat.has("b")).toBe(true);
    expect(w.flat.has("a")).toBe(false);
  });
  it("tells the height of a graph, and drops a question that is out of date", async () => {
    const { work: w } = work();
    w.want(wanted([row("a", "y=x^2")]));
    await w.done();
    const [old, now] = [w.value("a", 0, 5), w.value("a", 0, 1.5)];
    expect(await now).toBe(2.25);
    expect(await old).toBeUndefined();
    expect(await w.value("zz", 0, 1)).toBeUndefined();
  });
  it("shows a slider that plays: every reading is drawn before the next", async () => {
    const { work: w, asked } = work();
    const rows = (k: number): Plot["rows"] => [row("a", `k=${k}`), row("b", "y=kx")];
    w.want(wanted(rows(0)));
    for (let k = 1; k < 30; k++) {
      await new Promise((r) => setTimeout(r));
      w.want(wanted(rows(k)));
    }
    await w.done();
    const all = dos(asked).join().replaceAll("read,flat b", "").replace(/,/g, "");
    expect(all).toBe("");
  });
});

describe("a surface while the box is zoomed", () => {
  const cube = (a: number, b: number): Wanted["box"] => ({ x: [a, b], y: [a, b], z: [a, b] });
  const rows = [row("a", "z=\\sin x+\\cos y")];
  const size = (w: Work) => w.solid.get("a")!.built.reduce((n, b) => n + (b.as === "mesh" ? b.mesh.index.length : 0), 0);
  /** Out by a little every 16 ms, from a box that has nothing of it. */
  async function out(w: Work, frames: number) {
    for (let i = 1; i <= frames; i++) {
      w.want(wanted(rows, { space: true, box: cube(4 - i / 8, 16 + i / 8) }));
      await vi.advanceTimersByTimeAsync(16);
    }
  }
  for (const [name, quick, fine] of [["whose fine triangles take long", 30, 500], ["that always takes long", 500, 500]] as const)
    it(`${name} comes back as soon as it is in it, not only once all rests`, async () => {
      vi.useFakeTimers();
      const { work: w } = work(undefined, false, (ask) => (ask.do === "solid" ? (ask.detail < 1 ? quick : fine) : 0));
      w.want(wanted(rows, { space: true, box: cube(4, 16) }));
      await vi.advanceTimersByTimeAsync(3000);
      expect(size(w)).toBe(0);
      await out(w, 110);
      expect(size(w)).toBeGreaterThan(0);
      await vi.advanceTimersByTimeAsync(3000);
      expect(w.solid.get("a")).toMatchObject({ detail: 1, box: cube(4 - 110 / 8, 16 + 110 / 8) });
      vi.useRealTimers();
    });
});

describe("a worker in trouble", () => {
  it("is started again without the row it didn't come back from", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { work: w, asked } = work((ask) => (ask.do === "flat" && ask.id === "a" ? "silence" : undefined));
    const rows = [row("a", "y=x"), row("b", "y=2x")];
    w.want(wanted(rows));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(dos(asked)).toEqual(["read", "flat a", "read", "flat b"]);
    expect(w.wrong.get("a")).toBe("This takes too long to work out.");
    expect(w.stuck).toBe(false);
    // Another formula gets a new try.
    w.want(wanted([row("a", "y=3x"), rows[1]]));
    await vi.advanceTimersByTimeAsync(100);
    expect(w.wrong.has("a")).toBe(false);
    vi.useRealTimers();
  });
  it("gives up what can't be read until it changes", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let silent = true;
    const { work: w } = work((ask) => (ask.do === "read" && silent ? "silence" : undefined));
    w.want(wanted([row("a", "y=x")]));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(w.stuck).toBe(true);
    silent = false;
    w.want(wanted([row("a", "y=2x")]));
    await vi.advanceTimersByTimeAsync(100);
    expect(w.stuck).toBe(false);
    expect(w.flat.has("a")).toBe(true);
    vi.useRealTimers();
  });
  it("says what takes too much, and draws the rest", async () => {
    const { work: w } = work(undefined, true);
    w.want(wanted([row("a", "y=\\sum_{n=1}^{100000}\\sin(nx)"), row("b", "y=x")]));
    await w.done();
    expect(w.wrong.get("a")).toMatch(/too/);
    expect(w.flat.get("b")!.drawn).toHaveLength(1);
  });
});
