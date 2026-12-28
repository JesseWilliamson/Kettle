import { describe, expect, it } from "vitest";
import { compare } from "./compare";
import { clearIn, judged, seen, shows, type Asked, type LastAnswer } from "./word-evidence";
import { introduce, known, NO_WORDS, wordsModel, type Grade, type New, type WordsDoc } from "./words";

const model = await wordsModel();
const words: New[] = [["tôi", "I"], ["em", "I, younger"], ["thích", "to like"], ["cà phê", "coffee"], ["uống", "to drink"], ["không", "not"], ["sữa", "milk"], ["muốn", "to want"], ["năm", "five"], ["năm (year)", "year"], ["giờ", "o’clock"]].map(([word, meaning]) => ({ word, meaning }));
const doc = known(introduce(NO_WORDS, "vi", [...words, { word: "không + verb", meaning: "says that it isn’t so", kind: "grammar" }, { word: "adjective after noun", meaning: "where it stands", kind: "grammar" }], 0, model), "vi", ["tôi = I"], "use", 0, model);
const short = (grades: Grade[]) => grades.map((g) => `${g.key} ${g.went}${g.note ? ` (${g.note})` : ""}`).join(", ");
const asked = (more: Partial<Asked> = {}): Asked => ({ task: "translate", sentence: "Tôi không thích cà phê sữa.", meaning: "I don’t like coffee with milk.", fresh: [], ...more });
const typed = (wrote: string, more: Partial<Asked> = {}, in_: WordsDoc = doc) => {
  const a = asked(more);
  return short(seen(in_, "vi", a, compare("vi", [a.sentence], wrote), model));
};

it("which side of a word each task shows", () => {
  expect((["translate", "gap", "own", "understand", "listen", "dictation", "copy"] as const).map(shows)).toEqual(["use", "use", "use", "understand", "understand", undefined, undefined]);
});

describe("what the app can tell by itself", () => {
  it("each word of a right answer", () => {
    expect(typed("tôi không thích cà phê sữa")).toBe("tôi right, không right, thích right, cà phê right, sữa right, không + verb right");
  });
  it("only the words with a slip have one", () => {
    expect(typed("Tôi không thich cà phe sữa")).toBe("tôi right, không right, thích slip (wrote thich), cà phê slip (wrote cà phe), sữa right, không + verb right");
    // Only the space is wrong, so the letters can't be told apart.
    expect(typed("Tôi không thích càphê sữa")).toBe("tôi right, không right, thích right, cà phê right, sữa right, không + verb right");
  });
  it("the words were right and their order wasn’t: the pattern slipped", () => {
    expect(typed("Tôi thích không cà phê sữa", { grammar: ["adjective after noun"] })).toBe(
      "tôi right, không right, thích right, cà phê right, sữa right, adjective after noun slip (had the words in another order), không + verb slip (had the words in another order)",
    );
  });
  it("nothing in other words, and nothing for sentences of their own", () => {
    expect(typed("Tôi uống trà")).toBe("");
    expect(typed("Tôi không thích cà phê sữa.", { task: "own" })).toBe("");
  });
  it("nothing for what was new in this very question", () => {
    expect(typed("Tôi không thích cà phê sữa", { fresh: ["Sữa", "không + verb"] })).toBe("tôi right, không right, thích right, cà phê right");
  });
  it("of a gap only what was left out", () => {
    const gap: Partial<Asked> = { task: "gap", gaps: ["thích"] };
    expect(typed("Tôi không thích cà phê sữa.", gap)).toBe("thích right, không + verb right");
    // Another right answer has another word there.
    const a = asked(gap);
    expect(short(seen(doc, "vi", a, compare("vi", [a.sentence, "Tôi không muốn cà phê sữa."], "Tôi không muốn cà phê sữa"), model))).toBe("muốn right, không + verb right");
  });
  it("whoever wrote what it means understood its words", () => {
    const right = { how: "right" as const, right: "", parts: [] };
    for (const task of ["understand", "listen"] as const) expect(short(seen(doc, "vi", asked({ task }), right, model))).toBe("tôi right, không right, thích right, cà phê right, sữa right, không + verb right");
  });
  it("dictation shows how they spell", () => {
    expect(typed("Tôi không thích cà phê sửa", { task: "dictation" })).toBe("tôi right, không right, thích right, cà phê right, sữa slip (wrote sửa)");
  });
  it("two words that are written the same: the one that the meaning names, or neither", () => {
    expect(typed("năm giờ", { sentence: "Năm giờ", meaning: "Five o’clock" })).toBe("năm right, giờ right");
    expect(typed("năm giờ", { sentence: "Năm giờ", meaning: "At 5:00" })).toBe("giờ right");
    expect(typed("năm năm", { sentence: "Năm năm", meaning: "Five years" })).toBe("");
  });
  it("asking for the answer counts against what isn’t known yet", () => {
    expect(short(seen(doc, "vi", asked({ fresh: ["sữa"] }), "shown", model))).toBe("không wrong, thích wrong, cà phê wrong, không + verb wrong");
    expect(short(seen(doc, "vi", asked({ task: "gap", gaps: ["thích"] }), "shown", model))).toBe("thích wrong, không + verb wrong");
    expect(seen(doc, "vi", asked({ task: "dictation" }), "shown", model)).toEqual([]);
  });
});

describe("what the teacher’s judgement says", () => {
  const of = (last: LastAnswer, wrote = "", more: Partial<Asked> | null = {}) => short(judged(doc, "vi", more ? asked(more) : undefined, wrote, last, model));
  it("of other words, those they wrote count", () => {
    expect(of({ went: "right" }, "Em không uống cà phê sữa")).toBe("em right, không right, uống right, cà phê right, sữa right, không + verb right");
  });
  it("all but what went wrong", () => {
    expect(of({ went: "partly", missed: [{ word: "Thích", went: "wrong", note: "wrote muốn" }] }, "Tôi không muốn cà phê sữa")).toBe(
      "thích wrong (wrote muốn), tôi right, không right, muốn right, cà phê right, sữa right, không + verb right",
    );
  });
  it("wrong as a whole counts against what isn’t known yet, and not against what they wrote", () => {
    expect(of({ went: "wrong" }, "Tôi uống sữa")).toBe("không wrong, thích wrong, cà phê wrong");
    expect(of({ went: "wrong", missed: [{ word: "thích", went: "wrong" }] }, "Tôi uống sữa")).toBe("thích wrong");
  });
  it("by hand it goes by what the teacher read", () => {
    expect(of({ went: "partly", wrote: "Tôi không thich cà phê", missed: [{ word: "thích", went: "slip", note: "wrote thich" }] })).toBe("thích slip (wrote thich), tôi right, không right, cà phê right, không + verb right");
    expect(of({ went: "right" })).toBe("tôi right, không right, thích right, cà phê right, sữa right, không + verb right");
  });
  it("what nobody judged is right where they wrote it as the sentence has it", () => {
    expect(of({ went: "none" }, "Tôi muốn cà phê sữa")).toBe("tôi right, cà phê right, sữa right");
    // Partly, and not saying what was wrong, says no more than that.
    expect(of({ went: "partly" }, "Tôi muốn cà phê sữa")).toBe("tôi right, cà phê right, sữa right");
    expect(of({ went: "none", missed: [{ word: "thích", went: "wrong" }] })).toBe("");
  });
  it("what they understood", () => {
    expect(of({ went: "right" }, "I do not care for milk coffee", { task: "understand", fresh: ["sữa"] })).toBe("tôi right, không right, thích right, cà phê right, không + verb right");
    expect(of({ went: "wrong" }, "I drink water", { task: "listen" })).toBe("không wrong, thích wrong, cà phê wrong, sữa wrong");
    expect(of({ went: "none" }, "Not for me", { task: "understand" })).toBe("");
  });
  it("sentences of their own, and what they write in the chat", () => {
    expect(of({ went: "right" }, "Em muốn uống sữa. Em không uống cà phê.", { task: "own" })).toBe("em right, muốn right, uống right, sữa right, không right, cà phê right, không + verb right");
    expect(of({ went: "right" }, "Tôi thích cà phê", null)).toBe("tôi right, thích right, cà phê right");
    expect(of({ went: "none" }, "Tôi thích cà phê", null)).toBe("");
  });
  it("dictation and copying: only the slips", () => {
    expect(of({ went: "partly", missed: [{ word: "sữa", went: "slip", note: "wrote sửa" }] }, "", { task: "copy" })).toBe("sữa slip (wrote sửa)");
  });
  it("a word that isn’t on the list is no evidence", () => {
    expect(of({ went: "wrong", missed: [{ word: "constructor", went: "wrong" }, { word: "trà", went: "wrong" }] }, "Tôi")).toBe("không wrong, thích wrong, cà phê wrong, sữa wrong");
  });
});

it("how clearly each word was said", () => {
  const spoken = (text: string, prob: number, omitted = false) => ({ text, prob, omitted, start: 0, end: 1, sounds: [] });
  const reading = (...words: ReturnType<typeof spoken>[]) => ({ prob: 0.5, seconds: 2, judge: "x", words });
  expect(clearIn(doc, "vi", "Tôi uống cà phê", reading(spoken("tôi", 0.9), spoken("uống", 0.2, true), spoken("cà", 0.8), spoken("phê", 0.6)))).toEqual([
    { key: "tôi", score: 0.9 },
    { key: "uống", score: 0 },
    { key: "cà phê", score: 0.7 },
  ]);
  // Its words aren't ours, so the phrase as a whole has to do.
  expect(clearIn(doc, "vi", "Tôi uống", reading(spoken("tôi uống", 0.9)))).toEqual([{ key: "tôi", score: 0.5 }, { key: "uống", score: 0.5 }]);
});
