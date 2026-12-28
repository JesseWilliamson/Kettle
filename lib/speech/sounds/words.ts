// What to call each sound, how to make it, and the English sound beside it, in
// plain words. By hand where the words matter; how the mouth moves is put
// together from features.ts. Vietnamese has its own texts (vietnamese.ts).
import { type Consonant, consonant, type Place, type Vowel, vowel } from "./features";

type Said = {
  /** On its tile, so it has to be short. */
  name: string;
  /** Inside another name, such as "nasal e" or "ay to uh". */
  short?: string;
  /** Where English has it, or something near it. */
  english?: string;
  /** What someone who speaks English easily says instead. */
  not?: string;
};
const SAID: Record<string, Said> = {
  // Consonants
  p: { name: "p", english: "p in “spin”" },
  b: { name: "b", english: "b in “boy”" },
  t: { name: "t", english: "t in “stop”" },
  d: { name: "d", english: "d in “day”" },
  k: { name: "k", english: "k in “sky”" },
  g: { name: "g", english: "g in “go”" },
  q: { name: "k, further back", short: "back k", not: "k" },
  ʔ: { name: "throat catch", english: "the break in “uh-oh”" },
  ʈ: { name: "curled t", english: "near the t of “trend”", not: "t" },
  ɖ: { name: "curled d", english: "near the d of “dream”", not: "d" },
  c: { name: "ky, one sound", short: "ky", english: "near the k of “cute”", not: "k" },
  ɟ: { name: "gy, one sound", short: "gy", english: "near the g of “argue”", not: "g" },
  m: { name: "m", english: "m in “my”" },
  ɱ: { name: "m on the teeth", english: "m in “comfort”", not: "m" },
  n: { name: "n", english: "n in “no”" },
  ɳ: { name: "curled n", english: "near the n of American “corner”", not: "n" },
  ɲ: { name: "ny, one sound", short: "ny", english: "near the ny of “canyon”", not: "n" },
  ŋ: { name: "ng", english: "ng in “singer”", not: "n" },
  ɴ: { name: "ng, further back", not: "ŋ" },
  r: { name: "rolled r", not: "ɹ" },
  ʀ: { name: "throat r, rolled", short: "throat r", not: "ɹ" },
  ʁ: { name: "throat r", not: "ɹ" },
  ɾ: { name: "tapped r", english: "tt in American “better”", not: "ɹ" },
  ɽ: { name: "curled tapped r", english: "near the tt of American “better”", not: "ɾ" },
  ɹ: { name: "r", english: "r in “red”", not: "ɾ" },
  ɻ: { name: "curled r", english: "near the r of American “red”", not: "ɹ" },
  rʒ: { name: "r and zh at once", not: "ʒ" },
  f: { name: "f", english: "f in “fight”" },
  v: { name: "v", english: "v in “very”" },
  ɸ: { name: "f with both lips", not: "f" },
  β: { name: "b, not closed", not: "b" },
  θ: { name: "th in “think”", short: "th", english: "th in “think”", not: "s" },
  ð: { name: "th in “this”", short: "th", english: "th in “this”", not: "d" },
  s: { name: "s", english: "s in “see”" },
  z: { name: "z", english: "z in “zoo”" },
  ʃ: { name: "sh", english: "sh in “shoe”" },
  ʒ: { name: "s in “vision”", short: "zh", english: "s in “vision”", not: "ʃ" },
  ʂ: { name: "curled sh", english: "near the sh of “shrimp”", not: "ʃ" },
  ʐ: { name: "curled zh", english: "near the s of “vision”", not: "ʒ" },
  ɕ: { name: "light sh", english: "near the sh of “sheep”", not: "ʃ" },
  ʑ: { name: "light zh", english: "near the s of “vision”", not: "ʒ" },
  ç: { name: "h in “huge”", short: "hy", english: "h in “huge”", not: "ʃ" },
  x: { name: "k that hisses", english: "ch in Scottish “loch”", not: "k" },
  ɣ: { name: "g, not closed", not: "g" },
  χ: { name: "rough h", english: "near the ch of Scottish “loch”", not: "h" },
  ħ: { name: "throat h", not: "h" },
  ʕ: { name: "tight throat", not: "ʔ" },
  h: { name: "h", english: "h in “high”" },
  ɦ: { name: "h with voice", english: "h in “ahead”", not: "h" },
  ɧ: { name: "sh, far back", not: "ʃ" },
  l: { name: "l", english: "l in “leaf”" },
  "l\u0334": { name: "dark l", english: "l in “full”", not: "l" },
  ɭ: { name: "curled l", english: "near the l of American “world”", not: "l" },
  ʎ: { name: "ly, one sound", short: "ly", english: "near the lli of “million”", not: "l" },
  ʋ: { name: "between v and w", not: "v" },
  w: { name: "w", english: "w in “we”" },
  j: { name: "y", english: "y in “yes”" },
  ɥ: { name: "y, lips round", not: "w" },
  ts: { name: "ts", english: "ts in “cats”", not: "s" },
  dz: { name: "dz", english: "ds in “beds”", not: "z" },
  tʃ: { name: "ch", english: "ch in “cheap”" },
  dʒ: { name: "j", english: "j in “jam”" },
  ʈʂ: { name: "curled ch", english: "near the tr of “true”", not: "tʃ" },
  ɖʐ: { name: "curled j", english: "near the dr of “dream”", not: "dʒ" },
  tɕ: { name: "light ch", english: "near the ch of “cheap”", not: "tʃ" },
  dʑ: { name: "light j", english: "near the j of “jeep”", not: "dʒ" },
  ɓ: { name: "b with a gulp", not: "p" },
  ɗ: { name: "d with a gulp", not: "t" },
  ɠ: { name: "g with a gulp", not: "k" },
  kp: { name: "k and p at once", not: "k" },
  ŋm: { name: "ng and m at once", not: "ŋ" },
  // Vowels
  i: { name: "ee", english: "ee in “see”", not: "ɪ" },
  y: { name: "ee, lips round", short: "round ee", not: "u" },
  ɨ: { name: "ee, further back", short: "back ee", english: "near the second e of “roses”", not: "i" },
  ʉ: { name: "oo, further front", short: "front oo", english: "near the oo of Australian “goose”", not: "u" },
  ɯ: { name: "oo, lips spread", short: "spread oo", not: "u" },
  u: { name: "oo", english: "oo in “rule”", not: "ʊ" },
  ɪ: { name: "i in “sit”", short: "i", english: "i in “sit”", not: "i" },
  ʏ: { name: "i, lips round", short: "round i", not: "ʊ" },
  ʊ: { name: "oo in “book”", short: "short oo", english: "oo in “book”", not: "u" },
  e: { name: "ay, no glide", short: "ay", english: "ay in American “say”, but it stays still", not: "ɛ" },
  ø: { name: "ay, lips round", short: "round ay", not: "e" },
  ɵ: { name: "uh, lips round", short: "round uh", english: "near the oo of British “foot”", not: "ə" },
  ɤ: { name: "oh, lips spread", short: "spread oh", not: "o" },
  o: { name: "oh, no glide", short: "oh", english: "o in American “go”, or aw in British “law”, but it stays still", not: "ɔ" },
  ə: { name: "uh", english: "a in “about”" },
  ɛ: { name: "e in “bed”", short: "e", english: "e in “bed”", not: "e" },
  œ: { name: "e, lips round", short: "round e", not: "ɛ" },
  ɜ: { name: "er, no r", short: "er", english: "ir in British “bird”", not: "ə" },
  "ɜ˞": { name: "er", english: "ir in American “bird”", not: "ɜ" },
  ʌ: { name: "u in “cup”", short: "u", english: "u in “cup”", not: "ɑ" },
  ɔ: { name: "aw", english: "aw in American “law”, or the o of British “lot”", not: "o" },
  æ: { name: "a in “cat”", short: "a", english: "a in “cat”", not: "ɛ" },
  ɐ: { name: "open uh", short: "uh", english: "near the u of “cup”", not: "ə" },
  a: { name: "open a", short: "a", english: "between the a of “cat” and the a of “father”", not: "æ" },
  ɑ: { name: "a in “father”", short: "a", english: "a in “father”", not: "a" },
  ɒ: { name: "a, lips round", short: "round a", english: "near the o of British “hot”", not: "ɑ" },
};
export const said = (sign: string): Said | undefined => (Object.hasOwn(SAID, sign) ? SAID[sign] : undefined);

const TOUCH: Record<Place, string> = {
  lips: "Close your lips",
  lip: "Put your lower lip against your upper teeth",
  teeth: "Put the tip of your tongue against your upper teeth",
  ridge: "Put the tip of your tongue on the ridge behind your upper teeth",
  behind: "Press the front of your tongue just behind the ridge above your teeth",
  curled: "Curl the tip of your tongue up behind the ridge above your teeth",
  front: "Press the flat front of your tongue behind the ridge above your teeth, with your lips spread",
  palate: "Press the middle of your tongue to the roof of your mouth",
  soft: "Lift the back of your tongue to the soft part of the roof of your mouth",
  uvula: "Lift the very back of your tongue, further back than for k",
  throat: "Pull the root of your tongue back and squeeze your throat",
  voice: "Hold your breath in your throat for a moment",
  "lips and palate": "Hold your tongue as for the y of “yes” and round your lips",
  "lips and soft": "Close your lips and lift the back of your tongue as for k, both at once",
};
/** How to make the gap that the air goes through. */
const NEAR: Record<Place, string> = {
  lips: "Bring your lips close together and let the air out between them",
  lip: "Put your lower lip against your upper teeth and blow",
  teeth: "Put the tip of your tongue lightly between your teeth and blow",
  ridge: "Bring the tip of your tongue close to the ridge behind your upper teeth and let the air hiss",
  behind: "Raise the front of your tongue just behind the ridge above your teeth, push your lips out a little and let the air hiss",
  curled: "Curl the tip of your tongue up behind the ridge above your teeth, leave a gap and let the air hiss",
  front: "Raise the flat front of your tongue behind the ridge above your teeth, spread your lips and let the air hiss",
  palate: "Raise the middle of your tongue as for the y of “yes” and let the air hiss",
  soft: "Lift the back of your tongue as for k, but leave a gap that the air goes through",
  uvula: "Lift the very back of your tongue, further back than for k, and leave a gap that the air rasps through",
  throat: "Squeeze your throat, deep down, and breathe out through it",
  voice: "Breathe out with your mouth open",
  "lips and palate": "Hold your tongue as for the y of “yes” and round your lips",
  "lips and soft": "Round your lips and lift the back of your tongue",
};
export const VOICED = " Keep your voice on.";
function howConsonant(sign: string, { place, manner, voiced }: Consonant): string {
  const own = HOW[sign];
  if (own) return own;
  switch (manner) {
    case "stop":
      return TOUCH[place] + ", then let go." + (voiced ? VOICED : "");
    case "nose":
      return TOUCH[place] + " and hum through your nose.";
    case "roll":
      return TOUCH[place] + ", loosely, and blow so that it flutters." + (voiced ? VOICED : "");
    case "tap":
      return TOUCH[place] + " for an instant, and let it spring back.";
    case "burst":
      return TOUCH[place] + ", and let go into a hiss." + (voiced ? VOICED : "");
    case "gulp":
      return TOUCH[place] + ". Start your voice before you let go: your throat drops a little.";
    case "click":
      return TOUCH[place] + " and suck it loose.";
    case "sides":
      return TOUCH[place] + " and let the air out at the sides.";
    case "side hiss":
      return TOUCH[place] + " and let the air hiss out at the sides.";
    default:
      return NEAR[place] + "." + (voiced ? VOICED : "");
  }
}
const HOW: Record<string, string> = {
  ʔ: "Hold your breath in your throat for a moment, then let go, as if you had been interrupted.",
  h: "Just breathe out.",
  ɦ: "An h with your voice on: breathe out and hum at once.",
  j: "Raise the middle of your tongue as for ee and glide on at once.",
  w: "Round your lips as for oo and glide on at once.",
  ɥ: "Say y and round your lips at the same time.",
  ʋ: "Bring your lower lip close to your upper teeth, as for v, but without the buzz.",
  ɹ: "Raise your tongue without touching the roof of your mouth, and round your lips a little.",
  ɻ: "Curl the tip of your tongue back without touching anything. Keep your voice on.",
  r: "Put the tip of your tongue loosely on the ridge behind your upper teeth and blow, so that it flutters two or three times.",
  rʒ: "Roll an r with the tip of your tongue and let it hiss like the s of “vision” at the same time.",
  ʀ: "Say an r as if you were gargling: the back of your tongue makes the uvula flutter.",
  ʁ: "Raise the back of your tongue as if you were gargling very lightly. The tip stays down.",
  "l\u0334": "An l with the back of your tongue raised too, as for oo.",
  ʕ: "Squeeze your throat, deep down, and keep your voice on. It sounds strained.",
  ħ: "A loud whispered h from deep in a tight throat, as if you were fogging a window.",
  ɧ: "Round your lips, raise the back of your tongue and blow, somewhere between sh and a rough h. It differs from region to region.",
  θ: "Put the tip of your tongue lightly between your teeth and blow.",
};
/** For the sounds with a trick to them. The others are told by where the tongue is. */
const TRICK: Record<string, string> = {
  y: "Say ee, keep your tongue where it is, and round your lips.",
  ʏ: "Say the i of “sit”, keep your tongue where it is, and round your lips.",
  ø: "Say ay, keep your tongue where it is, and round your lips.",
  œ: "Say the e of “bed”, keep your tongue where it is, and round your lips.",
  ɯ: "Say oo, keep your tongue where it is, and spread your lips.",
  ɤ: "Say oh, keep your tongue where it is, and spread your lips.",
  ɒ: "Say the a of “father” and round your lips a little.",
  ɨ: "Say ee and draw your tongue back a little. Your lips stay spread.",
  ʉ: "Say oo and push your tongue forward. Your lips stay round.",
  ɵ: "Say uh and round your lips.",
  e: "Between the e of “bed” and the ee of “see”. Keep it still.",
  o: "Round your lips as for oo and open your mouth a little. Keep it still.",
  ə: "Relax everything: mouth half open, tongue in the middle.",
  "ɜ˞": "Bunch your tongue up in the middle of your mouth without touching anything, and hold the r.",
};
function howVowel(sign: string, { open, back, round }: Vowel): string {
  if (TRICK[sign]) return TRICK[sign];
  const mouth = open < 0.5 ? "Your mouth nearly closed" : open < 1.5 ? "Your mouth open a little" : open < 2.5 ? "Your mouth half open" : "Your mouth wide open";
  const tongue = open > 2.6 ? (back < 1.4 ? "your tongue low" : "your tongue low and drawn back") : back < 0.7 ? "your tongue forward" : back < 1.4 ? "your tongue in the middle" : "your tongue drawn back";
  return mouth + ", " + tongue + ", your lips " + (round ? "round" : open < 1.5 && back < 1 ? "spread" : "relaxed") + ".";
}
export function howTo(sign: string): string {
  const c = consonant(sign);
  if (c) return howConsonant(sign, c);
  const v = vowel(sign);
  return v ? howVowel(sign, v) : "";
}
