import { describe, expect, it } from "vitest";
import { cover, fold, placesIn, tokens, withoutArticle, type Item } from "./text";

/** A word, or with its other forms. "~" after a found one: only like it, or not the only one. */
const items = (...list: (string | string[])[]): Item[] => list.map((x) => ({ key: [x].flat()[0], texts: [x].flat() }));
const made = (lang: string, sentence: string, known: Item[]) => {
  const { found, unknown } = cover(lang, sentence, known);
  return { of: [...new Set(found.map((f) => f.key + (f.sure ? "" : "~")))].join(", "), unknown: unknown.join(" / ") };
};

describe("what a sentence is made of", () => {
  const vi = items("tôi", "uống", "cà", "cà phê", "phê", "nước", "là", "xin chào", "không", "đi", "học", "sinh", "viên", "khoẻ");
  const es = items(["hablar", "hablo"], "café", "con", "yo", "comer", "casa", "leche", "ser");
  const de = items(["aufstehen", "stehe … auf"], "ich", "um", "sieben", ["der Kaffee", "Kaffee"], ["trinken", "trinkt"], "gern");
  it.each([
    // The longest entry wins, and neighbours that nobody knows are named together.
    ["vi", "Tôi uống cà phê sữa đá.", vi, "tôi, uống, cà phê", "sữa đá"],
    // A capital inside a sentence is a name. At its beginning nobody can tell. In
    // Vietnamese it may be Đức, Germany, which is a word to learn like any other.
    ["es", "Yo hablo con Ana.", es, "yo, hablar, con", ""],
    ["es", "Ana habla con yo.", es, "hablar~, con, yo", "Ana"],
    ["vi", "Tôi là người Đức.", vi, "tôi, là", "người Đức"],
    // The tone may stand on either vowel.
    ["vi", "Tôi khỏe.", vi, "tôi, khoẻ", ""],
    // Numbers in figures are free, and in Vietnamese nothing counts by likeness.
    ["vi", "Tôi học 3 năm, tôi đến", vi, "tôi, học", "năm / đến"],
    ["es", "Yo hablo con María.", es, "yo, hablar, con", ""],
    // A form that begins the same passes, but isn't sure.
    ["es", "Hablamos en casa. ¿Comemos con leche?", es, "hablar~, casa, comer~, con, leche", "en"],
    ["de", "Ich stehe um sieben auf.", de, "ich, aufstehen, um, sieben", ""],
    ["de", "Er trinkt gern Kaffee mit Milch.", de, "trinken, gern, der Kaffee", "Er / mit / Milch"],
    ["fr", "J’aime l’eau. C’est bon.", items("eau", ["aimer", "aime"], "c'est", "bon"), "aimer, eau, c'est, bon", ""],
    ["zh", "他在大学学习中文。", items("他", "在", "大学", "学习"), "他, 在, 大学, 学习", "中文"],
    ["ja", "私は毎日コーヒーを飲みます。", items("私", "は", "コーヒー", "を", ["飲む", "飲みます"]), "私, は, コーヒー, を, 飲む", "毎日"],
    ["ko", "저는 학교에서 커피를 마셔요.", items("저", "커피", ["마시다", "마셔요"]), "저~, 커피~, 마시다", "학교에서"],
    ["th", "ฉันดื่มกาแฟทุกวัน", items("ฉัน", "ดื่ม", "กาแฟ"), "ฉัน, ดื่ม, กาแฟ", "ทุก / วัน"],
    // With the article on it, and with vowels that may be left out.
    ["ar", "أنا أشربُ القهوةَ.", items("قهوة", ["شرب", "أشرب"], "أنا"), "أنا, شرب, قهوة", ""],
    ["tr", "Evde kahve içiyorum.", items("ev", "kahve", ["içmek", "içiyorum"]), "ev~, kahve, içmek", ""],
    ["ru", "Я пью воду и читаю книгу.", items("я", ["пить", "пью"], ["вода", "воду"], "книга"), "я, пить, вода, книга~", "и / читаю"],
    ["fi", "Minä juon kahvia.", items("minä", ["juoda", "juon"], "kahvi"), "minä, juoda, kahvi~", ""],
    ["id", "Saya selalu membaca bukunya.", items("saya", "buku", "selamat"), "saya, buku~", "selalu / membaca"],
  ])("%s %s", (lang, sentence, known, of, unknown) => expect(made(lang, sentence, known)).toEqual({ of, unknown }));

  it("two words that are written the same aren't sure", () => {
    const { found } = cover("vi", "Năm giờ", [{ key: "năm", texts: ["năm"] }, { key: "năm (year)", texts: ["năm"] }, { key: "giờ", texts: ["giờ"] }]);
    expect(found.map((f) => [f.key, f.sure])).toEqual([["năm", false], ["năm (year)", false], ["giờ", true]]);
  });
  it("a word that they know is that word, also where it looks like a name", () => {
    expect(made("vi", "Chào Chị Lan", items("chào", "chị", "lan"))).toEqual({ of: "chào, chị, lan", unknown: "" });
    expect(made("es", "Hola Rosa", items("hola", "rosa"))).toEqual({ of: "hola, rosa", unknown: "" });
  });
  it("some of the words can come from elsewhere", () => {
    const known = items("tôi", "uống");
    expect(cover("vi", "Tôi uống trà", known, items("trà")).unknown).toEqual([]);
    expect(cover("vi", "Tôi uống trà", known).unknown).toEqual(["trà"]);
  });
  it("five thousand words take no time that anybody would notice", () => {
    const many = items(...Array.from({ length: 5000 }, (_, i) => `từ${i} phụ${i}`), "tôi");
    const start = performance.now();
    cover("vi", "Tôi uống cà phê sữa đá với bạn bè ở Hà Nội.", many);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});

it("takes a sentence apart", () => {
  expect(tokens("vi", "Tôi có 2 con mèo.").map((t) => t.text + (t.free ? "*" : ""))).toEqual(["Tôi", "có", "2*", "con", "mèo"]);
  expect(tokens("fr", "J’ai l’eau, dit Marie.").map((t) => t.text + (t.free ? "*" : ""))).toEqual(["J*", "ai", "l*", "eau", "dit", "Marie*"]);
  expect(tokens("de", "Ich mag den Hund.").some((t) => t.free)).toBe(false);
  const sentence = "Chào, bạn khoẻ không?";
  expect(tokens("vi", sentence).map((t) => sentence.slice(t.at, t.end))).toEqual(["Chào", "bạn", "khoẻ", "không"]);
});

it("the same word is the same however it is written", () => {
  for (const [lang, a, b] of [["vi", "Hòa", "hoà"], ["vi", "lý", "lí"], ["vi", "Mỹ", "mĩ"], ["vi", "Cám ơn", "cảm ơn"], ["vi", "cà phê".normalize("NFD"), "Cà phê"], ["fr", "c’est", "C'est"], ["ar", "قَهْوَة", "قهوة"], ["he", "שָׁלוֹם", "שלום"], ["tr", "ISI", "ısı"]] as const)
    expect(fold(lang, a), a).toBe(fold(lang, b));
  for (const [lang, a, b] of [["vi", "sữa", "sửa"], ["vi", "la", "là"], ["vi", "da", "đa"], ["vi", "cám", "cảm"], ["es", "el", "él"]] as const) expect(fold(lang, a)).not.toBe(fold(lang, b));
});

it("finds where words stand", () => {
  expect(placesIn("vi", "Tôi thích cà phê sữa.", "Cà phê")).toEqual([[2, 4]]);
  expect(placesIn("de", "Ich stehe um sieben auf.", "stehe … auf")).toEqual([[1, 2], [4, 5]]);
  expect(placesIn("zh", "我喜欢喝咖啡。", "喜欢")).toEqual([[1, 3]]);
  // Whole words only.
  expect(placesIn("vi", "Tôi thích", "thí")).toBeUndefined();
  expect(placesIn("vi", "Tôi thích", "?")).toBeUndefined();
});

it("a noun is the same with its article", () => {
  expect(["der Kaffee", "die"].map((t) => withoutArticle("de", t))).toEqual(["Kaffee", "die"]);
  expect(withoutArticle("fr", "l’eau")).toBe("eau");
  expect(withoutArticle("en", "to drink")).toBe("drink");
  expect(withoutArticle("vi", "a lô")).toBe("a lô");
});
