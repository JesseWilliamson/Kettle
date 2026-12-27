import { expect, test } from "vitest";
import type { Chat } from "./db";
import { knownOf } from "./engine/memory";
import { wordId } from "./engine/text";
import { evidence, sentence, textOf } from "./talk";
import type { Turn } from "./types";

const tutor = (text: string): Turn => ({ role: "tutor", at: 1, aside: "", goal: "", slip: null, used: [], added: [], fresh: [], coverage: { words: 1, met: 1, unmet: [] }, lines: [{ meaning: "", words: text.split(" ").map((t) => ({ t, base: t, gloss: "", name: false })) }] });
const chat = (...turns: Turn[]): Chat => ({ lang: "vi", mode: "learn", topic: "", began: 1, turns });
const met = () => knownOf([{ word: "", lang: "vi", skill: "recognise", grade: 1, at: 1, from: "met" }]);
const learner = (text: string): Turn => ({ role: "learner", text, at: 2 });
const shown = (c: Chat, ...used: [string, boolean][]) => evidence(c, used.map(([text, right]) => ({ text, right })), met).map((r) => r.word + " " + r.grade);

test("a word that was found counts; one that was only repeated doesn't", () => {
  const c = chat(tutor("Anh uống trà không?"), learner("Không, tôi uống cà phê!"));
  expect(shown(c, ["cà phê", true], ["uống", true], ["tôi", true], ["không", true])).toEqual([wordId("vi", "cà phê") + " 3", "vi:tôi 3"]);
});
test("what Claude says was used has to be in the message", () => {
  const c = chat(tutor("Xin chào"), learner("toi thich ca phe"));
  expect(shown(c, ["tôi", true], ["nước", false])).toEqual([]);
  expect(shown(c, ["tôi", false])).toEqual(["vi:tôi 1"]);
  // Not a part of another word.
  expect(shown(chat(learner("tối nay")), ["tôi", true])).toEqual([]);
});
test("words never met prove nothing", () => {
  expect(evidence(chat(learner("tôi")), [{ text: "tôi", right: true }], () => knownOf([]))).toEqual([]);
});
test("sentences are written as their language writes them", () => {
  expect(sentence(["Tôi", "uống", "trà."])).toBe("Tôi uống trà.");
  expect(sentence(["我", "喝", "茶。"])).toBe("我喝茶。");
  expect(textOf(tutor("Xin chào"))).toBe("Xin chào");
});
