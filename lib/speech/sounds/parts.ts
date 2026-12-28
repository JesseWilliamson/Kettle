// Pronunciada writes the sounds of a word the way its model was taught to: "tɕ",
// "ŋm", "t̪ʰ". Here each is taken apart, and written the way textbooks do.
export type Mark = "long" | "puff" | "soft" | "rounded" | "throaty" | "nasal" | "teeth" | "silent" | "shut";
const MARKS: Record<string, Mark> = { ː: "long", ʰ: "puff", ʲ: "soft", ʷ: "rounded", ˤ: "throaty", "\u0303": "nasal", "\u032a": "teeth", "\u0325": "silent", "\u031a": "shut" };
/** Two letters that are one sound. */
const PAIRS = new Set(["ts", "dz", "tʃ", "dʒ", "tɕ", "dʑ", "ʈʂ", "ɖʐ", "kp", "ŋm", "l\u0334", "ɜ˞", "rʒ"]);

/** `base`: the sounds it is made of, nearly always one. */
export type Parts = { base: string[]; marks: Mark[] };

/** What a table holds itself: a reading could name anything, also "constructor". */
export const own = <T>(table: Record<string, T>, key: string): T | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);

/** Letters, and the marks above. What else a reading may hold (ties, stress, slips) says nothing here. */
const COUNTS = /[\p{Ll}\p{Lu}\p{Lo}\u0334˞]/u;

export function partsOf(unit: string): Parts {
  // ç has a letter of its own, which taking accents off would split, and g has two.
  const signs = [...unit.normalize("NFD").replaceAll("c\u0327", "ç").replaceAll("ɡ", "g")].filter((s) => MARKS[s] || COUNTS.test(s));
  const base: string[] = [];
  const marks = new Set<Mark>();
  // The Czech ř without voice.
  if (signs.join("") === "rʃ") return { base: ["rʒ"], marks: ["silent"] };
  for (let i = 0; i < signs.length; i++) {
    const two = signs[i] + (signs[i + 1] ?? "");
    if (MARKS[signs[i]]) marks.add(MARKS[signs[i]]);
    else if (PAIRS.has(two)) base.push(two), i++;
    else base.push(signs[i]);
  }
  // "tt" and "ttʃ" in Japanese, or "ii", are one sound that is held.
  if (base.length === 2 && base[1].startsWith(base[0])) {
    base.shift();
    marks.add("long");
  }
  return { base, marks: [...marks] };
}

const VOWELS = "iyɨʉɯuɪʏʊeøɘɵɤoəɛœɜɞʌɔæɐaɶɑɒ";
/** Also the ones with a mark, such as "ɜ˞". */
export const isVowelSign = (sign: string) => sign !== "" && VOWELS.includes([...sign][0]);

const WRITTEN: Record<string, string> = { "l\u0334": "ɫ", "ɜ˞": "ɝ", rʒ: "r\u031d" };
/** As textbooks write it. Without ties over "tɕ" or "kp": few fonts put them where they belong. */
export function writtenOf(unit: string): string {
  const { base, marks } = partsOf(unit);
  if (!base.length) return unit;
  let shown = unit.normalize("NFD").replaceAll("c\u0327", "ç");
  // What is held is written once: "tt" and "ttʃ".
  if (base.length === 1 && marks.includes("long") && !shown.includes("ː")) shown = shown.slice(1) + "ː";
  if (unit === "rʃ") return "r\u031d\u0325";
  for (const [from, to] of Object.entries(WRITTEN)) shown = shown.replace(from, to);
  // A puff belongs to the sound, and how long it is comes after both.
  return shown.replace("ːʰ", "ʰː").normalize("NFC");
}
