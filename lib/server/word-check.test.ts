import { describe, expect, it } from "vitest";
import { introduce, known, NO_WORDS, wordsModel, type New, type WordsDoc } from "./words";
import { literal, looseFor, unmetIn, wordsProblem } from "./word-check";

const model = await wordsModel();
const list = (lang: string, ...words: (string | New)[]) => introduce(NO_WORDS, lang, words.map((w) => (typeof w === "string" ? { word: w, meaning: "x" } : w)), 0, model);
const many = (n: number, doc: WordsDoc = NO_WORDS) => known(doc, "vi", Array.from({ length: n }, (_, i) => `từ${i} = x`), "use", 0, model);

describe("words they haven’t met", () => {
  const vi = list("vi", "tôi", "uống", "nước", { word: "đang + verb", meaning: "is doing it now", kind: "grammar" });
  it.each<[string, string, New[], string, string[]]>([
    ["all known", "Tôi uống nước.", [], "I drink water.", []],
    ["one too many", "Tôi không uống sữa đá.", [], "I don’t drink iced milk.", ["không", "sữa đá"]],
    ["declared", "Tôi uống sữa.", [{ word: "sữa", meaning: "milk" }], "I drink milk.", []],
    // Capital in both, so a name. Also where it is written as one word there.
    ["a name", "Minh uống nước.", [], "Minh drinks water.", []],
    ["a city", "Hà Nội uống nước.", [], "Hanoi drinks water.", []],
    ["a name that means something else there", "Lan uống nước.", [], "She drinks water.", ["Lan"]],
    ["a name inside the sentence", "Tôi uống nước ở Sài Gòn.", [{ word: "ở", meaning: "in" }], "I drink water in Saigon. (to Anh Minh)", []],
    ["what is called otherwise there", "Tôi uống nước Đức.", [], "I drink German water.", ["Đức"]],
    ["and another one", "Tôi uống nước Pháp.", [], "I drink water from France.", ["Pháp"]],
    ["a name declared", "Lan uống nước.", [{ word: "Lan", meaning: "a woman’s name", kind: "name" }], "", []],
    // The words of a pattern are met with it.
    ["a pattern they know", "Tôi đang uống nước.", [], "I’m drinking water.", []],
    ["a new pattern", "Tôi không uống nước.", [{ word: "không + verb", meaning: "not", kind: "grammar" }], "I don’t drink water.", []],
  ])("%s", (_, sentence, fresh, meaning, unmet) => expect(unmetIn(vi, "vi", sentence, fresh, meaning)).toEqual(unmet));
  it("a form that the teacher names", () => {
    const es = list("es", "ser", "yo");
    expect(unmetIn(es, "es", "Yo soy Ana.", [])).toEqual(["soy"]);
    expect(unmetIn(es, "es", "Yo soy Ana.", [{ word: "ser", meaning: "to be", as: "soy" }])).toEqual([]);
    const de = list("de", "ich", "um", "sieben");
    expect(unmetIn(de, "de", "Ich stehe um sieben auf.", [{ word: "aufstehen", meaning: "to get up", as: "stehe … auf" }])).toEqual([]);
  });
});

describe("what goes back to the teacher", () => {
  const vi = list("vi", "tôi", "uống", "nước");
  const fresh = (...words: string[]): New[] => words.map((word) => ({ word, meaning: "x" }));
  it("names the words and says what to do", () => {
    expect(wordsProblem(vi, "vi", "Tôi không uống sữa.", [])).toEqual({
      text: 'They haven\'t met: không, sữa. Do one of these: write another sentence without them, or put the one word that is worth teaching now in new, with its meaning. A name goes in new too, with kind "name", and so does another form of a word they know (word "hablar", as "hablamos"). Words they have met: nước, uống, tôi.',
      unmet: ["không", "sữa"],
      fresh: 0,
    });
    expect(wordsProblem(vi, "vi", "Tôi uống nước.", [])).toBeUndefined();
  });
  it("at most three new ones while the list is short, then two", () => {
    expect(wordsProblem(NO_WORDS, "vi", "Tôi uống nước.", fresh("tôi", "uống", "nước"))).toBeUndefined();
    expect(wordsProblem(NO_WORDS, "vi", "Tôi uống nước sữa.", fresh("tôi", "uống", "nước", "sữa"))?.text).toBe(
      "That is 4 new words at once (tôi, uống, nước, sữa). Take a shorter sentence with at most 3 of them, and keep the rest for later.",
    );
    expect(wordsProblem(many(30), "vi", "Tôi uống nước.", fresh("tôi", "uống", "nước"))?.text).toBe(
      "That is 3 new words at once (tôi, uống, nước). Take a shorter sentence with only one or two of them, and keep the rest for later.",
    );
  });
  it("names and words they have don’t count as new", () => {
    expect(wordsProblem(many(30, vi), "vi", "Lan uống trà sữa.", [...fresh("trà", "sữa", "uống"), { word: "Lan", meaning: "a name", kind: "name" }])).toBeUndefined();
  });
  it("a longer text may have one in twenty", () => {
    const text = "Tôi uống nước. ".repeat(20) + "Trà sữa đá.";
    expect(wordsProblem(many(30, vi), "vi", text, fresh("trà", "sữa", "đá"))).toBeUndefined();
  });
  it("whoever knew some of it before has a list with gaps", () => {
    expect([looseFor(vi), looseFor(vi, "new"), looseFor(vi, "some"), looseFor(many(100), "some"), looseFor(many(100), "good")]).toEqual([0, 0, Infinity, 2, Infinity]);
    expect(wordsProblem(vi, "vi", "Tôi không uống sữa.", [], { loose: 2 })).toBeUndefined();
    // Neighbours are one, but not over a comma.
    expect(wordsProblem(vi, "vi", "Không trà, sữa.", [], { loose: 1 })?.unmet).toEqual(["Không trà", "sữa"]);
  });
});

it("knows a pattern’s own words", () => {
  expect(["đang + verb", "… có … không?", "verb + -ing", "は", "adjective after noun", "subject + ser + adjective", "không / chưa"].map(literal)).toEqual([["đang"], ["có", "không"], ["-ing"], ["は"], [], ["ser"], ["không", "chưa"]]);
  // A letter stands for something only as a capital: a, e and y are words too.
  expect(["a + place", "e + noun", "y", "as + adjective + as", "más X que Y", "N1 の N2"].map(literal)).toEqual([["a"], ["e"], ["y"], ["as", "as"], ["más", "que"], ["の"]]);
  const es = list("es", "ir", "casa");
  expect(unmetIn(es, "es", "Voy a casa.", [{ word: "ir", meaning: "to go", as: "voy" }, { word: "a + place", meaning: "to", kind: "grammar" }])).toEqual([]);
});
