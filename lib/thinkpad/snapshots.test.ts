// Which states of a drawing are worth sending, without a browser.
import assert from "node:assert/strict";
import { test } from "vitest";
import { MAX_EARLIER, Moments, typedText, type Mark } from "./snapshots";

const line = (id: string, length: number, x = 0, y = 0): Mark => ({ id, type: "freedraw", x, y, width: length, height: 0, points: [[0, 0], [length, 0]] });
const text = (id: string, words: string, x = 0, y = 0): Mark => ({ id, type: "text", x, y, width: words.length * 12, height: 25, originalText: words, text: words });
// Plays [seconds, scene] changes; a gap of over 2.5 s is a pause.
function play(...changes: [number, Mark[]][]) {
  const m = new Moments();
  changes.forEach(([at, scene], i) => {
    m.settle(scene, at * 1000 + 1e6);
    if ((changes[i + 1]?.[0] ?? Infinity) - at > 2.5) m.pause();
  });
  return m;
}
const ids = (states: { scene: readonly Mark[] }[]) => states.map((s) => s.scene.map((e) => e.id).join(""));

test("One go gives one picture, however long it takes", () => {
  const [a, b, c] = [line("a", 300), line("b", 300), line("c", 300)];
  assert.deepEqual(ids(play([0, [a]], [1, [a, b]], [2, [a, b, c]]).choose()), ["abc"]);
  assert.deepEqual(new Moments().choose(), []);
  // Waiting adds nothing.
  const m = play([0, [a]], [60, [a]], [120, [a]]);
  assert.deepEqual(ids(m.choose()), ["a"]);
});

test("Work that was rubbed out is kept from just before, once", () => {
  const [a, wrong, more, right] = [line("a", 600), line("w", 90), line("m", 90), line("r", 90)];
  const m = play([0, [a]], [5, [a, wrong, more]], [12, [a, wrong]], [13, [a]], [15, [a, right]]);
  const states = m.choose();
  assert.deepEqual(ids(states), ["awm", "ar"]);
  assert.equal(states[0].change, "erased");
  assert.equal(states[1].change, undefined);
  assert(states[0].at < states[1].at);
});

test("A slip undone at once isn't a changed mind, and neither is brought-back work", () => {
  const [a, slip, b] = [line("a", 600), line("s", 90), line("b", 90)];
  assert.deepEqual(ids(play([0, [a]], [5, [a, slip]], [6, [a]], [7, [a, b]]).choose()), ["ab"]);
  assert.deepEqual(ids(play([0, [a, b]], [9, [a]], [14, [a, b]]).choose()), ["ab"]);
});

test("Rewritten text counts as a changed mind; text that only grew does not", () => {
  const a = line("a", 200);
  const changed = play([0, [a, text("t", "F = ma²")]], [8, [a, text("t", "F = ma")]]).choose();
  assert.deepEqual(changed.map((s) => s.scene[1].text), ["F = ma²", "F = ma"]);
  assert.equal(changed[0].change, "erased");
  assert.equal(play([0, [line("a", 2000), text("t", "F =")]], [8, [line("a", 2000), text("t", "F = ma")]]).choose().length, 1);
});

test("Pictures are few, in order, and never near-duplicates", () => {
  const marks = Array.from({ length: 30 }, (_, i) => line("x" + i + "-", 200));
  const states = play(...marks.map((_, i): [number, Mark[]] => [i * 5, marks.slice(0, i + 1)])).choose();
  assert(states.length >= 3 && states.length <= MAX_EARLIER + 1, String(states.length));
  assert.deepEqual(states.map((s) => s.at), states.map((s) => s.at).toSorted((a, b) => a - b));
  const sizes = states.map((s) => s.scene.length);
  sizes.forEach((n, i) => assert(i === 0 || n - sizes[i - 1] >= 6, sizes.join()));
  assert.equal(sizes.at(-1), 30);
  // Many changed minds still leave the cap.
  const back = marks.slice(0, 12).flatMap((m, i): [number, Mark[]][] => [[i * 20, [marks[20], m]], [i * 20 + 10, [marks[20]]]]);
  assert.equal(play(...back).choose().length, MAX_EARLIER + 1);
});

test("A saved draft carries on where it stopped, without the time away", () => {
  const [a, b] = [line("a", 600), line("b", 300)];
  const saved = structuredClone(play([0, [a]], [10, [a, b]]).save());
  const later = new Moments(saved);
  later.settle([saved.scene[0]], 9e9);
  const states = later.choose();
  assert.deepEqual(ids(states), ["ab", "a"]);
  assert.equal(states[0].change, "erased");
  assert(states.at(-1)!.at <= 70_000);
});

test("Typed text reads from the top, left to right", () => {
  assert.equal(typedText([text("c", "third", 0, 90), text("b", "second", 200, 4), text("a", "first", 0, 0), line("l", 50)]), "first\nsecond\nthird");
});
