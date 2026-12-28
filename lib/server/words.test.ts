import { beforeEach, describe, expect, it } from "vitest";
import type { WordsChange } from "@/lib/schema/words";
import { fakeS3 } from "./fakes";
import { createWords, entry, finderOf, grade, introduce, knewBefore, known, lastSeen, NO_WORDS, plan, said, statusOf, unknown, viewOf, wordsModel, type New, type WordsDoc } from "./words";

const model = await wordsModel();
const START = 29_800_000;
const DAY = 1440;
const account = "a".repeat(64);
const word = (word: string, meaning = "x", more: Partial<New> = {}): New => ({ word, meaning, ...more });
const right = (...keys: string[]) => keys.map((key) => ({ key, went: "right" as const }));
const status = (doc: WordsDoc, key: string) => statusOf(doc.words[key], model);

describe("new words", () => {
  const doc = introduce(NO_WORDS, "vi", [word("cà phê", "coffee"), word("đang + verb", "is doing it now", { kind: "grammar" }), word("Minh", "a man’s name", { kind: "name" })], START, model);
  it("begin as if they were forgotten, so that they come back at once", () => {
    expect(doc.words["cà phê"]).toMatchObject({ m: "coffee", t: START, u: [expect.any(Number), expect.any(Number), expect.any(Number), START, 0, 0], p: expect.any(Array) });
    expect(status(doc, "cà phê")).toBe("new");
    expect(plan(doc, START + 1, model).soon).toEqual([]);
    expect(plan(doc, START + 2, model)).toMatchObject({ soon: ["cà phê", "đang + verb"], today: 1, most: 8 });
    expect(plan(doc, START + DAY, model)).toMatchObject({ soon: [], due: ["cà phê", "đang + verb"], today: 0 });
  });
  it("names are kept, and nobody is asked for them", () => {
    expect(doc.words.Minh).toEqual({ m: "a man’s name", k: "name", t: START });
  });
  it("a word that is there gets the form that came up, and the meaning it lacked", () => {
    const es = introduce(known(NO_WORDS, "es", [{ word: "hablar" }], "use", START, model), "es", [word("Hablar", "to speak", { as: "hablo" })], START, model);
    expect(Object.keys(es.words)).toEqual(["hablar"]);
    expect(es.words.hablar).toMatchObject({ m: "to speak", f: ["hablo"], o: 1 });
    // Named by its form, or with an article, it is the same word.
    const again = introduce(es, "es", [word("hablo", "I speak"), word("la casa", "the house"), word("casa", "house"), word("hablar", "to talk", { as: "hablo" })], START, model);
    expect(Object.keys(again.words)).toEqual(["hablar", "la casa"]);
    expect(again.words.hablar).toMatchObject({ m: "to speak", f: ["hablo"] });
  });
  it("another meaning of the same writing is another word", () => {
    const five = introduce(NO_WORDS, "vi", [word("năm (year)", "year"), word("năm", "five")], START, model);
    expect(Object.keys(five.words)).toEqual(["năm (year)", "năm"]);
    expect(finderOf("vi", five).any("năm")).toBe("năm");
    const year = introduce(NO_WORDS, "vi", [word("năm (year)", "year")], START, model);
    expect([finderOf("vi", year).same("năm"), finderOf("vi", year).any("năm")]).toEqual([undefined, "năm (year)"]);
  });
  it("what can’t be a word isn’t kept, and any word can", () => {
    const odd = introduce(NO_WORDS, "en", ["constructor", "__proto__", "…", "toString", "x".repeat(61), "two\nlines", " “quoted.” "].map((w) => word(w, "m".repeat(200))), START, model);
    expect(Object.keys(odd.words)).toEqual(["constructor", "proto", "toString", "two lines", "quoted"]);
    expect(odd.words["two lines"].m).toHaveLength(120);
    expect(finderOf("en", NO_WORDS).same("constructor")).toBeUndefined();
    expect(entry("¿Cómo estás?")).toBe("¿Cómo estás?");
  });
  it("a full list makes room only by dropping names", () => {
    const words = Object.fromEntries(Array.from({ length: 10_000 }, (_, i) => ["w" + i, i === 500 ? { t: 0, k: "name" as const } : { t: 0 }]));
    const full = introduce({ version: 1, words }, "en", [word("one"), word("two")], START, model);
    expect(Object.keys(full.words)).toHaveLength(10_000);
    expect([full.words.w500, full.words.one?.m, full.words.two]).toEqual([undefined, "x", undefined]);
  });
});

describe("what they knew before", () => {
  it("is known until an answer is wrong", () => {
    const doc = known(NO_WORDS, "vi", ["một = one", "hai: two", "ba - three", "tư → four", "nonsense", ""], "use", START, model);
    expect(Object.entries(doc.words).map(([k, w]) => [k, w.m, status(doc, k)])).toEqual([["một", "one", "known"], ["hai", "two", "known"], ["ba", "three", "known"], ["tư", "four", "known"], ["nonsense", undefined, "known"]]);
    // It isn't one of today's new words, and comes up again some time later.
    expect(plan(doc, START + 5, model)).toMatchObject({ soon: [], due: [], today: 0 });
    expect(plan(doc, START + 60 * DAY, model).due).toHaveLength(5);
    const wrong = grade(doc, [{ key: "một", went: "wrong" }], "use", START + DAY, model);
    expect(status(wrong, "một")).not.toBe("known");
  });
  it("shown by understanding, it still has to be used", () => {
    expect(known(NO_WORDS, "vi", ["một = one"], "understand", START, model).words["một"].p).toBeUndefined();
  });
  it("shown by one right answer, it comes back within a week; said by themselves, much later", () => {
    const days = (sure: boolean) => model.interval(known(NO_WORDS, "vi", ["một = one"], "understand", START, model, sure).words["một"].u!);
    expect(days(false)).toBeGreaterThanOrEqual(2);
    expect(days(false)).toBeLessThanOrEqual(7);
    expect(days(true)).toBeGreaterThan(30);
    expect(knewBefore(NO_WORDS, "vi", ["một = one"], "understand", START, model, false)).toEqual(known(NO_WORDS, "vi", ["một = one"], "understand", START, model, false));
  });
  it("can be taken back at once, as it was before", () => {
    const doc = grade(introduce(NO_WORDS, "vi", [word("sữa", "milk")], START, model), right("sữa"), "use", START + 3, model);
    const know = known(doc, "vi", [{ word: "sữa" }], "use", START + 4, model);
    expect(status(know, "sữa")).toBe("known");
    expect(unknown(know, "sữa", START + 5, model).words).toEqual(doc.words);
    // After an answer there is nothing to take back: it begins again.
    const later = grade(know, right("sữa"), "use", START + DAY, model);
    expect(unknown(later, "sữa", START + 2 * DAY, model).words["sữa"]).toEqual(introduce(NO_WORDS, "vi", [word("sữa", "milk")], START + 2 * DAY, model).words["sữa"]);
  });
});

it("what the teacher says they knew is a word that isn’t there yet", () => {
  const words = known(introduce(NO_WORDS, "vi", ["cô", "khỏe", "không", "xin chào"].map((word) => ({ word, meaning: "x" })), START, model), "vi", ["trà"], "use", START, model);
  const next = (lines: string[], lang = "vi", from = words) => knewBefore(from, lang, lines, "use", START + 5, model);
  // From a lesson: a word taught two minutes ago became known, and a sentence became a word.
  expect(next(["xin chào = hello", "cô khỏe không? = Are you well, auntie?"]).words).toEqual(words.words);
  expect(next(["Trà = tea"]).words.trà, "the meaning it lacked").toEqual({ ...words.words.trà, m: "tea" });
  expect(Object.keys(next(["sữa = milk", "chúc mừng năm mới = happy new year", "Tôi là Anna. = I am Anna", "tôi uống cà phê sữa đá = I drink iced milk coffee"]).words).slice(5)).toEqual(["sữa", "chúc mừng năm mới"]);
  // Not made up of two words for sure, only like them.
  const es = introduce(NO_WORDS, "es", [{ word: "bueno", meaning: "good" }, { word: "la noche", meaning: "night" }], START, model);
  expect(next(["buenas noches = good night"], "es", es).words["buenas noches"]).toMatchObject({ o: 1, m: "good night" });
});

describe("answers", () => {
  const doc = introduce(NO_WORDS, "vi", [word("uống", "to drink"), word("nước", "water")], START, model);
  it("who can use a word understands it, and not finding it says nothing about that", () => {
    const used = grade(doc, [{ key: "uống", went: "right" }, { key: "nước", went: "wrong", note: "wrote nóng" }], "use", START + 5, model);
    expect([used.words["uống"].u![4], used.words["uống"].p![4]]).toEqual([1, 1]);
    expect(used.words["nước"].u).toEqual(doc.words["nước"].u);
    expect(used.words["nước"]).toMatchObject({ p: [expect.any(Number), expect.any(Number), expect.any(Number), START + 5, 0, 1], n: "wrote nóng" });
  });
  it("understanding one is no use of it", () => {
    const read = grade(doc, right("uống"), "understand", START + 5, model);
    expect([read.words["uống"].u![4], read.words["uống"].p]).toEqual([1, doc.words["uống"].p]);
  });
  it("how it was spelt changes the slip and nothing else", () => {
    const slip = grade(doc, [{ key: "nước", went: "slip", note: "wrote nuớc" }], undefined, START + 5, model);
    expect(slip.words["nước"]).toEqual({ ...doc.words["nước"], n: "wrote nuớc" });
    expect(grade(slip, right("nước"), undefined, START + 6, model).words["nước"]).toEqual(doc.words["nước"]);
  });
  it("a word is new until it was right once, and known when it lasts for weeks", () => {
    let now = doc;
    const seen: string[] = [];
    for (const day of [0.01, 0.02, 0.03, 1, 4, 13, 45]) {
      now = grade(now, right("uống"), "use", START + Math.round(day * DAY), model);
      seen.push(status(now, "uống"));
    }
    expect([status(doc, "uống"), ...seen.slice(0, 4)]).toEqual(["new", "learning", "learning", "learning", "learning"]);
    expect(seen.at(-1)).toBe("known");
    expect(plan(now, START + 46 * DAY, model).due).toEqual(["nước"]);
  });
  it("a word that isn’t there is left alone", () => {
    expect(grade(doc, right("trà", "constructor"), "use", START, model).words).toEqual(doc.words);
    expect(grade(doc, [], "use", START, model)).toBe(doc);
  });
});

it("how clearly it was said stands apart, and the latest counts most", () => {
  const doc = introduce(NO_WORDS, "vi", [word("nước")], START, model);
  const once = said(doc, [{ key: "nước", score: 0.4 }], START + 1);
  const twice = said(once, [{ key: "nước", score: 0.8 }], START + 2);
  expect([once, twice].map((d) => d.words["nước"].s)).toEqual([[0.4, 1, START + 1], [0.6, 2, START + 2]]);
  expect(twice.words["nước"].u).toEqual(doc.words["nước"].u);
  expect(viewOf(twice, "nước", model)).toEqual({ word: "nước", meaning: "x", status: "new", said: 0.6 });
});

describe("how many new ones a day", () => {
  const list = (n: number, own = false) => {
    const words = Array.from({ length: n }, (_, i) => `từ${i} = x`);
    return own ? known(NO_WORDS, "vi", words, "use", START, model) : introduce(NO_WORDS, "vi", words.map((w) => word(w.split(" ")[0])), START, model);
  };
  it.each([[0, 8], [30, 8], [40, 7], [60, 5], [200, 2]])("%i due: %i", (due, most) => {
    expect(plan(list(due), START + 2 * DAY, model)).toMatchObject({ most, due: expect.objectContaining({ length: due }) });
  });
  it("what they knew before doesn’t hold them up, and what they set holds", () => {
    expect(plan(list(200, true), START + 90 * DAY, model).most).toBe(8);
    expect(plan(list(200), START + 2 * DAY, model, 20).most).toBe(3);
    expect(plan(list(0), START, model, 3).most).toBe(3);
    expect(plan(list(200), START, model, 1).most).toBe(1);
  });
});

describe("where they are kept", () => {
  let s3: ReturnType<typeof fakeS3>;
  let words: ReturnType<typeof createWords>;
  let now = START;
  beforeEach(() => {
    s3 = fakeS3();
    now = START;
    words = createWords({ s3, bucket: "b", now: () => now });
  });
  const add = (...fresh: New[]) => words.update(account, "vi", (doc) => introduce(doc, "vi", fresh, now, model));
  const change = async (input: WordsChange) => (await words.change(account, "vi", input)).words.map((w) => `${w.word}: ${w.meaning ?? "–"}, ${w.status}`);

  it("a document for each language, and names aren’t shown", async () => {
    await add(word("sữa", "milk"));
    now += 5;
    await add(word("trà", "tea"), word("Minh", "a name", { kind: "name" }), word("đang + verb", "is doing it now", { kind: "grammar" }));
    expect([...s3.objects.keys()]).toEqual([`v2/${account}/words/vi.json`]);
    expect(await words.list(account, "vi")).toEqual({
      lang: "vi",
      words: [
        { word: "đang + verb", meaning: "is doing it now", kind: "grammar", status: "new" },
        { word: "trà", meaning: "tea", status: "new" },
        { word: "sữa", meaning: "milk", status: "new" },
      ],
      today: 2,
      due: 0,
    });
    expect((await words.list(account, "fr")).words).toEqual([]);
  });
  it("they can say what they know", async () => {
    await add(word("sữa", "milk"));
    expect(await change({ known: "sữa" })).toEqual(["sữa: milk, known"]);
    expect(await change({ unknown: "sữa" })).toEqual(["sữa: milk, new"]);
    expect(await change({ add: [{ word: "cà phê", meaning: "coffee" }, { word: "phở" }, { word: "Sữa", meaning: "milk" }] })).toEqual(["phở: –, known", "cà phê: coffee, known", "sữa: milk, known"]);
    expect(await change({ drop: "phở" })).toEqual(["cà phê: coffee, known", "sữa: milk, known"]);
    expect(await change({ drop: "phở" })).toHaveLength(2);
    expect(await change({ clear: true })).toEqual([]);
  });
  it.each([
    [{ known: "trà" }, "“trà” isn’t among your words any more."],
    [{ known: "trà", drop: "trà" }, "That isn’t a change to your words."],
    [{ add: Array.from({ length: 201 }, () => ({ word: "a" })) }, "Add at most 200 words at once."],
    [{ add: [{ word: "…" }] }, "Write one word a line, in the language you’re learning."],
    ["sữa", "That isn’t a change to your words."],
    [null, "That isn’t a change to your words."],
  ])("refuses %j", async (input, message) => {
    await expect(words.change(account, "vi", input)).rejects.toThrow(message);
    expect(s3.objects.size).toBe(0);
  });
  it("only for a language that the app knows", async () => {
    for (const lang of ["xx", "../a", "constructor", undefined, 7]) await expect(words.list(account, lang)).rejects.toThrow("That language can’t be practised yet.");
  });
  it("two changes at once both land", async () => {
    await Promise.all([add(word("sữa")), add(word("trà")), add(word("nước"))]);
    expect(Object.keys((await words.read(account, "vi")).words).sort()).toEqual(["nước", "sữa", "trà"]);
  });
  it("five thousand words are read, planned and written in time", async () => {
    const many = Array.from({ length: 5000 }, (_, i) => word(`từ${i} phụ`, "a meaning of three words"));
    await add(...many);
    now += DAY;
    const start = performance.now();
    await words.update(account, "vi", (doc) => grade(introduce(doc, "vi", [word("mới", "new")], now, model), right("từ1 phụ", "từ2 phụ"), "use", now, model));
    expect((await words.list(account, "vi")).due).toBe(4998);
    expect(performance.now() - start).toBeLessThan(3000);
    expect(s3.objects.get(`v2/${account}/words/vi.json`)!.body.length).toBeLessThan(1_000_000);
  });
});

it("a word was last seen when it was introduced or answered", () => {
  const doc = introduce(NO_WORDS, "vi", [word("sữa")], START, model);
  expect(lastSeen(doc.words["sữa"])).toBe(START);
  expect(lastSeen(grade(doc, right("sữa"), "understand", START + 9, model).words["sữa"])).toBe(START + 9);
});
