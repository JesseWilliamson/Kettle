import { expect, test } from "vitest";
import { markAt, markOf, marksIn, phraseOf, settled, unmarked } from "./marks";
import { accentsOf, firstAccent, hasTones, isLanguage, languageName, languages } from "./languages";

const reply = 'Say [xin chào](say:vi "hello") to a friend, and [**cảm ơn** bạn](say:vi "thank you") after it. See [the list](https://example.com "words") and [[n_abcdef123456]].';

test("a reply's marked phrases are read, and other links aren't", () => {
  expect(marksIn(reply)).toEqual([
    { lang: "vi", text: "xin chào", meaning: "hello" },
    { lang: "vi", text: "cảm ơn bạn", meaning: "thank you" },
  ]);
  expect(marksIn("A [link](https://say:vi) and [this](saying:vi)")).toEqual([]);
  expect(phraseOf("https://example.com", "x", "y")).toBeUndefined();
  expect(phraseOf("say:vi", null, "phở")).toEqual({ lang: "vi", text: "phở" });
  expect(phraseOf("say:vi", null, "a".repeat(201))).toBeUndefined();
});
test("only the words of a mark are left", () => {
  expect(unmarked(reply)).toBe("Say xin chào to a friend, and **cảm ơn** bạn after it. See [the list](https://example.com \"words\") and [[n_abcdef123456]].");
  expect(unmarked("No marks [here](https://example.com).")).toBe("No marks [here](https://example.com).");
});
test("slips in a mark leave no brackets on the page", () => {
  for (const mark of ['[xin chào](say:vi-VN "hello")', '[xin chào](say:VI  “hello”)', "[xin chào](say:vi 'hello')", '[xin chào](say:vi "he said "hi" (once)")', "[xin chào]( say:vi )", '[xin chào](say:vi "a \\"b\\"")'])
    expect([unmarked(`A ${mark}, b`), marksIn(mark)[0]?.lang], mark).toEqual(["A xin chào, b", "vi"]);
  expect(marksIn('[xin chào](say:vi "he said "hi" (once)")')[0].meaning).toBe('he said "hi" (once)');
});
test("two marks on a line stay two", () => {
  expect(marksIn('[ma](say:vi "ghost") and [má](say:vi "mother")').map((p) => p.meaning)).toEqual(["ghost", "mother"]);
});
test("a mark that is still arriving shows only its words", () => {
  const whole = 'Say [xin chào](say:vi "hello';
  for (let n = 'Say [xin chào]('.length; n <= whole.length; n++) expect(settled(whole.slice(0, n)), whole.slice(0, n)).toBe("Say xin chào");
  expect(settled(whole + '")')).toBe(whole + '")');
  expect(settled('[ma](say:vi "ghost") and [má](say:vi "mo')).toBe('[ma](say:vi "ghost") and má');
  expect(settled("See [this](https://exa")).toBe("See [this](https://exa");
});
test("a mark is found where a text begins, and written as it is read", () => {
  expect(markAt('[ma](say:vi "ghost") is')).toEqual({ raw: '[ma](say:vi "ghost")', phrase: { lang: "vi", text: "ma", meaning: "ghost" } });
  expect(markAt('a [ma](say:vi "ghost")')).toBeUndefined();
  const phrase = { lang: "fr", text: "l'eau [de] vie", meaning: 'a "brandy"' };
  expect(markAt(markOf(phrase))?.phrase.meaning).toBe(phrase.meaning);
  expect(markAt(markOf(phrase))?.phrase).toEqual(phrase);
});

test("the languages are Pronunciada's 35, Vietnamese with a Hanoi accent first", () => {
  expect([...languages].sort().join(" ")).toBe("ar bg ca cs da de el en es fi fil fr he hi hr hu id it ja ko ms nb nl pl pt ro ru sk sv sw th tr uk vi zh");
  expect(languages[0]).toBe("vi");
  expect([firstAccent("vi"), firstAccent("fr"), accentsOf("xx")]).toEqual(["Hanoi", undefined, []]);
  expect([languageName("vi"), languageName("ga"), languageName("not one")]).toEqual(["Vietnamese", "Irish", "not one"]);
  expect(["vi", "th", "zh", "fr"].map(hasTones)).toEqual([true, true, true, false]);
  expect([isLanguage("vi"), isLanguage("toString"), isLanguage(3)]).toEqual([true, false, false]);
});
