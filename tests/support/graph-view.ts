// Opens the graph view on a graph and reads what its canvas draws, frame by
// frame. Time stands still between calls to `run`, so the same input always
// gives the same motion, however busy the machine is.
import { expect } from "@playwright/test";
import { account, seed } from "./account";
import { spy } from "./graph";
import type { Opened, OpenOptions } from "./app";

type Open = (o?: OpenOptions) => Promise<Opened>;
export type GraphOptions = OpenOptions & {
  /** Saved graph settings, over the defaults. */
  settings?: Record<string, unknown>;
  /** No clock: for `steady` (graph.ts), which brings its own. */
  realTime?: boolean;
};

export async function openGraph(open: Open, graph: any, { settings, realTime, init, ...options }: GraphOptions = {}) {
  // The arrays are shared, so a test can add to them while the page is open.
  const db = Object.assign(seed({ empty: true }), graph, { still: true });
  const saved = JSON.stringify({ notes: false, ...settings });
  const key = "slate-user-" + account + ":learnbetter:graph";
  const opened = await open({
    width: 1440,
    height: 900,
    ...(options.phone ? { width: 390, height: 844 } : {}),
    at: "/graph",
    clock: realTime ? undefined : "paused",
    ...options,
    db,
    init: `(${spy})();
      if (!localStorage.getItem(${JSON.stringify(key)})) localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(saved)});
      ${init ? (typeof init === "string" ? init : `(${init})()`) : ""}`,
  });
  const { page, ui } = opened;
  // By its hook: behind a sheet it has no role.
  const canvas = page.locator("canvas[data-nodes]");
  await canvas.waitFor();
  const box = (await canvas.boundingBox())!;
  // After a reload its frame comes first, and that goes only when time passes.
  const trace = async () => {
    for (let i = 0; !realTime && i < 40 && !(await canvas.count()); i++) await page.clock.runFor(50);
    return canvas.evaluate((el: any) => el.trace);
  };
  const run = (ms: number) => (realTime ? page.waitForTimeout(ms) : page.clock.runFor(ms));
  return {
    ...opened,
    /** The account as it is served: a copy of what was given. */
    db,
    canvas,
    box,
    trace,
    /** Lets `ms` pass. */
    run,
    button: ui.button,
    /** Waits until the graph shows this many propositions and chains. */
    async count(nodes: number, chains?: number) {
      const shown = page.locator(`canvas[data-nodes="${nodes}"]` + (chains === undefined ? "" : `[data-chains="${chains}"]`));
      for (let i = 0; i < 40 && !(await shown.count()); i++) await run(250);
      await shown.waitFor();
    },
    /** Lets time pass until the last frame is as it should be. */
    async soon(check: (frame: any) => boolean, message: string) {
      await expect(async () => {
        await run(200);
        expect(check(await trace()), message).toBe(true);
      }).toPass({ timeout: 6000, intervals: [0, 20, 50] });
    },
    /** Runs until the graph stops moving, and returns the last frame. */
    async rest() {
      let last;
      for (let i = 0; i < 160; i++) {
        const next = (await trace())?.time;
        if (next && next === last) return trace();
        last = next;
        await run(250);
      }
      throw Error("The graph never came to rest");
    },
    moveTo: (d: { x: number; y: number }) => page.mouse.move(box.x + d.x, box.y + d.y),
  };
}
