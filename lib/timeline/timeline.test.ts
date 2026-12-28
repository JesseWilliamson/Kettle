import { beforeEach, expect, test } from "vitest";
import { thingOf } from "@/lib/draw/board";
import { around, holds } from "@/lib/draw/place";
import { emptyPlot, maths, type Plot } from "@/lib/plot/state";
import type { Change } from "@/lib/schema/timeline";
import { handwritten } from "../../tests/support/handwriting";
import { watchBoard } from "./board";
import { forgetTimeline, giveTimelineBack, moveTimeline, note, takeTimeline } from "./log";
import { plotChanges, rowsGone } from "./plot";
import { partOf } from "./reader";

const key = "c_1/message";
const add = (at: number, ...ids: string[]): Change => ({ at, on: "board", do: "add", ids });
beforeEach(() => forgetTimeline("c_1"));

test("strokes that follow each other are one change, and what is typed or dragged is too", () => {
  note(key, { ...add(1000, "a"), to: 1200 });
  note(key, { ...add(1600, "b"), to: 1900 });
  note(key, add(4000, "c"));
  for (let at = 5000; at < 9000; at += 500) note(key, { at, on: "plot", do: "change", ids: ["r"], was: "$a=" + at + "$" });
  const { timeline } = takeTimeline(key);
  expect(timeline?.changes).toEqual([
    { ...add(1000, "a", "b"), to: 1900 },
    add(4000, "c"),
    { at: 5000, to: 8500, on: "plot", do: "change", ids: ["r"], was: "$a=5000$" },
  ]);
  expect(takeTimeline(key), "once").toEqual({});
});

test("undo pressed again and again is one deletion, whatever is said meanwhile", () => {
  const gone = (at: number, id: string, was = "handwriting"): Change => ({ at, on: "board", do: "remove", ids: [id], was, to: at + 20 });
  ["a", "b", "c"].forEach((id, i) => note(key, gone(1000 + i * 150, id)));
  note(key, gone(1500, "t", "“x = 3”"));
  note(key, gone(4000, "d"));
  expect(takeTimeline(key).timeline?.changes).toEqual([{ at: 1000, on: "board", do: "remove", ids: ["a", "b", "c", "t"], was: "handwriting, “x = 3”", to: 1520 }, gone(4000, "d")]);
});

test("it moves with a new chat, comes back from a message that failed, and leaves out what is left out", () => {
  note("new/message", add(1, "a"));
  moveTimeline("new/message", key);
  const said = [{ text: "this", at: 1 }];
  const { timeline } = takeTimeline(key, said);
  expect(timeline).toEqual({ changes: [add(1, "a")], said });
  note(key, add(9000, "b"));
  giveTimelineBack(key, timeline);
  expect(takeTimeline(key).timeline?.changes?.map((c) => c.ids)).toEqual([["a"], ["b"]]);
  note(key, add(1, "a"));
  expect(takeTimeline(key, said, { board: true })).toEqual({});
});

test("a long evening keeps its end", () => {
  for (let i = 0; i < 1000; i++) note(key, add(i * 5000, "s" + i));
  const { changes } = takeTimeline(key).timeline!;
  expect(changes).toHaveLength(400);
  expect(changes!.at(-1)!.ids).toEqual(["s999"]);
  const all = Array.from({ length: 400 }, (_, i) => "an-element-of-the-board-" + i);
  for (let i = 0; i < 300; i++) note(key, { at: i * 5000, on: "board", do: i % 2 ? "move" : "change", ids: all });
  const { timeline } = takeTimeline(key);
  expect(JSON.stringify(timeline).length, "it still fits in a message").toBeLessThan(110_000);
  expect(timeline!.changes!.at(-1)!.at).toBe(299 * 5000);
});

test("the board: what is new, moved, rewritten and gone, with what it was", () => {
  const ink = handwritten("3x", 0, 0).map((e) => ({ ...e, version: 1 }));
  const text = { id: "t", type: "text", x: 0, y: 200, width: 40, height: 20, text: "old", originalText: "old", version: 1 } as any;
  const watch = watchBoard();
  watch.know(ink);
  expect(watch.see([...ink, { ...text, text: "", originalText: "" }], 5), "an empty box is nothing yet").toEqual([]);
  expect(watch.see([...ink, text], 6)).toEqual([{ at: 6, on: "board", do: "add", ids: ["t"] }]);
  expect(watch.see([...ink, { ...text, x: 9, version: 2 }], 7)).toEqual([{ at: 7, on: "board", do: "move", ids: ["t"], place: [0, 200] }]);
  expect(watch.see([...ink, { ...text, x: 9, version: 3, text: "new", originalText: "new" }], 8)).toEqual([{ at: 8, on: "board", do: "change", ids: ["t"], was: "“old”" }]);
  expect(watch.see([{ ...ink[0], isDeleted: true, version: 2 }], 9)).toEqual([{ at: 9, on: "board", do: "remove", ids: [...ink.map((e) => e.id), "t"], was: "handwriting, “new”" }]);
});

test("somebody who looks around for a while leaves the last few places", () => {
  note(key, { at: 1000, on: "plot", do: "add", ids: ["r"] });
  for (let i = 1; i <= 50; i++) note(key, { at: i * 5000, on: "plot", do: "change", ids: ["view"], was: "x " + i, now: "x " + (i + 1) }, true);
  const { changes } = takeTimeline(key).timeline!;
  expect(changes!.map((c) => c.now)).toEqual([undefined, ...[44, 45, 46, 47, 48, 49, 50, 51].map((i) => "x " + i)]);
});

test("an action that runs changes two rows by turns, which is two changes", () => {
  for (let i = 0; i < 500; i++) note(key, { at: 1000 + i * 20, on: "plot", do: "change", ids: [i % 2 ? "b" : "a"], was: "$" + i + "$" });
  expect(takeTimeline(key).timeline?.changes?.map((c) => [c.ids[0], c.was, c.to])).toEqual([["a", "$0$", 10_960], ["b", "$1$", 10_980]]);
});

test("a picture on the calculator is told by its name, never by its data", () => {
  const plot = emptyPlot();
  const row = { id: "p", kind: "picture" as const, src: "data:image/png;base64,AAAA", name: "map", shape: 1, x: "0", y: "0", w: "6" };
  const one = { ...plot, rows: [row] };
  const told = [...plotChanges(plot, one, 1), ...plotChanges(one, { ...one, rows: [{ ...row, x: "2" }] }, 2), ...plotChanges(one, { ...one, rows: [{ ...row }] }, 3), ...plotChanges(one, plot, 4)];
  expect(told.map((c) => [c.do, c.was])).toEqual([["add", undefined], ["change", "the picture “map”"], ["remove", "the picture “map”"]]);
  expect(JSON.stringify(told)).not.toContain("base64");
});

test("the calculator: rows, and what it shows of them once there are some", () => {
  const plot = emptyPlot();
  const row = maths("y=x^2");
  const one = { ...plot, rows: [...plot.rows, row] };
  expect(plotChanges(plot, one, 1)).toEqual([{ at: 1, on: "plot", do: "add", ids: [row.id] }]);
  expect(plotChanges(plot, { ...plot, view: { ...one.view, x: [0, 1] } }, 2)).toEqual([]);
  expect(plotChanges(one, { ...one, view: { ...one.view, x: [0, 1] } }, 2)).toEqual([{ at: 2, on: "plot", do: "change", ids: ["view"], was: "x −10 to 10, y −10 to 10", now: "x 0 to 1, y −10 to 10" }]);
  const two = { ...one, rows: [...plot.rows, { ...row, latex: "y=x^3" }] };
  expect(plotChanges(one, two, 3)).toEqual([{ at: 3, on: "plot", do: "change", ids: [row.id], was: "$y=x^2$", now: "$y=x^3$" }]);
  expect(plotChanges(two, { ...two, rows: [{ ...row, latex: "" }] }, 4)).toEqual([{ at: 4, on: "plot", do: "remove", ids: [row.id], was: "$y=x^3$" }]);
  expect(plotChanges(two, plot, 5)).toEqual([{ at: 5, on: "plot", do: "remove", ids: [row.id], was: "$y=x^3$" }]);
  // What is gone with a change; typing the rest of a formula takes nothing away.
  const gone = (now: Plot) => rowsGone(two, now, plotChanges(two, now));
  expect(gone({ ...two, rows: [...plot.rows, { ...row, latex: "y=x^3+2" }] })).toEqual([]);
  expect(gone({ ...two, rows: [...two.rows, maths("y=5")] })).toEqual([]);
  expect(gone(one)).toEqual([row.id]);
  expect(gone(plot)).toEqual([row.id]);
});

test("what is read is the changed part, with all of the line it is or was in", () => {
  const [one, two] = [handwritten("3x+5=14", 0, 0), handwritten("3x=19", 0, 75)].map((line) => line.map(thingOf));
  const all = around(two)!;
  const part = partOf([...one, ...two], [...one, ...two.slice(0, -1)], new Set([two.at(-1)!.id]))!;
  expect(holds(part, all)).toBe(true);
  expect(one.filter((t) => holds(part, t))).toEqual([]);
  expect(partOf(one, one, new Set(["x"]))).toBeUndefined();
});
