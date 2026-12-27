import { describe, expect, it } from "vitest";
import { choose, demandFor, readyAt, REST, upNext, type Candidate, type Turn } from "./choose";

const now = Date.parse("2026-12-27T10:00Z");
const day = 24 * 60 * 60 * 1000;
/** A piece that has faded, asked three days ago. */
const piece = (id: string, more: Partial<Candidate> = {}): Candidate => ({ id, chance: 0.6, asked: now - 3 * day, fades: now - day, missed: 0, topics: [id], rests: [], carries: 0, ...more });
const turn = (id: string, result?: Turn["result"], demand: Turn["demand"] = "explain"): Turn => ({ id, demand, result });
const next = (pieces: Candidate[], turns: Turn[] = [], more = {}) => choose(pieces, { turns, place: "touch", now, ...more });

describe("which piece comes next", () => {
  it("asks the least confident first", () => {
    expect(next([piece("a", { chance: 0.7 }), piece("b", { chance: 0.2 }), piece("c", { chance: 0.5 })])?.id).toBe("b");
  });
  it("leaves alone what was asked in the last twelve hours, however low it is", () => {
    const low = piece("low", { chance: 0.05, asked: now - 60 * 60 * 1000, missed: 1 });
    expect(next([low, piece("b")])?.id).toBe("b");
    expect(next([low])).toBeUndefined();
    expect(next([{ ...low, asked: now - REST }])?.id).toBe("low");
  });
  it("leaves alone what hasn't faded, unless one practises ahead", () => {
    const fresh = piece("a", { chance: 0.95, fades: now + day });
    expect(next([fresh])).toBeUndefined();
    expect(next([fresh], [], { ahead: true })).toMatchObject({ id: "a", why: "ahead" });
  });
  it("goes on with what was asked today only when they insist and nothing else is left", () => {
    const early = piece("early", { asked: now - 5 * 60 * 60 * 1000, fades: now + day });
    const late = piece("late", { asked: now - 60 * 1000, chance: 0.1, fades: now + day });
    expect(next([late, early])).toBeUndefined();
    expect(next([late, early], [], { ahead: true })?.id).toBe("early");
    expect(next([late, early], [turn("early", "right")], { ahead: true })?.id).toBe("late");
    expect(next([late, early], [turn("early", "right"), turn("late", "right")], { ahead: true })).toBeUndefined();
  });
  it("says when something will be ready", () => {
    expect(readyAt(piece("a", { asked: now, fades: now + 5 * day }), "touch")).toBe(now + 5 * day);
    expect(readyAt(piece("a", { asked: now, fades: now - day }), "touch")).toBe(now + REST);
    expect(readyAt(piece("a", { asked: now, unshown: "told" }), "touch")).toBe(now + REST);
    expect(readyAt(piece("a", { asked: undefined, chance: undefined }), "touch")).toBe(0);
    expect(readyAt(piece("a", { asked: now, fades: now + 5 * day, short: true }), "keys")).toBe(now + REST);
  });
  it("counts every piece a question needed as asked, and brings back the one it failed for", () => {
    const pieces = "abcdef".split("").map((id) => piece(id));
    const turns = [{ ...turn("b", "wrong", "solve"), also: ["a", "c"] }, turn("d", "right"), turn("e", "right"), turn("f", "right")];
    expect(next(pieces, turns)).toMatchObject({ id: "b", why: "again", demand: "combine" });
    expect(next(pieces, turns.slice(0, 1))?.id).toBe("d");
  });
  it("asks what a piece rests on first, when that has probably gone", () => {
    const pieces = [piece("sum", { chance: 0.1, rests: ["parts"] }), piece("parts", { chance: 0.3, rests: ["limit"] }), piece("limit", { chance: 0.45 })];
    expect(next(pieces)).toMatchObject({ id: "limit", why: "under", for: "sum" });
    // Not when it is more likely there than not.
    expect(next([pieces[0], piece("parts", { chance: 0.55 })])).toMatchObject({ id: "sum", why: "fading" });
  });
  it("isn't stopped by pieces that rest on each other in a circle", () => {
    expect(next([piece("a", { chance: 0.1, rests: ["b"] }), piece("b", { chance: 0.2, rests: ["a"] })])?.id).toBe("b");
  });
  it("lets what rests on a piece just missed wait", () => {
    const pieces = [piece("sum", { chance: 0.1, rests: ["parts"] }), piece("parts", { chance: 0.6 }), piece("other", { chance: 0.8 })];
    expect(next(pieces, [turn("parts", "wrong")])?.id).toBe("other");
    expect(next(pieces, [turn("parts", "right")])?.id).toBe("sum");
  });
  it("prefers another topic when that is about as weak", () => {
    const pieces = [piece("a", { chance: 0.2, topics: ["maths"] }), piece("b", { chance: 0.3, topics: ["maths"] }), piece("c", { chance: 0.45, topics: ["design"] })];
    expect(next(pieces, [turn("a", "right")])?.id).toBe("c");
    expect(next([...pieces.slice(0, 2), { ...pieces[2], chance: 0.8 }], [turn("a", "right")])?.id).toBe("b");
  });
  it("brings a missed piece back after three others, and lighter", () => {
    const pieces = "abcdef".split("").map((id) => piece(id));
    const turns = [turn("a", "wrong", "use"), turn("b", "right"), turn("c", "right")];
    expect(next(pieces, turns)?.id).toBe("d");
    expect(next(pieces, [...turns, turn("d", "right")])).toMatchObject({ id: "a", why: "again", demand: "explain" });
  });
  it("brings it back sooner when the session is about to end, and not a fourth time", () => {
    const pieces = "abcdef".split("").map((id) => piece(id));
    expect(next(pieces, [turn("a", "wrong"), turn("b", "right"), turn("c", "right")], { left: 1 })?.id).toBe("a");
    const often = ["a", "b", "c", "a", "b", "c", "a", "b", "c"].map((id) => turn(id, id === "a" ? "wrong" : "right"));
    expect(next(pieces, often, { left: 1 })?.id).not.toBe("a");
  });
  it("never asks the same piece twice in a row", () => {
    const pieces = "abcd".split("").map((id, i) => piece(id, { chance: i / 10 }));
    for (const results of [["wrong"], ["right"], ["wrong", "half", "right"]] as const) {
      const turns: Turn[] = [];
      for (let i = 0; i < 12; i++) {
        const choice = next(pieces, turns, { left: 12 - i, ahead: true });
        if (!choice) break;
        expect(choice.id).not.toBe(turns.at(-1)?.id);
        turns.push({ ...choice, result: results[i % results.length] });
      }
      expect(turns.length).toBeGreaterThan(3);
    }
    expect(next([piece("only")], [turn("only", "wrong")])).toBeUndefined();
  });
  it("asks about something never asked at most every third time, while others are due", () => {
    const pieces = [...["x", "y", "z"].map((id) => piece(id, { chance: undefined, asked: undefined, fades: undefined })), ..."abcdef".split("").map((id) => piece(id))];
    expect(upNext(pieces, 7, { place: "touch", now }).map((c) => (c.why === "new" ? "new" : "known"))).toEqual(["known", "known", "new", "known", "known", "new", "known"]);
    expect(next(pieces.slice(0, 3))).toMatchObject({ why: "new", demand: "recall" });
  });
  it("asks in full at a computer what is known from short questions only, due or not", () => {
    const short = piece("a", { chance: 0.7, fades: now + 9 * day, short: true, latest: { demand: "recall", result: "right" } });
    expect(next([short])).toBeUndefined();
    expect(next([short], [], { place: "keys" })).toEqual({ id: "a", demand: "solve", forms: ["solve"], why: "whole" });
  });
  it("is the same every time for the same log", () => {
    const pieces = [piece("b"), piece("a"), piece("c", { carries: 2 })];
    expect(next(pieces)?.id).toBe("c");
    expect(next(pieces.toReversed())?.id).toBe("c");
    expect(next([piece("b"), piece("a")])?.id).toBe("a");
  });
  it("stays with one piece and what it is connected with, when that was chosen", () => {
    const pieces = [piece("a", { rests: ["under"] }), piece("over", { rests: ["a"], chance: 0.1 }), piece("under", { chance: 0.9, fades: now + day })];
    const turns: Turn[] = [];
    const seen = Array.from({ length: 5 }, () => {
      const choice = next(pieces, turns, { focus: "a" })!;
      turns.push({ ...choice, result: "right" });
      return choice.id;
    });
    expect(seen).toEqual(["a", "under", "a", "over", "a"]);
    expect(turns.filter((t) => t.id === "a").map((t) => t.demand)).toEqual(["explain", "use", "tell"]);
    expect(next([piece("a")], [turn("a", "wrong")], { focus: "a" })?.id).toBe("a");
    // Three times is enough, also for the one they chose.
    expect(next(pieces, turns, { focus: "a" })).toBeUndefined();
    expect(next([...pieces, piece("beside")], turns, { focus: "a" })?.id).toBe("beside");
    expect(next([piece("a")], Array(3).fill(turn("a", "wrong")), { focus: "a" })).toBeUndefined();
  });
});

describe("how demanding the question is", () => {
  const demand = (more: Partial<Candidate>, place: "keys" | "touch" = "touch", turns: Turn[] = []) => demandFor(piece("a", more), place, turns);
  it("begins with recalling what was never shown, and higher for what is known from chats", () => {
    expect(demand({ unshown: "gap", chance: 0 })).toBe("recall");
    expect(demand({ unshown: "told", chance: 0.3 })).toBe("recall");
    expect(demand({ chance: undefined })).toBe("recall");
    expect(demand({ chance: 0.4 })).toBe("recall");
    expect(demand({ chance: 0.6 })).toBe("explain");
    expect(demand({ chance: 0.85 })).toBe("use");
  });
  it("goes up one after a right answer, down one after a miss, and stays after half", () => {
    expect(demand({ latest: { demand: "use", result: "right" } })).toBe("tell");
    expect(demand({ latest: { demand: "use", result: "wrong" } })).toBe("explain");
    expect(demand({ latest: { demand: "use", result: "half" } })).toBe("use");
    expect(demand({ latest: { demand: "recall", result: "wrong" } })).toBe("recall");
    expect(demand({ latest: { demand: "solve", result: "right" } })).toBe("solve");
  });
  it("goes from the first new case straight to the whole at a computer", () => {
    expect(demand({ latest: { demand: "use", result: "right" } }, "keys")).toBe("solve");
    expect(demand({ latest: { demand: "solve", result: "wrong" } }, "keys")).toBe("combine");
  });
  it("doesn't go up when it has probably gone since", () => {
    expect(demand({ chance: 0.3, latest: { demand: "use", result: "right" } })).toBe("use");
    expect(demand({ chance: 0.3, short: true, latest: { demand: "recall", result: "right" } }, "keys")).toBe("recall");
  });
  it("gets lighter after two misses in a row, whatever they were about", () => {
    const missed = [turn("x", "wrong"), turn("y", "wrong")];
    expect(demand({ chance: 0.85 }, "touch", missed)).toBe("explain");
    expect(demand({ chance: 0.85 }, "touch", [...missed, turn("z", "right")])).toBe("use");
  });
});
