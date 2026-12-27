// The pads of drawings and plots: what goes along, what is left when it was
// sent, and what a page that opens later finds in the browser's storage.
import { beforeEach, expect, test, vi } from "vitest";
import { pack, unpack } from "./pack";
import type { PadDraft } from "./pads";
import type { PlotDraft } from "@/lib/plot/drafts";
import { emptyPlot, maths } from "@/lib/plot/state";

/** The browser's storage, by database, as far as the pads use it. */
let stored: Record<string, Map<string, unknown>>;
function fakeStorage() {
  stored = {};
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  const later = (make: () => unknown, more: object = {}) => {
    const request: any = { ...more };
    setTimeout(() => {
      request.result = make();
      request.onsuccess?.();
    });
    return request;
  };
  type Bounds = { from: string; to: string };
  const within = (keys: Iterable<string>, { from, to }: Bounds) => [...keys].filter((k) => k >= from && k <= to).sort();
  vi.stubGlobal("IDBKeyRange", { bound: (from: string, to: string): Bounds => ({ from, to }) });
  vi.stubGlobal("indexedDB", {
    open(name: string) {
      const fresh = !stored[name];
      const drafts = (stored[name] ??= new Map());
      const objectStore = () => ({
        get: (key: string) => later(() => structuredClone(drafts.get(key))),
        put: (value: unknown, key: string) => (value = structuredClone(value), later(() => void drafts.set(key, value))),
        delete: (key: string | Bounds) => later(() => (typeof key === "string" ? [key] : within(drafts.keys(), key)).forEach((k) => drafts.delete(k))),
        getAllKeys: (range: Bounds) => later(() => within(drafts.keys(), range)),
      });
      const db = { createObjectStore: () => {}, transaction: () => ({ objectStore }) };
      const request: any = {};
      setTimeout(() => {
        request.result = db;
        if (fresh) request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  });
}
/** A page that has just been opened: the pads know only what is in storage. */
async function page() {
  vi.resetModules();
  const [draw, plot] = [await import("./pads"), await import("@/lib/plot/drafts")];
  return { ...draw, ...plot };
}
const settled = () => new Promise((r) => setTimeout(r, 30));
beforeEach(fakeStorage);

const picture = { src: "data:image/png;base64,AAAA", w: 4, h: 3 };
const drawn = (id: string): PadDraft => ({ scene: [{ id, type: "freedraw", x: 0, y: 0, height: 1 }], picture, text: "", accent: "#339cff" });
const plotted = (latex: string): PlotDraft => ({ plot: { ...emptyPlot(), rows: [{ ...maths(latex), id: "a" }] }, picture, text: latex });
const key = "c_1/message";

/** The open canvas, as far as the pads talk to it. */
const canvas = (told: (what: string) => void, flush = async () => {}) => ({ key, flush, show: (d?: PadDraft) => told("show " + d?.scene[0].id), clear: () => told("clear") }) as Parameters<typeof import("./pads").setLive>[0];

test("a drawing goes along unless it is left out, and can be cleared", async () => {
  const pads = await page();
  expect(pads.chatPad()).toBe("new/message");
  expect(await pads.takeDrawing(key)).toBeUndefined();
  pads.setDraft(key, drawn("a"));
  expect((await pads.takeDrawing(key))!.scene[0].id).toBe("a");
  pads.leaveOut(key, true);
  expect(await pads.takeDrawing(key)).toBeUndefined();
  expect((await pads.latestDraft(key))!.scene[0].id, "it stays on the pad").toBe("a");
  await settled();
  expect(stored["slate-user-:thinkpad"].get(key)).toMatchObject({ out: true });
  pads.leaveOut(key, false);
  pads.clearDraft(key);
  expect(await pads.latestDraft(key)).toBeUndefined();
  await settled();
  expect(stored["slate-user-:thinkpad"].size).toBe(0);
});

test("the open canvas is asked for its last marks, emptied and shown what is put on it", async () => {
  const pads = await page();
  const told: string[] = [];
  pads.setDraft(key, drawn("a"));
  pads.setLive(canvas((what) => told.push(what), async () => pads.setDraft(key, drawn("b"))));
  pads.setMarked(key, true);
  expect((await pads.takeDrawing(key))!.scene[0].id).toBe("b");
  pads.replaceDraft(key, drawn("c"));
  pads.clearDraft(key);
  expect(told).toEqual(["show c", "clear"]);
  pads.setLive(canvas((what) => told.push(what)));
  pads.giveBack(key, drawn("d"));
  expect(told.at(-1), "a message that wasn't taken").toBe("show d");
});

test("a drawing stays when it was sent, and the teacher's marks alone don't send it again", async () => {
  const { drawings, takeDrawing } = await page();
  const goes = () => drawings.goesAlong(drawings.state(key));
  const first: PadDraft = { ...drawn("a"), frame: [0, 0, 1] };
  drawings.set(key, first);
  drawings.markSent(key, first);
  expect([goes(), await takeDrawing(key)]).toEqual([false, undefined]);
  drawings.drawn(key, { ...drawn("a and a ring"), frame: [-9, -9, 2] }, false);
  expect(goes()).toBe(false);
  expect(drawings.state(key).draft!.frame, "of the picture that was sent").toEqual([0, 0, 1]);
  // The person goes on: all of it goes, in the new picture.
  drawings.setMarked(key, true);
  drawings.drawn(key, { ...drawn("b"), frame: [-9, -9, 2] }, true);
  expect((await takeDrawing(key))!.frame).toEqual([-9, -9, 2]);
  // The teacher's marks on what hasn't been sent go along with it.
  drawings.drawn(key, drawn("c"), false);
  expect(goes()).toBe(true);
  // Closed within a moment of the last stroke: it is rendered afterwards.
  drawings.set(key);
  drawings.drawn(key, drawn("d"), true);
  expect(goes()).toBe(true);
});

test("drawings from before are found: under the first name, on a question's own pad, and with earlier versions", async () => {
  const older = { saved: { scene: drawn("old").scene }, work: { shots: [{ src: "early", w: 1, h: 1 }, { src: "done", w: 2, h: 1 }], text: "F", scene: "zip" } };
  stored["slate-user-:thinkpad"] = new Map<string, unknown>([[key, { ...drawn("a"), out: true }], ["c_2/q_Older0001", older], ["c_22/message", drawn("other")]]);
  const { drawings } = await page();
  for (const k of [key, "c_2/message", "c_3/message"]) await drawings.read(k);
  expect(drawings.state(key)).toEqual({ ready: true, draft: drawn("a"), out: true });
  expect(drawings.state("c_2/message")).toEqual({ ready: true, draft: { scene: older.saved.scene, picture: { src: "done", w: 2, h: 1 }, text: "F", packed: "zip" } });
  expect(drawings.state("c_3/message")).toEqual({ ready: true });
  // The question's pad has become the chat's.
  await settled();
  expect([...stored["slate-user-:thinkpad"].keys()].sort()).toEqual([key, "c_2/message", "c_22/message"].sort());
});

test("a plot stays when it was sent, and goes again once it has changed", async () => {
  const { plots } = await page();
  const goes = () => plots.goesAlong(plots.state(key));
  expect(goes()).toBe(false);
  plots.setMarked(key, true);
  expect(goes(), "a change that isn't in the draft yet").toBe(true);
  const first = plotted("y=x");
  plots.set(key, first);
  expect(await plots.take(key)).toBe(first);
  plots.markSent(key, first);
  expect([goes(), await plots.take(key), await plots.latest(key)]).toEqual([false, undefined, first]);
  // Any change: at once, and when it is drawn.
  plots.setMarked(key, true);
  expect(goes()).toBe(true);
  plots.set(key, plotted("y=2x"));
  expect([goes(), (await plots.take(key))!.text]).toEqual([true, "y=2x"]);
  // An empty one never goes.
  plots.setMarked(key, true);
  plots.set(key);
  expect([goes(), await plots.take(key)]).toEqual([false, undefined]);
});

test("what was changed while a plot was being sent still has to go", async () => {
  const { plots } = await page();
  const first = plotted("y=x");
  plots.set(key, first);
  plots.setMarked(key, true);
  plots.markSent(key, first);
  expect(plots.goesAlong(plots.state(key))).toBe(true);
  plots.set(key, plotted("y=2x"));
  plots.markSent(key, first);
  expect(plots.goesAlong(plots.state(key))).toBe(true);
});

test("a plot whose message wasn't taken goes with the next one, and never over something newer", async () => {
  const { plots } = await page();
  const shown: (string | undefined)[] = [];
  plots.setLive({ key, flush: async () => {}, show: (d) => void shown.push(d?.text) });
  const [first, next] = [plotted("y=x"), plotted("y=2x")];
  plots.set(key, first);
  plots.markSent(key);
  plots.giveBack(key, first);
  expect(await plots.take(key)).toBe(first);
  expect(shown, "the calculator has it already").toEqual([]);
  plots.set(key, next);
  plots.giveBack(key, first);
  expect(await plots.take(key)).toBe(next);
  plots.set(key);
  plots.giveBack(key, first);
  expect([await plots.take(key), shown]).toEqual([first, ["y=x"]]);
});

test("another page finds the plot, whether it was sent, and only what can be used of it", async () => {
  let { plots } = await page();
  const draft = plotted("y=x");
  plots.set("new/message", draft);
  plots.leaveOut("new/message", true);
  plots.move("new/message", key);
  plots.set("c_2/message", draft);
  plots.markSent("c_2/message");
  await settled();
  expect([...stored["slate-user-:plots"].keys()].sort()).toEqual([key, "c_2/message"].sort());
  stored["slate-user-:plots"].set("c_3/message", { ...draft, plot: { rows: "?", space: 1 } });
  ({ plots } = await page());
  for (const k of [key, "c_2/message", "c_3/message"]) await plots.read(k);
  expect(plots.state(key)).toEqual({ ready: true, draft, out: true });
  expect(plots.state("c_2/message")).toEqual({ ready: true, draft, sent: true });
  expect(plots.state("c_3/message").draft!.plot).toEqual(emptyPlot());
  // A deleted chat takes its plot along, and nobody else's.
  plots.forget("c_2");
  await settled();
  expect([...stored["slate-user-:plots"].keys()].sort()).toEqual([key, "c_3/message"].sort());
});

test("without storage a pad lasts as long as the page", async () => {
  vi.stubGlobal("indexedDB", { open: () => { throw Error("private"); } });
  const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
  const { plots } = await page();
  await plots.read(key);
  expect(plots.state(key)).toEqual({ ready: true });
  plots.set(key, plotted("y=x"));
  expect((await plots.take(key))!.text).toBe("y=x");
  expect(warned).toHaveBeenCalled();
});

test("what is packed comes back the same", async () => {
  const { plot } = plotted("y=\\frac{x}{2}");
  const packed = (await pack([plot]))!;
  expect(await unpack(new Blob([Buffer.from(packed, "base64")]))).toEqual([plot]);
  // Noise can't be made small, and is left out.
  const noise = Array.from({ length: 80_000 }, () => Math.random());
  expect(await pack(noise)).toBeUndefined();
});
