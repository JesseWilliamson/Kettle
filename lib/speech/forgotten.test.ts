// Which stressed words of a reply are a phrase that the teacher forgot to mark.
import { describe, expect, test } from "vitest";
import type { WordView } from "@/lib/schema/words";
import { forgotten, introducing, isNew, vocabularyOf } from "./forgotten";
import { taughtAt } from "./lesson";
import { isEntry } from "./text";

const list = (words: Record<string, string | undefined>): WordView[] => Object.entries(words).map(([word, meaning]) => ({ word, ...(meaning && { meaning }), status: "learning" }));
const vi = vocabularyOf("vi", [
  ...list({ "xin chào": "hello", cô: "you (a woman)", khỏe: "well", không: "not", cháu: "I (to an elder)", "chúc mừng năm mới": "Happy New Year", son: "lipstick", ba: "three" }),
  { word: "đang + verb", meaning: "is doing", kind: "grammar", status: "new" },
]);
const es = vocabularyOf("es", [
  ...list({ perro: "dog", tengo: "I have", un: "a", amigo: "friend", en: "in, at", no: "no, not", me: "me", son: "they are", once: "eleven", hotel: "hotel", "por favor": "please", y: "and", añadir: undefined, casa: undefined }),
  { word: "hablar", meaning: "to speak", forms: ["hablo"], status: "learning" },
  { word: "ir a + infinitive", meaning: "going to do", kind: "grammar", status: "new" },
]);
/** What is found in a text, as [words, meaning]. */
const bold = (text: string, of = [es]) => forgotten(text, true, of).map((f) => [f.phrase.text, f.phrase.meaning]);
const plain = (text: string, of = [es]) => forgotten(text, false, of).map((f) => f.phrase.text);

describe("bold and italic text", () => {
  test("a word of theirs, as it is and in its other forms", () => {
    expect(bold("perro")).toEqual([["perro", "dog"]]);
    expect(bold("Perro")).toEqual([["Perro", "dog"]]);
    expect(bold("el perro")).toEqual([["el perro", "dog"]]);
    expect(bold("hablo")).toEqual([["hablo", "hablar: to speak"]]);
    expect(bold("khoẻ", [vi])).toEqual([["khoẻ", "well"]]);
  });
  test("a sentence of nothing but their words, names and numbers", () => {
    expect(bold("Tengo un amigo en México.")).toEqual([["Tengo un amigo en México.", undefined]]);
    expect(bold("Cô khỏe không?", [vi])).toEqual([["Cô khỏe không?", undefined]]);
    expect(bold("Tengo un gato.")).toEqual([]);
    expect(bold("México")).toEqual([]);
  });
  test("a part of an entry, where its marks show whose it is", () => {
    expect(bold("mừng", [vi])).toEqual([["mừng", undefined]]);
    expect(bold("por favor")).toEqual([["por favor", "please"]]);
    // English too: "do me a favor".
    expect(bold("favor")).toEqual([]);
  });
  test("a word of a pattern, but not the English that stands in one", () => {
    expect(bold("đang", [vi])).toEqual([["đang", undefined]]);
    expect(bold("verb", [vi])).toEqual([]);
    expect(bold("infinitive")).toEqual([]);
  });
  test("without what stands around it", () => {
    const [found] = forgotten("“perro”:", true, [es]);
    expect([found.phrase.text, found.from, found.to]).toEqual(["perro", 1, 6]);
    expect(bold("perro / amigo")).toEqual([]);
    expect(bold("perro = dog")).toEqual([]);
  });
  test("nothing wrong or unknown", () => {
    for (const text of ["khong", "mưng", "gato", "", "…", "2", "perro dog"]) expect(bold(text, [vi, es]), text).toEqual([]);
  });
});

describe("English words", () => {
  test("a word that is also English is left alone", () => {
    for (const text of ["no", "me", "No", "son", "once", "hotel", "y", "I", "a", "No.", "no, no", "no me", "in"]) expect(bold(text), text).toEqual([]);
    expect(bold("son", [vi])).toEqual([]);
  });
  test("but not together with one that isn’t", () => {
    expect(bold("no hablo")).toEqual([["no hablo", undefined]]);
    expect(bold("un hotel")).toEqual([["un hotel", "hotel"]]);
  });
  test("nor when the card under the reply introduces it", () => {
    const now = introducing(es, [{ word: "son", meaning: "they are" }, { word: "comer", as: "come", meaning: "to eat" }]);
    expect(bold("son", [now])).toEqual([["son", "they are"]]);
    expect(bold("come", [now])).toEqual([["come", "comer: to eat"]]);
    expect(bold("no", [now])).toEqual([]);
    expect(bold("son"), "the next reply doesn’t").toEqual([]);
  });
  test("a word without a meaning needs marks to be sure", () => {
    expect(bold("casa")).toEqual([]);
    expect(bold("añadir")).toEqual([["añadir", undefined]]);
  });
  test("what is in an English sentence", () => {
    for (const text of ["not", "after the verb", "I have a friend in Mexico.", "you", "the younger or the elder?", "have you eaten yet?", "thank you", "well?"]) expect(bold(text, [vi, es]), text).toEqual([]);
  });
  test("somebody who learns English has only English words", () => {
    const en = vocabularyOf("en", list({ no: "nein", "to eat": "essen" }));
    expect(bold("no", [en])).toEqual([["no", "nein"]]);
    expect(bold("eat", [en])).toEqual([["eat", "essen"]]);
  });
});

describe("quoted text", () => {
  test("in every kind of quotation marks", () => {
    expect(plain("Say “tengo un perro” or \"perro\", «amigo» and ‘hablo’ to a „perro“.")).toEqual(["tengo un perro", "perro", "amigo", "hablo", "perro"]);
  });
  test("only what is quoted, and only the phrases", () => {
    expect(plain("perro is not “dog”")).toEqual([]);
    expect(plain("“dog” is “perro”")).toEqual(["perro"]);
    const [found] = forgotten("So “perro”.", false, [es]);
    expect([found.from, found.to]).toEqual([4, 9]);
  });
  test("where a mark is missing, the next pair is still found", () => {
    expect(plain('5" high: "perro" is "dog"')).toEqual(["perro"]);
  });
  test("in bold", () => expect(bold("say “perro” now")).toEqual([["perro", "dog"]]));
});

test("several languages, each with its own", () => {
  expect(forgotten("“cháu” and “perro”", false, [vi, es]).map((f) => f.phrase.lang)).toEqual(["vi", "es"]);
});
test("languages without spaces, by the characters of their words", () => {
  const ja = vocabularyOf("ja", list({ 水: "water", を: "marks the object", 飲む: "to drink" }));
  expect(bold("水を飲む", [ja])).toEqual([["水を飲む", undefined]]);
  expect(plain("「水」 is water, 「火」 isn’t", [ja])).toEqual(["水"]);
});
test("two entries that are written the same", () => {
  expect(bold("năm", [vocabularyOf("vi", list({ năm: "five", "năm (year)": "year" }))])).toEqual([["năm", "five"]]);
});

describe("what is new", () => {
  const known = vocabularyOf("es", [{ word: "el perro", meaning: "dog", status: "new" }, { word: "gato", meaning: "cat", status: "learning" }, { word: "tener", meaning: "to have", forms: ["tengo"], status: "known" }, { word: "un", meaning: "a", status: "known" }]);
  const says = (text: string, all = [known]) => isNew({ lang: "es", text }, all);
  test("a word that they have hardly used, or not met", () => {
    expect(["perro", "El perro", "un perro.", "pájaro", "Tengo un pájaro"].filter((t) => !says(t))).toEqual([]);
    // A sentence with the new word in it has nothing that they haven't met.
    expect(["gato", "el gato", "Tengo un gato", "Tengo un perro", "2"].filter((t) => says(t))).toEqual([]);
  });
  test("a word that the card under the reply introduces", () => {
    const now = [introducing(known, [{ word: "gato", meaning: "cat" }, { word: "comer", as: "come", meaning: "to eat" }])];
    expect(["gato", "come", "comer"].filter((t) => !says(t, now))).toEqual([]);
  });
  test("nothing where they have no list, or learn another language", () => {
    expect(says("pájaro", [vocabularyOf("es", [])])).toBe(false);
    expect(says("pájaro", [vi])).toBe(false);
  });
});
test("a phrase and its entry", () => {
  const same: [string, string, string][] = [["es", "el perro", "perro"], ["es", "Perro.", "el perro"], ["vi", "năm", "năm (year)"], ["vi", "Khoẻ", "khỏe"], ["es", "¿Cómo estás?", "cómo estás"], ["ja", "水。", "水"]];
  expect(same.filter(([lang, text, entry]) => !isEntry(lang, text, entry))).toEqual([]);
  expect(isEntry("vi", "ba", "bà")).toBe(false);
});

test("a reply stays in the language that its chat taught then", () => {
  const says = (text: string) => ({ role: "assistant" as const, text });
  const asks = { role: "user" as const, text: "And now physics" };
  const messages = [says("Hello."), says('[cô](say:vi "you")'), asks, says("One."), says("Two."), says("Three."), says("Four."), says("[sí](say:es)")];
  expect(taughtAt(messages)).toEqual(["", "vi", "vi", "vi", "vi", "vi", "", "es"]);
});
