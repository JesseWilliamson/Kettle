import { expect, test } from "vitest";
import type { Mark } from "@/lib/draw/pads";
import { holds } from "@/lib/draw/place";
import { thingOf } from "@/lib/draw/board";
import { emptyPlot, maths, type Plot } from "@/lib/plot/state";
import { FIDELITIES, LEVELS, MOST_SIDE } from "@/lib/schema/moments";
import { handwritten, shape } from "../../tests/support/handwriting";
import { between, choose, inPart, sentences, shots } from "./moments";
import { plotChanges, rowsGone } from "./plot";
import { createStates, forgetStates, giveStatesBack, keepStates, looksLike, moveStates, statesOf, statesSent, stepped, type State } from "./states";

const levels = FIDELITIES.filter((f) => f !== "off");
const tokens = (w: number, h: number) => Math.ceil(w / 28) * Math.ceil(h / 28);
const cost = (list: ReturnType<typeof shots>) => list.map(({ part, scale }) => tokens(part!.w * scale, part!.h * scale));
const has = (state: State, marks: readonly Mark[]) => marks.every((m) => state.scene?.some((e) => e.id === m.id));

/** Somebody at the whiteboard, with the time running as they write and wait. */
function atWork(there: readonly Mark[] = []) {
  const states = createStates("board");
  let [scene, now] = [[...there], 0];
  states.begin({ scene }, false, 0);
  const change = (next: Mark[], long: number, gone: readonly Mark[] = []) => {
    const at = now;
    now += long;
    scene = next;
    states.step({ scene }, { at, to: now, gone: gone.map((e) => e.id) });
  };
  return {
    states,
    now: () => now,
    wait: (ms: number) => void (now += ms),
    write(marks: Mark[]) {
      for (const mark of marks) {
        change([...scene, mark], 180);
        now += 80;
      }
      return marks;
    },
    erase: (gone: readonly Mark[]) => change(scene.filter((e) => !gone.includes(e)), 200, gone),
    say: (text: string) => text.split(" ").map((word, i) => ({ text: word, at: now + i * 280 })),
  };
}
/** They write a line, get the next one wrong, notice it and put it right. */
function correction(there: readonly Mark[] = []) {
  const work = atWork(there);
  const said = work.say("So f of x is x squared plus three x.");
  work.write(handwritten("x + 3x", 60, 110));
  work.wait(1700);
  said.push(...work.say("And the derivative is two x plus two."));
  work.write(handwritten("2x", 60, 205));
  const wrong = work.write(handwritten("+ 2", 200, 205));
  work.wait(2300);
  const noticed = work.now();
  said.push(...work.say("No wait, that has to be three."));
  work.erase(wrong);
  work.wait(600);
  work.write(handwritten("+ 3", 200, 205));
  work.wait(1500);
  said.push(...work.say("So at one it is five."));
  work.write(handwritten("2 + 3 = 5", 60, 300));
  return { work, said, wrong, noticed };
}

test("what was erased is shown as it stood just before, whatever else is on the board", () => {
  const full = Array.from({ length: 40 }, (_, i) => handwritten("3x + 5 = 14", 900 + (i % 4) * 500, 40 + Math.floor(i / 4) * 90)).flat();
  const sums: number[] = [];
  for (const there of [[], full])
    for (const level of levels) {
      const { work, said, wrong, noticed } = correction(there);
      const all = work.states.all();
      const list = shots(choose(all, said, LEVELS[level]), all, LEVELS[level]);
      const lost = list.filter((s) => s.state.lost);
      expect(lost.map((s) => s.state.till), level).toEqual([noticed]);
      expect(has(lost[0].state, wrong)).toBe(true);
      expect(list.length).toBeLessThanOrEqual(LEVELS[level].most);
      for (const s of list) expect(inPart(s.state.scene!, s.part!).length, "only what is near").toBeLessThan(40);
      expect(new Set(list.map((s) => JSON.stringify([s.part, s.scale]))).size, "they can be compared").toBe(1);
      sums.push(cost(list).reduce((a, b) => a + b));
    }
  expect(sums.slice(3), "a full board costs no more").toEqual(sums.slice(0, 3));
  expect(Math.max(...sums)).toBeLessThan(500);
});

test("a long time at work stays within the limits, and what was taken back wins", () => {
  const work = atWork();
  for (let i = 0; i < 40; i++) {
    const line = work.write(handwritten("3x + 5", 60 + (i % 4) * 260, 60 + (i % 9) * 80));
    work.wait(1200);
    if (i % 2) work.erase(line);
    work.wait(900);
  }
  const all = work.states.all();
  for (const level of levels) {
    const { most, tokens } = LEVELS[level];
    const list = shots(choose(all, [], LEVELS[level]), all, LEVELS[level]);
    expect(list).toHaveLength(most);
    expect(list.every((s) => s.state.lost)).toBe(true);
    expect(Math.max(...cost(list))).toBeLessThanOrEqual(tokens);
    for (const { part, scale } of list) {
      expect(Math.max(part!.w, part!.h) * scale).toBeLessThanOrEqual(MOST_SIDE);
      expect(40 * scale, "letters of 40 units can be read").toBeGreaterThanOrEqual(16 * 0.95);
    }
  }
});

test("what Settings says that a minute of work and a full board cost is what they cost", () => {
  for (const [lines, wrong, most] of [[8, 4, { few: 500, usual: 1100, detailed: 1900 }], [25, 3, { few: 1200, usual: 3100, detailed: 11_000 }]] as const) {
    const work = atWork();
    const said: ReturnType<typeof work.say> = [];
    for (let i = 0; i < lines; i++) {
      said.push(...work.say("So this one has to be equal to that."));
      const [x, y] = [60 + Math.floor(i / 8) * 420, 100 + (i % 8) * 85];
      for (const stroke of handwritten("3x + 5 = ", x, y)) work.write([stroke]), work.wait(150);
      const last = work.write(handwritten("14", x + 210, y));
      work.wait(2200);
      if (i % wrong !== 1) continue;
      said.push(...work.say("No, wait."));
      work.erase(last);
      work.wait(500);
      work.write(handwritten("19", x + 210, y));
      work.wait(2000);
    }
    for (const level of levels) {
      const list = shots(choose(work.states.all(), said, LEVELS[level]), work.states.all(), LEVELS[level]);
      const tokens = cost(list).reduce((a, b) => a + b);
      // The words between the pictures are the rest: 200 to 600.
      expect(tokens, level).toBeLessThan(most[level]);
      expect(tokens, level).toBeGreaterThan(most[level] / 2 - 50);
    }
  }
});

test("undo pressed again and again is one act, and shows how it was before", () => {
  const work = atWork(handwritten("3x + 5 = 14", 0, 0));
  const strokes = work.write(handwritten("3x = 9", 0, 90));
  work.wait(2500);
  const begun = work.now();
  for (const stroke of [...strokes].reverse()) {
    work.erase([stroke]);
    work.wait(150);
  }
  work.wait(2000);
  const again = work.now();
  work.erase(work.states.all().at(-1)!.scene!.slice(0, 1));
  work.wait(2000);
  expect(work.states.all().filter((s) => s.lost).map((s) => s.till), "and later on another one").toEqual([begun, again]);
  for (const level of levels) {
    const list = choose(work.states.all(), [], LEVELS[level]);
    expect(list.map((s) => s.till), level).toEqual([begun, again]);
    expect(has(list[0], strokes)).toBe(true);
  }
});

test("what was dragged or nudged is shown where it was, once, and gives way to what was erased", () => {
  const box = (x: number, version: number) => ({ ...shape("rectangle", x, 150, 80, 60), id: "box", version });
  const states = createStates("board");
  states.begin({ scene: [box(60, 1)] }, false, 0);
  // One drag is one step, and arrow keys are many.
  for (let i = 1; i <= 8; i++) states.step({ scene: [box(60 + i * 40, 1 + i)] }, { at: 5000 + i * 200, to: 5100 + i * 200, gone: [], moved: ["box"] });
  states.step({ scene: [box(700, 20)] }, { at: 12_000, to: 13_000, gone: [], moved: ["box"] });
  for (const level of levels) {
    const list = choose(states.all(), [], LEVELS[level]);
    expect(list.map((s) => [s.scene![0].x, s.moved]), level).toEqual([[60, true], [380, true]]);
    const [first] = shots(list, states.all(), LEVELS[level]);
    expect(holds(first.part!, { x: 60, y: 150, w: 720, h: 60 } as never), "with where it went").toBe(true);
  }
  states.step({ scene: [] }, { at: 20_000, to: 20_000, gone: ["box"] });
  expect(choose(states.all(), [], { ...LEVELS.few, most: 1 }).map((s) => s.scene![0].x)).toEqual([700]);
});

test("far apart on a large board, each place has its own part", () => {
  const work = atWork();
  for (const [x, y] of [[0, 0], [0, 90], [6000, 4000], [6000, 4090]]) {
    work.write(handwritten("3x + 5", x, y));
    work.wait(2000);
  }
  const all = work.states.all();
  const parts = shots(choose(all, [], LEVELS.usual), all, LEVELS.usual).map((s) => s.part!);
  expect(new Set(parts.map((p) => JSON.stringify(p))).size).toBe(2);
  expect(holds(parts[0], thingOf(handwritten("3", 0, 0)[0])) && !holds(parts[0], thingOf(handwritten("3", 6000, 4000)[0]))).toBe(true);
});

test("small print is enlarged until it can be read, and typed text counts as well", () => {
  const scale = (marks: Mark[]) => {
    const work = atWork();
    work.write(marks);
    work.wait(3000);
    work.erase(marks);
    const all = work.states.all();
    return shots(choose(all, [], LEVELS.usual), all, LEVELS.usual)[0].scale;
  };
  expect(20 * scale(handwritten("3x + 5 = 14", 0, 0, 20))).toBeGreaterThanOrEqual(19);
  const typed = shape("text", 0, 0, 900, 24, { text: "A long line", originalText: "A long line", fontSize: 20 });
  expect(14 * scale([typed])).toBeGreaterThanOrEqual(16);
});

test("nothing is shown twice: not the newest, not what went before, not two that are alike", () => {
  const work = atWork(handwritten("3x", 0, 0));
  const one = work.write(handwritten("+ 5", 100, 0));
  work.wait(3000);
  expect(choose(work.states.all(), [], LEVELS.detailed)).toEqual([]);
  const before = work.states.sent();
  expect(before.at(-1)!.scene).toHaveLength(7);
  work.wait(3000);
  work.erase(one.slice(0, 1));
  expect(choose(work.states.all(), [], LEVELS.detailed), "the teacher has seen that").toEqual([]);
  work.wait(3000);
  work.write(handwritten("1", 300, 0));
  expect(choose(work.states.all(), [], LEVELS.detailed), "all of it is in the next one").toEqual([]);
});

test("a message that wasn't taken gives back what it had", () => {
  const { work, said } = correction();
  const before = choose(work.states.all(), said, LEVELS.usual);
  const kept = work.states.sent();
  work.wait(2000);
  work.write(handwritten("7", 500, 0));
  work.states.back(kept);
  const after = choose(work.states.all(), said, LEVELS.usual);
  expect(after.slice(0, before.length).map((s) => s.till)).toEqual(before.map((s) => s.till));
  expect(work.states.all().some((s) => s.seen)).toBe(false);
  const tills = work.states.all().map((s) => s.till);
  expect(tills).toEqual([...tills].sort((a, b) => a - b));
});

test("a state costs nothing: what didn't change is the same in each, and the engine's own changes don't reach it", () => {
  const work = atWork(handwritten("3x + 5 = 14", 0, 0));
  const [stroke] = handwritten("7", 500, 0) as (Mark & { version: number })[];
  work.write([stroke]);
  work.wait(2000);
  work.write(handwritten("1", 600, 0));
  const [, before, after] = work.states.all();
  expect(after.scene!.slice(0, before.scene!.length).every((e, i) => e === before.scene![i])).toBe(true);
  Object.assign(stroke, { x: 9999, version: 2 });
  expect(before.scene!.at(-1)!.x).toBeLessThan(600);
  work.write(handwritten("2", 700, 0));
  expect(between(after, work.states.all().at(-1)!)).toHaveLength(2);
});

test("the teacher's marks are there from then on, and are no step of theirs", () => {
  const work = atWork(handwritten("3x", 0, 0));
  const mark = shape("ellipse", 0, 0, 40, 40);
  work.states.is({ scene: [...work.states.all().at(-1)!.scene!, mark] });
  expect(work.states.all()).toHaveLength(1);
  work.wait(2000);
  work.erase([mark]);
  expect(work.states.all()[0].lost && has(work.states.all()[0], [mark])).toBe(true);
});

test("an evening at the board keeps what counts", () => {
  const work = atWork();
  const first = work.write(handwritten("3x", 0, 0));
  work.wait(1500);
  work.erase(first);
  for (let i = 0; i < 700; i++) {
    work.write(handwritten("1", (i % 30) * 40, 100 + Math.floor(i / 30) * 60));
    work.wait(400);
  }
  expect(work.states.all().length).toBeLessThanOrEqual(300);
  expect(work.states.all().some((s) => s.lost && has(s, first))).toBe(true);
});

test("by chat: from when its board is open, through a new chat's id and a message that failed", () => {
  const [one, two] = [handwritten("3x", 0, 0), handwritten("1", 200, 0)];
  const step = { at: 5000, to: 5200, gone: [] };
  looksLike("new/message", "board", { scene: one }, true);
  stepped("new/message", "board", { scene: [...one, ...two] }, step);
  moveStates("new/message", "c_1/message");
  expect(statesOf("new/message", "board")).toEqual([]);
  expect(statesOf("c_1/message", "board").map((s) => !!s.seen)).toEqual([true, false]);
  statesSent("c_1/message");
  looksLike("c_1/message", "board", { scene: one });
  expect(statesOf("c_1/message", "board").map((s) => [!!s.seen, s.scene!.length])).toEqual([[true, one.length]]);
  giveStatesBack("c_1/message");
  giveStatesBack("c_1/message");
  expect(statesOf("c_1/message", "board").map((s) => !!s.seen), "once").toEqual([true, false]);
  forgetStates("c_1");
  expect(statesOf("c_1/message", "board")).toEqual([]);
});

test("nothing is kept of notes and of older chats, or once it is turned off", () => {
  const keys = ["note/n_1", "home", "new/message", "c_1/message", "c_2/message", "c_3/message", "c_4/message"];
  const open = (...keys: string[]) => keys.forEach((key) => looksLike(key, "board", { scene: handwritten("3x", 0, 0) }));
  const kept = () => keys.filter((key) => statesOf(key, "board").length);
  open(...keys.slice(0, 6));
  expect(kept()).toEqual(["c_1/message", "c_2/message", "c_3/message"]);
  open("c_1/message", "c_4/message");
  expect(kept(), "the ones worked in last").toEqual(["c_1/message", "c_3/message", "c_4/message"]);
  keepStates(false);
  open("c_1/message");
  expect(kept()).toEqual([]);
  keepStates(true);
  open("c_1/message");
  expect(kept()).toEqual(["c_1/message"]);
});

const row = (latex: string, id = "r_" + latex) => ({ ...maths(latex), id });
const plotOf = (rows: Plot["rows"], more: Partial<Plot> = {}): Plot => ({ ...emptyPlot(), rows, ...more });
test("the calculator: a slider is one step, and shows how it was before", () => {
  const states = createStates("plot");
  const curve = row("y=ax^2");
  const first = plotOf([curve, row("a=1", "a")]);
  states.begin({ plot: first }, false, 0);
  let was = first;
  for (let i = 1; i <= 180; i++) {
    const [now, at] = [plotOf([curve, row("a=" + (1 + i / 60), "a")]), 5000 + i * 16];
    const changes = plotChanges(was, now, at);
    states.step({ plot: now }, { at, to: at, gone: rowsGone(was, now, changes), altered: ["a"] });
    was = now;
  }
  expect(choose(states.all(), [], LEVELS.usual).map((s) => s.plot)).toEqual([first]);
});

test("the calculator: a formula isn't lost while it is typed, and is once it stood", () => {
  const states = createStates("plot");
  let [was, at] = [plotOf([row("", "r")]), 60_000];
  states.begin({ plot: was }, false, 0);
  const type = (...steps: string[]) => {
    for (const latex of steps) {
      const now = plotOf([row(latex, "r")]);
      const changes = plotChanges(was, now, at);
      states.step({ plot: now }, { at, to: at, gone: rowsGone(was, now, changes), altered: changes.flatMap((c) => c.ids) });
      [was, at] = [now, at + 300];
    }
  };
  const lost = () => states.all().filter((s) => s.lost).map((s) => (s.plot!.rows[0] as { latex: string }).latex);
  type("y", "y=", "y=x", "y=x^{}", "y=x^2");
  expect(lost()).toEqual([]);
  at += 5000;
  type("y=x^2+", "y=x^2+4", "y=x^2+", "y=x^2+5");
  expect(lost(), "nor a slip that is corrected at once").toEqual([]);
  at += 5000;
  type("y=x^2+", "y=x^2-", "y=x^2-5");
  expect(lost()).toEqual(["y=x^2+5"]);
});

test("the calculator: 3D is slow, so there are two at most, and none once it is flat again", () => {
  const states = createStates("plot");
  states.begin({ plot: plotOf([], { space: true }) }, false, 0);
  for (let i = 1; i <= 6; i++) states.step({ plot: plotOf([row("z=x+" + i, "r")], { space: true }) }, { at: i * 3000, to: i * 3000, gone: ["r"] });
  const list = choose(states.all(), [], LEVELS.detailed);
  expect(list).toHaveLength(2);
  expect(shots(list, states.all(), LEVELS.detailed)).toEqual(list.map((state) => ({ state, scale: 1 })));
  states.step({ plot: plotOf([row("y=x")]) }, { at: 30_000, to: 30_000, gone: ["r"] });
  expect(choose(states.all(), [], LEVELS.detailed)).toEqual([]);
});

test("a sentence begins after a full stop or a silence", () => {
  const words = [["One", 0], ["two.", 300], ["Three", 600], ["four", 900], ["five", 3000]].map(([text, at]) => ({ text: text as string, at: at as number }));
  expect(sentences(words)).toEqual([0, 600, 3000]);
});
