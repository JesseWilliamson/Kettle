import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import clips from "./clips.json" with { type: "json" };
import { signs } from "./features";
import { type About, aboutSound, aboutTones, difference, endings, recordingOf } from "./index";
import inventory from "./inventory.json" with { type: "json" };
import { partsOf, writtenOf } from "./parts";
import { vietnamese } from "./vietnamese";
import { accentsOf } from "../languages";
import { tone, tonesIn } from "../tones";

const shown = join(import.meta.dirname, "../../../public/sounds");
/** Every sound that came up in some 400 sentences, in its language. */
const units = Object.entries(inventory as Record<string, Record<string, number>>).flatMap(([name, found]) => {
  const [lang, accent] = name.split(" ");
  return Object.keys(found).map((unit) => ({ unit, lang, accent }));
});
/** All that a card says, to look for slips in. */
const textOf = (a: About) => [a.name, a.letters, a.how, a.english, a.pair?.name, a.pair?.why, a.word?.text, a.word?.meaning].filter((t) => t !== undefined);

test("a sound is taken apart, and written as textbooks write it", () => {
  expect(partsOf("tɕ")).toEqual({ base: ["tɕ"], marks: [] });
  expect(partsOf("t̪ʰ")).toEqual({ base: ["t"], marks: ["teeth", "puff"] });
  expect(partsOf("ttʃ")).toEqual({ base: ["tʃ"], marks: ["long"] });
  expect(partsOf("iə")).toEqual({ base: ["i", "ə"], marks: [] });
  expect(partsOf("t͡ɕ"), "a tie makes no other sound").toEqual(partsOf("tɕ"));
  expect(partsOf("ɡ"), "g has two letters").toEqual(partsOf("g"));
  expect(["l̴", "ɜ˞", "rʒ", "tt", "ttʃ", "kːʰ", "tɕ", "ŋm", "ɔ̃", "ç"].map(writtenOf)).toEqual(["ɫ", "ɝ", "r̝", "tː", "tʃː", "kʰː", "tɕ", "ŋm", "ɔ̃".normalize("NFC"), "ç"]);
});

test("every sound of every language has a name that fits its tile, a way to make it, and something to hear", () => {
  expect(units.length).toBeGreaterThan(1400);
  for (const { unit, lang, accent } of units)
    for (const end of lang === "vi" ? [false, true] : [false]) {
      const about = aboutSound(unit, { lang, accent, end });
      const at = `${unit} in ${lang} ${accent ?? ""} ${end ? "at the end" : ""}: ${JSON.stringify(about)}`;
      expect(about.name.length, at).toBeLessThanOrEqual(17);
      expect(about.how, at).toMatch(/^[A-Z].*[.?]$/);
      expect(about.pair?.why, at).not.toBe("");
      expect(about.pair?.shown, at).not.toBe(about.shown);
      for (const text of textOf(about)) expect(text, at).not.toMatch(/undefined|NaN|\s\s|^\s|\s$|\.\.| ,|!/);
    }
});

test("a sign that nobody has seen makes a card all the same", () => {
  const odd = ["", " ", "??", "t͡ɕ", "n̩", "x̟ː", "tʰʰ", "ˈa", "a˥˩", "ʘ", "ǃ", "ก", "字", "😀", "\u0303", "\ud800", "constructor", "__proto__", "toString", "a".repeat(400), "ptkbdg", "ʰ"];
  for (const lang of ["vi", "zh", "ja", "xx", ""])
    for (const unit of odd)
      for (const end of [false, true]) {
        const about = aboutSound(unit, { lang, accent: "nowhere", end });
        expect(about.name, unit).not.toBe("");
        expect(about.name.length, unit).toBeLessThanOrEqual(17);
        expect(typeof about.how).toBe("string");
        for (const text of textOf(about)) expect(text).not.toMatch(/undefined|NaN|function/);
      }
  for (const unit of odd) for (const other of odd) expect(typeof difference(unit, other)).toBe("string");
  expect(vietnamese("toString", { accent: "constructor", end: false })).toBeUndefined();
});

describe("the recordings", () => {
  test("each is there, small, and says who made it", () => {
    const all = Object.entries(clips);
    expect(new Set(all.map(([, clip]) => clip.file))).toEqual(new Set(readdirSync(join(shown, "1")).map((f) => "1/" + f)));
    for (const [sign, clip] of all) {
      expect(signs(), sign).toContain(partsOf(sign).base[0]);
      const { size } = statSync(join(shown, clip.file));
      expect(size, sign).toBeGreaterThan(3000);
      expect(size, sign).toBeLessThan(40_000);
      expect(readFileSync(join(shown, clip.file)).subarray(0, 3).toString("latin1"), sign).toMatch(/^(ID3|\xff[\xe2-\xff])/);
      expect(clip.by, sign).toMatch(/\S/);
      expect(clip.title, sign).toMatch(/\.og[ga]$/i);
      expect(["CC BY-SA 3.0", "Public domain"], sign).toContain(clip.licence);
    }
  });
  test("a sound that a mark makes into another one is never played as the plain one", () => {
    for (const [unit, lang] of [["tʰ", "vi"], ["kʰ", "hi"], ["ɔ̃", "fr"], ["tˤ", "ar"], ["nʲ", "ru"], ["kp", "vi"], ["t̚", "vi"]]) expect(aboutSound(unit, { lang }).plays ?? {}, unit).not.toHaveProperty("signs");
    expect(aboutSound("t", { lang: "vi" }).plays).toEqual({ signs: ["t"] });
    expect(aboutSound("aː", { lang: "it" }).plays, "how long it is changes nothing").toEqual({ signs: ["a"] });
    expect(recordingOf("constructor")).toBeUndefined();
  });
});

describe("Vietnamese", () => {
  const accents = accentsOf("vi").map((a) => a.name);
  /** Only words from other languages have these. */
  const FOREIGN: Record<string, string[]> = { Hanoi: ["r", "p", "dʒ", "ʂ"], Saigon: ["p", "dʒ", "z"] };
  test("every sound of Hanoi and Saigon is told by hand, with a word that has its letters", () => {
    for (const [name, found] of Object.entries(inventory as Record<string, Record<string, number>>)) {
      if (!name.startsWith("vi ")) continue;
      const accent = name.slice(3);
      expect(accents).toContain(accent);
      for (const unit of Object.keys(found)) {
        const told = [false, true].map((end) => vietnamese(unit, { accent, end })).filter((t) => t !== undefined);
        expect(told.length > 0, `${unit} in ${accent}`).toBe(!FOREIGN[accent].includes(unit));
        for (const { letters, word } of told) {
          const plain = (s: string) => s.normalize("NFD").replace(/[\u0300\u0301\u0303\u0309\u0323]/g, "").normalize("NFC");
          const ways = letters.replace(/;.*/, "").split(", ").map(plain);
          expect(ways.some((w) => plain(word[0]).includes(w)), `${unit} in ${accent}: ${letters} in ${word[0]}`).toBe(true);
        }
      }
    }
  });
  test("an accent changes what a letter is", () => {
    expect(aboutSound("z", { lang: "vi", accent: "Hanoi" }).letters).toBe("d, gi, r");
    expect(aboutSound("j", { lang: "vi", accent: "Saigon" }).letters).toBe("d, gi");
    expect(aboutSound("j", { lang: "vi", accent: "Huế" }).letters).toBe("d, gi");
    expect(aboutSound("z", { lang: "vi", accent: "Huế" }).letters, "no letter is a z there").toBeUndefined();
    expect(aboutSound("v", { lang: "vi", accent: "Saigon" }).how).toMatch(/say a y/);
    expect(aboutSound("v", { lang: "vi", accent: "Huế" }).how).not.toMatch(/say a y/);
    expect(aboutSound("n", { lang: "vi", accent: "Saigon", end: true }).how).toMatch(/only said like this after i and ê/);
    expect(aboutSound("n", { lang: "vi", accent: "Saigon" }).how).not.toMatch(/only/);
  });
  test("which sounds come after the vowel", () => {
    expect(endings(["tɕ", "aː", "w"])).toEqual([false, false, true]);
    expect(endings(["k", "w", "aː"])).toEqual([false, false, false]);
    expect(endings(["v", "iə", "t̚", "n", "aː", "m"])).toEqual([false, false, true, false, false, true]);
    expect(endings([])).toEqual([]);
  });
});

describe("tones", () => {
  test("Vietnamese spells them; foreign words and numbers have none", () => {
    const keys = (text: string) => tonesIn({ text }, "vi", "Hanoi").map((t) => t.key);
    expect(["ma", "mà", "má", "mả", "mã", "mạ"].flatMap(keys)).toEqual(["ngang", "huyền", "sắc", "hỏi", "ngã", "nặng"]);
    expect(keys("Việt Nam")).toEqual(["nặng", "ngang"]);
    expect(keys("“chào”,")).toEqual(["huyền"]);
    expect(keys("2024")).toEqual([]);
    expect(tonesIn({ text: "bonjour" }, "fr")).toEqual([]);
  });
  test("before p, t, c and ch they are short, and Saigon's hỏi and ngã are one", () => {
    expect(tonesIn({ text: "một" }, "vi", "Hanoi")[0].how).toMatch(/without a catch/);
    expect(tonesIn({ text: "mạ" }, "vi", "Hanoi")[0].how).toMatch(/cut it off/);
    const [hỏi, ngã] = ["Saigon", "Hanoi"].map((accent) => ["hỏi", "ngã"].map((key) => tone(key, "vi", { accent })!.curve));
    expect(hỏi[0]).toEqual(hỏi[1]);
    expect(ngã[0]).not.toEqual(ngã[1]);
  });
  test("Huế's are named, and neither drawn nor hummed", () => {
    const about = aboutTones(tonesIn({ text: "phở" }, "vi", "Huế"), { lang: "vi", accent: "Huế" });
    expect(about).toMatchObject({ shown: "hỏi", tone: true, name: "written ả", word: { text: "phở" } });
    expect([about.plays, about.picture, about.pair]).toEqual([undefined, undefined, undefined]);
    expect(aboutTones(tonesIn({ text: "Việt Nam" }, "vi", "Huế"), { lang: "vi", accent: "Huế" }).how, "said once for both").toMatch(/^Huế says.*follow it\.$/);
  });
  test("Mandarin's come with the reading, and an unknown one shows none", () => {
    expect(tonesIn({ text: "你好", tone: { prob: 0.5, expected: "3 3" } }, "zh").map((t) => t.key)).toEqual(["3", "3"]);
    expect(tonesIn({ text: "你好", tone: { prob: 0.5, expected: "3 ?" } }, "zh")).toEqual([]);
    expect(tonesIn({ text: "你好", tone: { prob: 0.5 } }, "zh")).toEqual([]);
  });
  test("a name fits its tile, a curve stays on its scale, and what it's mixed up with is there", () => {
    let seen = 0;
    for (const lang of ["vi", "zh"])
      for (const { name: accent } of accentsOf(lang))
        for (const stopped of [false, true])
          for (const key of ["ngang", "huyền", "sắc", "hỏi", "ngã", "nặng", "1", "2", "3", "4", "5"]) {
            const found = tone(key, lang, { accent, stopped });
            if (!found) continue;
            seen++;
            expect(found.name.length, key).toBeLessThanOrEqual(17);
            expect(found.how).toMatch(/^\S.*\.$/);
            const { curve, not } = found;
            if (not) expect(tone(not, lang, { accent, stopped })).toBeTruthy();
            if (!curve) continue;
            expect([curve.points[0][0], curve.points.at(-1)![0]]).toEqual([0, 1]);
            for (const [i, [at, level]] of curve.points.entries()) {
              expect(level).toBeGreaterThanOrEqual(1);
              expect(level).toBeLessThanOrEqual(5);
              if (i) expect(at).toBeGreaterThan(curve.points[i - 1][0]);
            }
          }
    expect(seen).toBe(6 * 2 * 3 + 5 * 2);
    expect(tone("toString", "vi")).toBeUndefined();
  });
});
