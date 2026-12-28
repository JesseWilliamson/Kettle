import { describe, expect, test } from "vitest";
import { languages } from "./languages";
import { changed, type Key, keysOf, press, scriptOf, typed } from "./letters";

const key = (name: string, lang = "vi"): Key => keysOf(lang).find((k) => ("tone" in k ? k.name : k.put) === name)!;
/** A text with "|" where the cursor is, or the cursor at its end. */
const open = (text: string) => (text.includes("|") ? { text: text.replace("|", ""), at: text.indexOf("|") } : { text, at: text.length });
/** After a key, with the cursor in it unless it is at the end. */
function pressed(text: string, name: string, lang?: string) {
  const { text: before, at } = open(text);
  const change = press(key(name, lang), before, at);
  return change && shown(before, change);
}
function shown(before: string, change: { at: number; from: number; to: number; text: string }) {
  const after = changed(before, change);
  return change.at === after.length ? after : after.slice(0, change.at) + "|" + after.slice(change.at);
}
/** Types a text letter by letter, numbers as the card takes them. */
function type(keys: string, lang = "vi") {
  let text = "";
  let at = 0;
  for (const letter of keys) {
    const change = typed(lang, text, at, letter) ?? { from: at, to: at, text: letter, at: at + 1 };
    text = changed(text, change);
    at = change.at;
  }
  return text;
}

describe("a tone goes on the vowel where it belongs", () => {
  test.each([
    // An open syllable has it on the first of two.
    ["hoa", "huyền", "hòa"],
    ["khoe", "hỏi", "khỏe"],
    ["thuy", "sắc", "thúy"],
    ["mai", "sắc", "mái"],
    ["chao", "huyền", "chào"],
    ["cua", "hỏi", "của"],
    ["mia", "sắc", "mía"],
    ["chiu", "nặng", "chịu"],
    ["nui", "sắc", "núi"],
    ["meo", "huyền", "mèo"],
    ["iu", "hỏi", "ỉu"],
    // A closed one on the last, and one of three in the middle.
    ["toan", "sắc", "toán"],
    ["loet", "sắc", "loét"],
    ["huynh", "huyền", "huỳnh"],
    ["ngoai", "huyền", "ngoài"],
    ["xoay", "sắc", "xoáy"],
    ["khuyu", "hỏi", "khuỷu"],
    ["ngoeo", "huyền", "ngoèo"],
    // A vowel with a mark of its own has it, and of ươ the second.
    ["thuơ", "hỏi", "thuở"],
    ["uông", "sắc", "uống"],
    ["đương", "huyền", "đường"],
    ["rươu", "nặng", "rượu"],
    ["mươi", "huyền", "mười"],
    ["cưa", "hỏi", "cửa"],
    ["cưu", "sắc", "cứu"],
    ["tiêng", "sắc", "tiếng"],
    ["nguyên", "ngã", "nguyễn"],
    ["hoăc", "nặng", "hoặc"],
    ["tuân", "huyền", "tuần"],
    ["huê", "sắc", "huế"],
    ["yêu", "sắc", "yếu"],
    // qu and gi are consonants, unless nothing else is left to carry it.
    ["quy", "sắc", "quý"],
    ["qua", "hỏi", "quả"],
    ["quai", "sắc", "quái"],
    ["quôc", "sắc", "quốc"],
    ["quyên", "hỏi", "quyển"],
    ["gi", "huyền", "gì"],
    ["gin", "huyền", "gìn"],
    ["gia", "huyền", "già"],
    ["giup", "sắc", "giúp"],
    ["gioi", "hỏi", "giỏi"],
    ["giêng", "sắc", "giếng"],
    ["giưa", "ngã", "giữa"],
    ["Đung", "sắc", "Đúng"],
    ["Ơ", "hỏi", "Ở"],
    ["caphe", "huyền", "caphè"],
  ])("%s and %s: %s", (text, tone, result) => {
    expect(pressed(text, tone)).toBe(result.normalize("NFC"));
    // Whatever tone was there before, and however it was written.
    expect(pressed(pressed(text, tone === "ngã" ? "nặng" : "ngã")!, tone)).toBe(result.normalize("NFC"));
    expect(pressed(text.normalize("NFD"), tone)).toBe(result.normalize("NFC"));
  });

  test("where the cursor stands", () => {
    expect(pressed("Tôi uô|ng cà phê", "sắc")).toBe("Tôi uố|ng cà phê");
    expect(pressed("Tôi uông| cà phê", "sắc")).toBe("Tôi uống| cà phê");
    // After a space it is still the word that was just written.
    expect(pressed("Tôi uông ", "sắc")).toBe("Tôi uống ");
    expect(pressed("Tôi uông | cà", "sắc")).toBe("Tôi uống | cà");
    // Nowhere to put it.
    for (const text of ["", " ", "ng", "Tôi 12", "|toan"]) expect(pressed(text, "sắc")).toBeUndefined();
  });

  test("the same one again takes it off", () => {
    expect(pressed("sữa", "ngã")).toBe("sưa");
    expect(pressed("sửa", "ngã")).toBe("sữa");
  });

  test("of the two ways to write hòa, theirs stays", () => {
    expect(["hòa", "hoà", "khỏe", "khoẻ", "thủy", "thuỷ"].map((word) => pressed(word, "sắc"))).toEqual(["hóa", "hoá", "khóe", "khoé", "thúy", "thuý"]);
    expect(type("hoà") + type("hòa")).toBe("hoàhòa");
  });
});

// One word for each part of it.
describe("the rule for the place of a tone", () => {
  test.each([
    // On the vowel that has a mark of its own, and in ươ on the ơ.
    ["nuoc", "1", "nước", "nu7o7c", "nu7o71c"],
    ["sua", "4", "sữa", "su7a", "su74a"],
    // Otherwise on the second of two if a consonant follows, else on the first.
    ["toan", "1", "toán", "toan", "to1an"],
    ["mia", "1", "mía", "mia", "mi1a"],
    ["mua", "1", "múa", "mua", "mu1a"],
    ["chao", "1", "cháo", "chao", "cha1o"],
    // Of three on the middle one.
    ["ngoai", "2", "ngoài", "ngoai", "ngo2ai"],
    // hòa could be hoà as well.
    ["hoa", "2", "hòa", "hoa", "ho2a"],
    // The u of qu and the i of gi don't count, unless there is no other.
    ["qua", "1", "quá", "qua", "qu1a"],
    ["gia", "2", "già", "gia", "gi2a"],
    ["gi", "2", "gì", "gi", "gi2"],
  ])("%s with %s: %s", (_bare, tone, result, letters, early) => {
    const right = result.normalize("NFC");
    const name = { 1: "sắc", 2: "huyền", 4: "ngã" }[tone]!;
    // By the key once it is written, by the number at its end, and by the number before the rest of it is there.
    expect(pressed(type(letters), name)).toBe(right);
    expect(type(letters + tone)).toBe(right);
    expect(type(early)).toBe(right);
  });

  test("a letter that comes after the tone moves it where it belongs then", () => {
    expect(["hoa2n", "toa1n", "tuy1t", "xoa1y", "khuy3u", "ngoe2o", "Hoa2ng"].map((keys) => type(keys))).toEqual(["hoàn", "toán", "tuýt", "xoáy", "khuỷu", "ngoèo", "Hoàng"]);
    expect(pressed("tú|n", "ô")).toBe("tuố|n");
    // In the middle of a word as at its end.
    const before = "hòa";
    expect(shown(before, typed("vi", before + " bình", 3, "n")!)).toBe("hoàn");
    expect(["to1", "to1 a", "hoa2 n"].map((keys) => type(keys))).toEqual(["tó", "tó a", "hòa n"]);
    expect(typed("es", "hóa", 3, "n")).toBeUndefined();
  });
});

test("a letter goes in at the cursor, in the place of what is selected", () => {
  expect(pressed("Tôi u|ng", "ô")).toBe("Tôi uô|ng");
  expect(changed("Tôi xx", press(key("đ"), "Tôi xx", 4, 6)!)).toBe("Tôi đ");
  expect(pressed("|Que", "¿", "es")).toBe("¿|Que");
});

describe("a number after a letter", () => {
  test.each([
    ["Toi6 uo61ng ca2 phe6 su74a", "Tôi uống cà phê sữa"],
    ["d9uo72ng", "đường"],
    // The numbers can wait for the end of the word.
    ["duong972", "đường"],
    ["tieng61", "tiếng"],
    ["nguyen64", "nguyễn"],
    ["D9u1ng", "Đúng"],
    ["O73 d9a6u", "Ở đâu"],
    ["ba8t1 d9a62u", "bắt đầu"],
    ["luu7 cuu71", "lưu cứu"],
    ["cua73 cua3", "cửa của"],
    ["huou7", "hươu"],
    ["gio72", "giờ"],
    // thuở has the rarer uơ.
    ["thuo773", "thuở"],
    // Once more takes it back, and the number stays.
    ["a11", "a1"],
    ["a66", "a6"],
    ["uo777", "uo7"],
    ["d99", "d9"],
    ["ho22a", "ho2a"],
    // Of its own accord it touches no number.
    ["2024 a61m 15 gio72", "2024 ấm 15 giờ"],
    ["7 lo71p 12", "7 lớp 12"],
    ["x5 ng1 b9", "x5 ng1 b9"],
  ])("%s in Vietnamese", (keys, result) => expect(type(keys)).toBe(result.normalize("NFC")));

  test.each([
    ["es", "man1ana ?1Que1? pingu2ino", "mañana ¿Qué? pingüino"],
    ["es", "n11 a5 E1l", "n1 a5 Él"],
    ["de", "scho1n su1ss gros1 U1ber", "schön süss groß Über"],
    ["de", "S1", "ß"],
    ["fr", "e1te1 a1 co2ur c1a e2 e3 e4", "été à cœur ça è ê ë"],
    ["pl", "z1le z2o1l1ty", "źle żółty"],
    ["hu", "o1 o2 o3", "ó ö ő"],
    ["tr", "g1 i1 s1", "ğ ı ş"],
    // An accent is swapped for another one of its letter.
    ["fr", "e12", "è"],
    // Nothing to put on.
    ["it", "b1 a2 4", "b1 a2 4"],
    ["id", "a1", "a1"],
    ["ru", "a1", "a1"],
  ])("%s: %s", (lang, keys, result) => expect(type(keys, lang)).toBe(result));

  test("in the middle of a word the cursor stays where it was", () => {
    const { text, at } = open("Tôi uo|ng");
    expect(shown(text, typed("vi", text, at, "6")!)).toBe("Tôi uô|ng");
    const again = open("Tôi uô|ng");
    expect(shown(again.text, typed("vi", again.text, again.at, "6")!)).toBe("Tôi uo6|ng");
  });
});

test("every language has keys, needs none, or a keyboard of its own", () => {
  const neither = languages.filter((lang) => !keysOf(lang).length && !scriptOf(lang));
  expect(neither.sort()).toEqual(["en", "id", "ms", "sw"]);
  for (const lang of languages) expect(keysOf(lang).length > 0 && !!scriptOf(lang)).toBe(false);
  for (const lang of languages)
    for (const k of keysOf(lang)) {
      if ("put" in k) expect(k.put.normalize("NFC")).toBe(k.put);
      // What the key shows is what the number does.
      if ("put" in k && k.digit) expect(changed(k.after!, typed(lang, k.after!, 1, k.digit)!)).toBe(k.put);
    }
});
