import { describe, expect, it } from "vitest";
import { dueBy, MOST, plan, planAbout, REST, type Candidate, type Step } from "./choose";

const now = Date.parse("2026-12-27T10:00Z");
const day = 24 * 60 * 60 * 1000;
/** A proposition that has faded, asked three days ago, from a place of its own. */
const piece = (id: string, more: Partial<Candidate> = {}): Candidate => ({ id, chance: 0.6, asked: now - 3 * day, fades: now - day, missed: 0, topics: [id], rests: [], carries: 0, ...more });
const many = (n: number, more: (i: number) => Partial<Candidate> = () => ({})) => Array.from({ length: n }, (_, i) => piece("p" + String(i).padStart(2, "0"), more(i)));
const ids = (steps: Step[]) => steps.map((s) => s.of.map((c) => c.id));

describe("what a day asks for", () => {
  it("is the least sure first, and ten at most", () => {
    expect(dueBy([piece("a", { chance: 0.7 }), piece("b", { chance: 0.2 }), piece("c", { chance: 0.5 })], now)).toEqual(["b", "c", "a"]);
    expect(dueBy(many(30), now)).toHaveLength(MOST);
  });
  it("leaves out what was asked in the last twelve hours and what hasn't faded", () => {
    const low = piece("low", { chance: 0.05, asked: now - 60 * 60 * 1000, missed: 1 });
    expect(dueBy([low, piece("fresh", { chance: 0.95, fades: now + day })], now)).toEqual([]);
    expect(dueBy([{ ...low, asked: now - REST }], now)).toEqual(["low"]);
    // An idea that was only explained has nothing to fade.
    expect(dueBy([piece("told", { unshown: "told", fades: undefined })], now)).toEqual(["told"]);
  });
  it("makes every third one that was never asked, so that an import doesn't crowd out the rest", () => {
    const fresh = many(10, () => ({ chance: undefined, asked: undefined, fades: undefined })).map((p) => ({ ...p, id: "new" + p.id }));
    expect(dueBy([...fresh, ...many(4)], now).map((id) => id.startsWith("new"))).toEqual([false, false, true, false, false, true, true, true, true, true]);
  });
});

describe("the plan of a review", () => {
  const all = (pieces: Candidate[]) => plan(pieces, dueBy(pieces, now), now);
  it("puts together what is connected, then what came from the same place", () => {
    const pieces = [piece("sum", { chance: 0.1, rests: ["parts"] }), piece("other", { chance: 0.2 }), piece("parts", { chance: 0.6 }), piece("near", { chance: 0.7, topics: ["other"] })];
    expect(ids(all(pieces))).toEqual([["parts", "sum"], ["other", "near"]]);
  });
  it("asks for foundations first, and says which steps rest on which", () => {
    const chain = many(5, (i) => ({ chance: 0.1 + i / 10, rests: i < 4 ? ["p0" + (i + 1)] : [] }));
    const steps = all(chain);
    expect(ids(steps)).toEqual([["p04", "p03"], ["p02", "p01", "p00"]]);
    expect(steps.map((s) => s.needs)).toEqual([[], [0]]);
    // What it rests on has probably gone, so that is why it is asked.
    expect(steps[1].of[1]).toEqual({ id: "p01", why: "under", for: "p00" });
  });
  it("isn't stopped by propositions that rest on each other in a circle", () => {
    expect(ids(all([piece("a", { chance: 0.1, rests: ["b"] }), piece("b", { chance: 0.2, rests: ["a"] })])).flat().sort()).toEqual(["a", "b"]);
    const wide = all(many(8, (i) => ({ rests: ["p0" + ((i + 1) % 8)] })));
    wide.forEach((s, i) => expect(s.needs.every((n) => n < i)).toBe(true));
  });
  it("holds a whole day in a few steps, also when nothing goes together", () => {
    const steps = all(many(30));
    expect(steps).toHaveLength(5);
    expect(ids(steps).flat()).toHaveLength(10);
    expect(Math.max(...steps.map((s) => s.of.length))).toBe(3);
    expect(all(many(3)).map((s) => s.of.length)).toEqual([1, 1, 1]);
  });
  it("says why each is there", () => {
    const why = (more: Partial<Candidate>) => all([piece("a", more)])[0].of[0].why;
    expect(why({})).toBe("fading");
    expect(why({ missed: 1 })).toBe("missed");
    expect(why({ chance: undefined })).toBe("new");
    expect(why({ chance: 0, unshown: "gap" })).toBe("gap");
    expect(why({ chance: 0.3, unshown: "told" })).toBe("told");
  });
  it("offers the weakest when nothing is due, but not what was asked today unless that is all", () => {
    const fresh = many(7, (i) => ({ chance: 0.99 - i / 100, fades: now + day }));
    const today = piece("today", { chance: 0.5, fades: now + day, asked: now - day / 24 });
    expect(ids(plan([...fresh, today], [], now)).flat()).toEqual(["p06", "p05", "p04", "p03", "p02"]);
    expect(plan([today], [], now)).toEqual([{ of: [{ id: "today", why: "ahead" }], needs: [] }]);
    expect(plan([], [], now)).toEqual([]);
  });
});

describe("a review of one proposition", () => {
  it("asks what it rests on, then itself", () => {
    const pieces = [piece("sum", { rests: ["parts", "rule"] }), piece("parts", { chance: 0.3, rests: ["limit"] }), piece("rule", { chance: 0.9, rests: ["axiom"] }), piece("limit"), piece("axiom"), piece("else", { rests: ["sum"] })];
    const steps = planAbout(pieces, "sum");
    // Further down only below what has probably gone: the rule holds, so not its axiom.
    expect(ids(steps).flat().sort()).toEqual(["limit", "parts", "rule", "sum"]);
    expect(steps.at(-1)).toMatchObject({ of: [{ id: "sum", why: "chosen" }] });
    expect(steps.at(-1)!.needs).toHaveLength(steps.length - 1);
    expect(planAbout(pieces, "axiom")).toEqual([{ of: [{ id: "axiom", why: "chosen" }], needs: [] }]);
    expect(planAbout(pieces, "gone")).toEqual([]);
  });
});
