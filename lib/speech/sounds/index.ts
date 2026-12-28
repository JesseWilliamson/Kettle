// Everything a card shows about one speech sound: its sign and name, how to make
// it, what English has near it, what it's mixed up with, and what plays it.
import clips from "./clips.json" with { type: "json" };
import { consonant, type Manner, type Place, vowel } from "./features";
import { type Mark, own, type Parts, partsOf, writtenOf } from "./parts";
import { vietnamese } from "./vietnamese";
import { howTo, said, VOICED } from "./words";
import { formantsOf, type Hum } from "../hum";
import { drawn, type DrawnTone, type Tone, tone } from "../tones";

export type Recording = { file: string; by: string; title: string; licence: string };
const recordings: Record<string, Recording> = clips;
export const recordingOf = (sign: string) => own(recordings, sign);

/** What there is to hear of a sound by itself. */
export type Plays =
  /** Recordings, one after the other. `cut`: only so many seconds of a vowel. */
  | { signs: string[]; cut?: number }
  /** Made from numbers: a tone, or the way from one vowel to another. */
  | { hums: Hum[] }
  /** It can't stand alone, so a word that has it. */
  | { word: string };
/** Where the tongue is, or how the voice runs. */
export type Picture =
  /** Vowels it moves through, and one it's mixed up with. */
  | { vowels: string[]; other?: string }
  | { tones: DrawnTone[] };
export type About = {
  /** Its sign as textbooks write it, or a tone's own name. */
  shown: string;
  /** It's a tone and not a sound. */
  tone?: true;
  /** Short enough for a tile. */
  name: string;
  /** How it is spelled in the language. */
  letters?: string;
  how: string;
  english?: string;
  /** What it is easily mistaken for, and what is different about that. */
  pair?: { shown: string; name: string; why: string; plays?: Plays };
  word?: { text: string; meaning: string };
  /** Nothing: only the word they practise has it. */
  plays?: Plays;
  picture?: Picture;
};
export type Where = {
  lang: string;
  accent?: string;
  /** After the vowel of its syllable. Vietnamese says and spells such sounds in another way. */
  end?: boolean;
};

/** A short vowel is its long one cut off. */
const SHORT_S = 0.2;
/** Languages in which a puff of air makes another sound. */
const PUFFS = new Set(["hi", "ko", "th", "zh"]);
const VIETNAMESE_VOWELS: Record<string, { sign: string; cut?: number }> = { a: { sign: "a", cut: SHORT_S }, "aː": { sign: "a" }, ə: { sign: "ɤ", cut: SHORT_S }, "əː": { sign: "ɤ" } };

export function aboutSound(unit: string, where: Where): About {
  const told = toldOf(unit, where);
  const parts = partsOf(unit);
  const not = told ? told.not : usual(parts, where);
  const vowels = vowelsOf(unit, parts, where);
  return {
    ...calledOf(unit, where),
    letters: told?.letters,
    how: told?.how ?? howOf(parts, where),
    english: told ? told.english : englishOf(parts),
    pair: not && not !== unit ? { ...calledOf(not, where), why: difference(unit, not) } : undefined,
    word: told && { text: told.word[0], meaning: told.word[1] },
    picture: vowels && { vowels, other: not && vowelsOf(not, partsOf(not), where)?.[0] },
  };
}
const toldOf = (unit: string, { lang, accent, end }: Where) => (lang === "vi" ? vietnamese(unit, { accent, end: !!end }) : undefined);
/** Its sign, its name and what plays it: all that its own tile and "Not" need. */
function calledOf(unit: string, where: Where): Pick<About, "shown" | "name" | "plays"> {
  const told = toldOf(unit, where);
  const parts = partsOf(unit);
  return { shown: writtenOf(unit), name: told?.name ?? nameOf(parts, where), plays: playsOf(unit, parts, where) ?? (told && { word: told.word[0] }) };
}
function vowelsOf(unit: string, { base }: Parts, { lang }: Where): string[] | undefined {
  const told = lang === "vi" ? own(VIETNAMESE_VOWELS, unit) : undefined;
  const signs = told ? [told.sign] : base.map((b) => ({ j: "i", w: "u", ɥ: "y" })[base.length > 1 ? b : ""] ?? b);
  return signs.length && signs.every((v) => vowel(v)) ? signs : undefined;
}

/** The tones of one word, as one card. */
export function aboutTones(tones: Tone[], where: Where): About {
  const hums = (all: Tone[]) => (drawn(all) ? { hums: all.map(({ curve }) => ({ curve, vowels: ["a"] })) } : undefined);
  const [first] = tones;
  const single = tones.length === 1;
  const other = single && first.not ? tone(first.not, where.lang, where) : undefined;
  return {
    shown: tones.map((t) => t.key).join(" "),
    tone: true,
    name: tones.map((t) => t.name).join(", "),
    letters: single ? first.letters : undefined,
    // Said once where it's the same for all of them.
    how: tones.every((t) => t.how === first.how) ? first.how : tones.map((t) => t.key + ": " + t.how).join(" "),
    pair: other && { shown: other.key, name: other.name, why: other.name, plays: hums([other]) },
    word: single && first.word ? { text: first.word[0], meaning: first.word[1] } : undefined,
    plays: hums(tones),
    picture: drawn(tones) ? { tones } : undefined,
  };
}

function playsOf(unit: string, { base, marks }: Parts, { lang }: Where): Plays | undefined {
  // A stop that stays closed makes no sound of its own.
  if (marks.includes("shut") || unit === "kp" || unit === "ŋm" || !base.length) return;
  const vowels = lang === "vi" ? own(VIETNAMESE_VOWELS, unit) : undefined;
  if (vowels) return { signs: [vowels.sign], cut: vowels.cut };
  if (base.length > 1 && base.every((b) => formantsOf(b))) return { hums: [{ vowels: base, curve: { seconds: 0.4 + 0.1 * base.length, points: [[0, 3.1], [1, 2.6]] } }] };
  // The plain sound isn't the one with a puff, or through the nose. Playing it would teach the wrong one.
  const other = marks.find((m) => OTHER[m]);
  const signs = other ? base.map((b) => b + OTHER[other]) : base;
  return signs.every(recordingOf) ? { signs } : undefined;
}

/** Marks that make it another sound. The others only say how long it is, or where exactly the tongue is. */
const OTHER: Partial<Record<Mark, string>> = { puff: "ʰ", soft: "ʲ", rounded: "ʷ", throaty: "ˤ", nasal: "\u0303", silent: "\u0325" };

const LONGEST_NAME = 17;
/** Where the parts' names say too much, or too little. */
const NAMES: Record<string, string> = { œɥ: "e to ee, round", ʂʈʂ: "curled sh + ch" };
const has = (marks: Mark[], mark: Mark) => marks.includes(mark);
const shortOf = (sign: string) => said(sign)?.short ?? said(sign)?.name ?? sign;
/** `long` also covers consonants that are held. */
function nameOf({ base, marks }: Parts, { lang }: Where): string {
  if (!base.length) return "a sound";
  if (base.length > 1) {
    const told = own(NAMES, base.join(""));
    if (told) return told;
    const glides = base.every((b) => formantsOf(b));
    // "ay to ee" says more than its two signs.
    const steps = base.map((b) => (b === "j" ? "ee" : b === "w" ? "oo" : glides && b === "ɪ" ? "ee" : glides && b === "ʊ" ? "oo" : shortOf(b)));
    const name = steps.filter((s, i) => s !== steps[i - 1]).join(glides ? " to " : " + ");
    return fits(name) ?? fits(base.join(" + ")) ?? "several sounds";
  }
  const [sign] = base;
  const name = said(sign)?.name ?? sign;
  const short = shortOf(sign);
  if (sign === "rʒ" && has(marks, "silent")) return "r and sh at once";
  const more = (): (string | undefined)[] => {
    if (has(marks, "shut")) return [short + ", kept shut"];
    if (has(marks, "silent")) return [short + ", no voice"];
    if (has(marks, "teeth")) return has(marks, "puff") ? [short + " at teeth, puff"] : has(marks, "long") ? ["held " + short + " at teeth"] : [short + " at the teeth"];
    if (has(marks, "puff")) return [(has(marks, "long") ? "held " : "") + short + " with a puff", short + " + puff"];
    if (has(marks, "throaty")) return ["dark " + short];
    if (has(marks, "nasal")) return [(has(marks, "long") ? "long " : "") + "nasal " + short, "nasal " + short];
    if (has(marks, "soft")) return ["soft " + short];
    if (has(marks, "rounded")) return ["round " + short];
    if (has(marks, "long")) return vowel(sign) ? ["long " + short] : ["held " + short];
    const c = consonant(sign);
    if (PUFFS.has(lang) && c && !c.voiced && (c.manner === "stop" || c.manner === "burst") && sign !== "ʔ") return [short + " without a puff", short + ", no puff"];
    return [];
  };
  return more().map((n) => n && fits(n)).find(Boolean) ?? name;
}
const fits = (name: string) => (name.length <= LONGEST_NAME ? name : undefined);

function howOf({ base, marks }: Parts, { lang }: Where): string {
  if (!base.length) return "";
  if (base.length > 1) {
    if (base.every((b) => formantsOf(b))) return "Glide from " + base.map((b) => ON_THE_WAY[b] ?? "the " + shortOf(b)).join(" to ") + ", in one go.";
    return "First " + base.map(shortOf).join(", then ") + ", without a pause.";
  }
  const [sign] = base;
  const c = consonant(sign);
  const more: string[] = [has(marks, "silent") ? howTo(sign).replace(VOICED, "") : howTo(sign)];
  if (has(marks, "teeth")) more[0] = howTo(sign).replace("on the ridge behind your upper teeth", "against your upper teeth");
  if (has(marks, "puff")) more.push("A puff of air follows it.");
  else if (c && PUFFS.has(lang) && !c.voiced && (c.manner === "stop" || c.manner === "burst") && sign !== "ʔ") more.push("No puff of air after it.");
  if (has(marks, "soft")) more.push("Raise the middle of your tongue at the same time, as if a short y came with it.");
  if (has(marks, "throaty")) more.push("Draw the root of your tongue back at the same time, so that it sounds dark.");
  if (has(marks, "nasal")) more.push("Let some of the air out through your nose.");
  if (has(marks, "shut")) return howTo(sign).replace(/,? (then )?let go.*$/, "") + " and stop there. No puff and no voice after it.";
  if (has(marks, "silent")) more.push("Without your voice.");
  if (has(marks, "long")) more.push(c?.manner === "stop" || c?.manner === "burst" ? "Wait a moment before you let go." : vowel(sign) ? "Hold it longer than the short one." : "Hold it a moment longer.");
  return more.filter(Boolean).join(" ");
}
const ON_THE_WAY: Record<string, string> = {
  i: "the ee of “see”", ɪ: "the i of “sit”", j: "ee", e: "a short ay", ɛ: "the e of “bed”", æ: "the a of “cat”", a: "an open a", ɑ: "the a of “father”", ɐ: "the u of “cup”", ə: "the a of “about”",
  ɔ: "an open aw", o: "a short oh", ʊ: "the oo of “book”", u: "the oo of “rule”", w: "oo", ɯ: "oo with spread lips", y: "ee with round lips", ø: "a short ay with round lips", œ: "the e of “bed” with round lips", ɥ: "ee with round lips",
};
function englishOf({ base, marks }: Parts): string | undefined {
  // With one of these it isn't the English sound any more.
  if (base.length !== 1 || marks.some((m) => m !== "long" && m !== "puff")) return;
  const english = said(base[0])?.english;
  const [sign] = base;
  return marks.includes("puff") ? ({ p: "p in “pin”", t: "t in “top”", k: "k in “key”", tʃ: "ch in “cheap”" }[sign] ?? undefined) : english;
}

/** What people who speak English say instead, where nothing is told by hand. */
function usual({ base, marks }: Parts, { lang }: Where): string | undefined {
  if (base.length !== 1) return;
  const [sign] = base;
  const c = consonant(sign);
  if (has(marks, "shut")) return;
  // Pairs that differ in the mark alone.
  if (marks.some((m) => m !== "long")) return sign;
  if (c && PUFFS.has(lang) && !c.voiced && (c.manner === "stop" || c.manner === "burst") && sign !== "ʔ") return sign + "ʰ";
  return said(sign)?.not;
}

/** What is different about `other`, in a few words. */
export function difference(unit: string, other: string): string {
  const [mine, theirs] = [partsOf(unit), partsOf(other)];
  if (theirs.base.length < mine.base.length) return "without the glide";
  const [a, b] = [mine.base[0], theirs.base[0]];
  if (a === b) {
    for (const [mark, without, added] of MARKED) {
      const [here, there] = [mine, theirs].map((p) => has(p.marks, mark));
      if (here !== there) return here ? without : added;
    }
    return "";
  }
  if (TOLD[a + b]) return TOLD[a + b];
  const [c, d] = [consonant(a), consonant(b)];
  if (c && d) {
    const far = Math.sign(DEPTH.indexOf(d.place) - DEPTH.indexOf(c.place));
    if (c.manner !== d.manner && (!far || c.manner === "gulp" || d.manner !== "stop")) {
      if (c.voiced !== d.voiced && c.manner === "gulp") return "without voice";
      if (MANNERS[d.manner]) return MANNERS[d.manner]!;
    }
    if (far) return d.place === "lips" ? "with the lips" : far > 0 ? "further back in the mouth" : "further forward in the mouth";
    return c.voiced === d.voiced ? "" : d.voiced ? "with voice" : "without voice";
  }
  const [v, w] = [vowel(a), vowel(b)];
  if (v && w) {
    if (v.round !== w.round) return w.round ? "with round lips" : "with spread lips";
    if (Math.abs(v.open - w.open) >= 0.5) return w.open > v.open ? "with the mouth more open" : "with the mouth more closed";
    if (v.back !== w.back) return w.back > v.back ? "with the tongue further back" : "with the tongue further forward";
  }
  return "";
}
const MARKED: [Mark, string, string][] = [
  ["puff", "without the puff of air", "with a puff of air"],
  ["soft", "without the short y", "with a short y in it"],
  ["throaty", "without the dark throat", "with a dark throat"],
  ["nasal", "without the nose", "through the nose too"],
  ["teeth", "with the tongue a little further back", "with the tongue at the teeth"],
  ["silent", "with voice", "without voice"],
  ["long", "cut short", "held longer"],
];
const TOLD: Record<string, string> = {
  ŋmŋ: "with your lips open", kpk: "with your lips open", θs: "with the tongue behind the teeth", ðd: "closed for a moment", ʋv: "with a buzz", tss: "without the t before it", dzz: "without the d before it", rʒʒ: "without rolling",
  "l\u0334l": "with the back of the tongue down", "ɜ˞ɜ": "without the r", jz: "with a buzz", wv: "with a buzz", rz: "with a buzz", fp: "with both lips, closed",
  tɕʈ: "with the tip of your tongue curled back", ʈtɕ: "with the tip of your tongue down", tɕtʃ: "with the lips pushed out and a puff of air", ʕʔ: "closed for a moment",
};
/** From the lips to the throat. */
const DEPTH: Place[] = ["lips", "lip", "teeth", "ridge", "behind", "curled", "front", "palate", "lips and palate", "soft", "lips and soft", "uvula", "throat", "voice"];
const MANNERS: Partial<Record<Manner, string>> = { stop: "closed all the way", nose: "through the nose", hiss: "with a hiss", glide: "without touching", sides: "round the sides of the tongue", burst: "with a hiss after it", roll: "rolled", tap: "with one tap" };

/** Which sounds of a word come after the vowel of their syllable. */
export function endings(units: string[]): boolean[] {
  const vowels = units.map((u) => !!vowel(partsOf(u).base[0] ?? ""));
  return units.map((_, i) => !vowels[i] && vowels.slice(0, i).includes(true) && !vowels[i + 1]);
}
