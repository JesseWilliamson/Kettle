import { describe, expect, test } from "vitest";
import { deckOf } from "../decks";
import { TYPES, type Grade, type Line, type Review, type Word } from "../types";
import { coverageOf, covers, metSet, tooHard } from "./coverage";
import { calibration, chance, DAY, dayOf, knownOf, memoryOf } from "./memory";
import { clash, nextNew, roomToday, settled } from "./pace";
import { GAP, next, plan, type Step } from "./session";
import { balance, neglected } from "./strands";
import { bare, match, sameMeaning, toned, wordId } from "./text";

const MIN = 60_000;
const start = new Date(2026, 0, 5, 10).getTime();
const word = (text: string, more: Partial<Word> = {}): Word => ({ id: "vi:" + text, lang: "vi", text, meaning: text, type: "noun", theme: text, rank: 0, from: "deck", ...more });
const review = (at: number, grade: Grade, skill: Review["skill"] = "recognise", from: Review["from"] = "cards"): Review => ({ word: "vi:x", lang: "vi", skill, grade, at, from });

describe("text", () => {
  test("a mark is part of a word, and where a tone sits is not", () => {
    expect(match("vi", "Chào!", "chào")).toBe("right");
    expect(match("vi", "hoà", "hòa")).toBe("right");
    expect(match("vi", "ba", "bà")).toBe("marks");
    expect(match("vi", "duong", "đường")).toBe("marks");
    expect(match("vi", "cam on", "cảm ơn")).toBe("marks");
    expect(match("vi", "bánh mi", "bánh bao")).toBe("wrong");
    expect(match("vi", "ngueoi", "người")).toBe("close");
    expect(match("vi", "", "à")).toBe("wrong");
    // In Spanish the place of an accent is the word.
    expect(match("es", "canto", "cantó")).toBe("marks");
    expect(wordId("es", "cánto")).not.toBe(wordId("es", "cantó"));
    expect(bare("Đường")).toBe("duong");
  });
  test("a tone goes where it is written", () => {
    const put = (text: string, mark: string) => toned(text, mark).normalize("NFC");
    const [huyen, sac, hoi, nga, nang] = ["\u0300", "\u0301", "\u0309", "\u0303", "\u0323"];
    expect(put("xin chao", huyen)).toBe("xin chào");
    expect(put("viêt", nang)).toBe("việt");
    expect(put("ngươi", huyen)).toBe("người");
    expect(put("qua", sac)).toBe("quá");
    expect(put("gia", huyen)).toBe("già");
    expect(put("gi", huyen)).toBe("gì");
    expect(put("ngoai", huyen)).toBe("ngoài");
    expect(put("hoan", huyen)).toBe("hoàn");
    expect(put("khoe", hoi)).toBe("khỏe");
    expect(put("xá", huyen)).toBe("xà");
    expect(put("se", nga)).toBe("sẽ");
    expect(put("", sac)).toBe("");
  });
  test("words can share a meaning", () => {
    expect(sameMeaning("I, me (neutral, formal)", "I; myself")).toBe(true);
    expect(sameMeaning("to eat", "to drink")).toBe(false);
  });
});

describe("memory", () => {
  /** Met, right four minutes later, then right each time it is due. */
  function followed(times: number) {
    const log = [review(start, 1, "recognise", "met"), review(start + 4 * MIN, 3)];
    for (let i = 0; i < times; i++) log.push(review(memoryOf(log, "recognise")!.due, 3));
    return log;
  }
  test("a word rests until the next day, and then longer each time", () => {
    const due = [0, 1, 2, 3, 4].map((n) => (memoryOf(followed(n), "recognise")!.due - start) / DAY);
    expect(dayOf(start + due[0] * DAY)).toBe(dayOf(start + DAY));
    const gaps = due.slice(1).map((d, i) => d - due[i]);
    gaps.slice(1).forEach((g, i) => expect(g).toBeGreaterThan(gaps[i] * 1.5));
  });
  test("a wrong answer brings it back at once, and shortens what follows", () => {
    const log = followed(3);
    const before = memoryOf(log, "recognise")!;
    const wrong = memoryOf([...log, review(before.due, 1)], "recognise")!;
    expect(wrong.due).toBe(before.due);
    expect(wrong.lasts).toBeLessThan(before.lasts);
  });
  test("the chance to remember falls with time, to 90 % when it is due", () => {
    const m = memoryOf(followed(3), "recognise")!;
    expect(chance(m, m.last)).toBeCloseTo(1, 1);
    expect(chance(m, m.last + m.lasts * DAY)).toBeCloseTo(0.9, 2);
    expect(chance(m, m.last + m.lasts * 4 * DAY)).toBeLessThan(0.9);
  });
  test("finding a word shows it is recognised; recognising it doesn't show it can be found", () => {
    const k = knownOf([review(start, 1, "recognise", "met"), review(start + DAY, 3, "recall")]);
    expect(k.recognise!.days).toBe(1);
    expect(knownOf([review(start, 1), review(start + DAY, 3)]).recall).toBeUndefined();
  });
  test("a word is known only after another day", () => {
    expect(knownOf([]).stage).toBe("unmet");
    expect(knownOf([review(start, 1, "recognise", "met")]).stage).toBe("new");
    expect(knownOf(followed(0)).stage).toBe("new");
    expect(knownOf(followed(1)).stage).toBe("known");
    expect(knownOf(followed(6)).stage).toBe("lasting");
    expect(knownOf([...followed(6), review(start + 400 * DAY, 1)]).stage).toBe("new");
  });
  test("forecasts are compared with what happened, on later days only", () => {
    const { reviews, forecast, remembered } = calibration([followed(3), [...followed(1), review(start + 30 * DAY, 1)]]);
    expect(reviews).toBe(5);
    expect(remembered).toBe(0.8);
    expect(forecast).toBeGreaterThan(0.5);
    expect(forecast).toBeLessThan(0.95);
  });
});

describe("pace", () => {
  const logs = (n: number, at: number) => Array.from({ length: n }, () => [review(at, 1, "recognise", "met"), review(at + MIN, 3)]);
  const room = (l: Review[][], now: number, pace = 8) => roomToday({ pace, reviews: l, known: l.map((r) => knownOf(r)), now });
  test("today's words are counted, and end the day", () => {
    expect(room(logs(3, start), start + MIN * 5)).toEqual({ left: 5, metToday: 3, due: 0 });
    expect(room(logs(8, start), start + MIN * 5)).toMatchObject({ left: 0, why: "enough" });
  });
  test("a backlog first halves the pace and then stops it", () => {
    expect(room(logs(31, start), start + DAY * 3).left).toBe(8);
    expect(room(logs(32, start), start + DAY * 3).left).toBe(4);
    expect(room(logs(64, start), start + DAY * 3)).toMatchObject({ left: 0, due: 64, why: "backlog" });
  });
  test("words of one kind and theme, and words that look alike, aren't new together", () => {
    const words = [word("một", { theme: "number", type: "number", rank: 1 }), word("hai", { theme: "number", type: "number", rank: 2 }), word("bà", { rank: 3 }), word("ba", { rank: 4 }), word("nhà", { rank: 5 })];
    const nothing = () => knownOf([]);
    expect(nextNew(words, nothing, 3).map((w) => w.text)).toEqual(["một", "bà", "nhà"]);
    // One still unsure keeps its rival away.
    const known = (w: Word) => knownOf(w.text === "một" ? [review(start, 1, "recognise", "met")] : []);
    expect(nextNew(words, known, 1).map((w) => w.text)).toEqual(["bà"]);
    // Nothing else left.
    expect(nextNew(words.slice(0, 2), known, 1).map((w) => w.text)).toEqual(["hai"]);
    expect(nextNew(words, nothing, 0)).toEqual([]);
  });
  test("a conversation waits until its last new word has come again or been used", () => {
    const same = (a: string, b: string) => a === b;
    const tutor = (bases: string[], more = {}) => ({ role: "tutor", fresh: [], lines: [{ words: bases.map((base) => ({ base })) }], used: [], ...more });
    const met = tutor(["trà"], { fresh: ["trà"] });
    expect(settled([], same)).toBe(true);
    expect(settled([met], same)).toBe(false);
    expect(settled([met, { role: "learner" }, tutor(["trà"])], same)).toBe(false);
    expect(settled([met, tutor(["trà"]), tutor(["trà"])], same)).toBe(true);
    expect(settled([met, tutor(["đi"], { used: [{ text: "trà", right: true }] })], same)).toBe(true);
  });
});

describe("a round of cards", () => {
  /** Goes through a round, with `right` deciding each answer. */
  function run(words: Word[], fresh: Word[], logs: Map<string, Review[]>, right: (s: Step, tries: number) => boolean) {
    const known = (w: Word) => knownOf(logs.get(w.id) ?? []);
    let now = start + DAY * 10;
    let queue = plan(words, known, fresh, now);
    const seen: Step[] = [];
    while (queue.length && seen.length < 500) {
      const step = queue[0];
      const tries = seen.filter((s) => s.word === step.word && s.do === step.do).length;
      seen.push(step);
      const grade: Grade = step.do === "meet" || !right(step, tries) ? 1 : 3;
      now += 10_000;
      logs.set(step.word.id, [...(logs.get(step.word.id) ?? []), review(now, grade, step.do === "recall" ? "recall" : "recognise", step.do === "meet" ? "met" : "cards")]);
      queue = next(queue, grade, known);
    }
    return { seen, known };
  }
  const many = deckOf("vi").slice(0, 12);
  test("every new word is met, recognised and recalled, with others between", () => {
    const { seen, known } = run([], many.slice(0, 6), new Map(), () => true);
    for (const w of many.slice(0, 6)) {
      const at = seen.flatMap((s, i) => (s.word === w ? [i] : []));
      expect(at.map((i) => seen[i].do)).toEqual(["meet", "recognise", "recall"]);
      expect(known(w).recall!.grade).toBe(3);
    }
    // The last ones have fewer cards left to lie between.
    const first = seen.flatMap((s, i) => (s.word === many[0] ? [i] : []));
    expect(first[1] - first[0]).toBeGreaterThan(GAP);
  });
  test("a word leaves only after a right answer", () => {
    const { seen, known } = run([], many.slice(0, 4), new Map(), (_, tries) => tries >= 2);
    expect(seen.filter((s) => s.word === many[0] && s.do === "recall")).toHaveLength(3);
    for (const w of many.slice(0, 4)) expect(known(w).recall!.grade).toBe(3);
  });
  test("what is due is asked one way only, and rivals not one after the other", () => {
    const numbers = deckOf("vi").filter((w) => w.type === "number").slice(0, 3);
    const words = [...numbers, ...many.slice(0, 4)];
    const logs = new Map(words.map((w) => [w.id, [review(start, 1, "recognise", "met"), review(start + MIN, 3), review(start + 2 * MIN, 3, "recall")]]));
    const known = (w: Word) => knownOf(logs.get(w.id)!);
    const steps = plan(words, known, [], start + DAY * 10);
    expect(new Set(steps.map((s) => s.word.id)).size).toBe(words.length);
    expect(steps.every((s) => s.do === "recall")).toBe(true);
    steps.slice(1).forEach((s, i) => expect(clash(s.word, steps[i].word)).toBe(false));
  });
});

describe("coverage", () => {
  const line = (...words: [string, boolean?][]): Line => ({ meaning: "", words: words.map(([t, name = false]) => ({ t, base: t.replace(/[.,?!]/g, "").toLowerCase(), gloss: "", name })) });
  const met = metSet("vi", ["tôi", "uống", "cà phê", "đen"]);
  test("counts running words, leaves names out, and reads compounds of known words", () => {
    const c = coverageOf("vi", met, [line(["Tôi"], ["uống"], ["cà phê đen."]), line(["Mai", true], ["uống"], ["trà."])]);
    expect(c).toEqual({ words: 5, met: 4, unmet: ["trà"] });
    expect(covers("vi", met, "cà")).toBe(false);
    expect(covers("vi", met, "12")).toBe(true);
  });
  test("one new word in a short sentence is what was asked for; three are too hard", () => {
    expect(tooHard({ words: 3, met: 2, unmet: ["a"] }, 1)).toBe(false);
    expect(tooHard({ words: 9, met: 6, unmet: ["a", "b", "c"] }, 1)).toBe(true);
    expect(tooHard({ words: 60, met: 58, unmet: ["a", "b"] }, 1)).toBe(false);
    expect(tooHard({ words: 10, met: 9, unmet: ["a"] }, 0)).toBe(true);
  });
});

test("the strand that gets too little is named, once there is enough to tell", () => {
  const spent = (strand: any, minutes: number, at = start) => ({ lang: "vi", strand, at, seconds: minutes * 60 });
  expect(neglected([spent("study", 5)], start)).toBeUndefined();
  expect(neglected([spent("study", 10), spent("input", 10), spent("output", 10)], start)).toBe("fluency");
  expect(balance([spent("study", 5), spent("study", 5, start - 8 * DAY)], start).all).toBe(300);
});

test("the Vietnamese deck is whole: each word once, in its example, and of a known type", () => {
  const deck = deckOf("vi");
  expect(deck.length).toBeGreaterThan(140);
  expect(new Set(deck.map((w) => w.id)).size).toBe(deck.length);
  for (const w of deck) {
    expect(TYPES).toContain(w.type);
    expect(w.exampleMeaning, w.text).toBeTruthy();
    expect(" " + w.example!.toLowerCase().replace(/[.,?!]/g, "") + " ", w.text).toContain(" " + w.text.toLowerCase() + " ");
  }
});
