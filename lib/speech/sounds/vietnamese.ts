// The sounds of Vietnamese by hand, as Hanoi, Saigon and Huế make them. What each
// statement rests on is in cloud/SPEECH.md; "not" is our own judgement of what
// somebody who speaks English says instead. Pronunciada writes ơ as "əː", â as
// "ə", a as "aː" and ă as "a".
import { own } from "./parts";

export type Told = {
  /** How it is spelled. */
  letters: string;
  name: string;
  how: string;
  english?: string;
  /** Easily mistaken for it: another sound. */
  not?: string;
  word: [text: string, meaning: string];
};
type Table = Record<string, Told>;

/** At the start of a syllable. */
const START: Table = {
  ɓ: { letters: "b", name: "b with a gulp", how: "Close your lips and start your voice before they open. Your throat drops a little.", english: "b in “bee”, with the voice on from the start", not: "p", word: ["ba", "three"] },
  ɗ: { letters: "đ", name: "d with a gulp", how: "Put the tip of your tongue on the ridge behind your upper teeth. Start your voice before you let go.", english: "d in “day”, with the voice on from the start", not: "t", word: ["đi", "to go"] },
  t: { letters: "t", name: "t without a puff", how: "Put the tip of your tongue against your upper teeth. Let go without a puff of air.", english: "t in “stop”", not: "tʰ", word: ["tay", "hand"] },
  tʰ: { letters: "th", name: "t with a puff", how: "The same t, with a puff of air after it. It isn’t the th of “think”.", english: "t in “top”", not: "t", word: ["thư", "letter (mail)"] },
  k: { letters: "c, k, q", name: "k without a puff", how: "Lift the back of your tongue to the soft part of the roof of your mouth. Let go without a puff.", english: "k in “sky”", not: "x", word: ["cá", "fish"] },
  x: { letters: "kh", name: "k that hisses", how: "Lift the back of your tongue as for k, but leave a gap, so that the air hisses.", english: "ch in Scottish “loch”", not: "k", word: ["khô", "dry"] },
  ɣ: { letters: "g, gh", name: "g, not closed", how: "Lift the back of your tongue as for g, but leave a gap and keep your voice on.", not: "g", word: ["gà", "chicken"] },
  f: { letters: "ph", name: "f", how: "Put your lower lip against your upper teeth and blow.", english: "f in “fight”", not: "p", word: ["phở", "noodle soup"] },
  v: { letters: "v", name: "v", how: "As f, with your voice on.", english: "v in “very”", not: "w", word: ["và", "and"] },
  j: { letters: "i, y", name: "y", how: "Raise the middle of your tongue as for ee and glide on at once.", english: "y in “yes”", not: "z", word: ["hai", "two"] },
  h: { letters: "h", name: "h", how: "Just breathe out.", english: "h in “high”", not: "x", word: ["hai", "two"] },
  m: { letters: "m", name: "m", how: "Close your lips and hum through your nose.", english: "m in “my”", not: "n", word: ["mẹ", "mother"] },
  n: { letters: "n", name: "n", how: "Put the tip of your tongue on the ridge behind your upper teeth and hum through your nose.", english: "n in “no”", not: "l", word: ["nói", "to speak"] },
  ɲ: { letters: "nh", name: "ny, one sound", how: "Press the middle of your tongue to the roof of your mouth and hum through your nose.", english: "near the ny of “canyon”", not: "n", word: ["nhà", "house"] },
  ŋ: { letters: "ng, ngh", name: "ng", how: "Lift the back of your tongue and hum through your nose. No g after it.", english: "ng in “singer”, at the start of a word", not: "n", word: ["ngủ", "to sleep"] },
  l: { letters: "l", name: "l", how: "Put the tip of your tongue on the ridge behind your upper teeth and let the air out at the sides.", english: "l in “leaf”", not: "n", word: ["lá", "leaf"] },
  w: { letters: "o, u", name: "w", how: "Round your lips while you say the consonant before it.", english: "w in “quick”", not: "v", word: ["hoa", "flower"] },
};
const HANOI_START: Table = {
  tɕ: { letters: "ch, tr", name: "light ch", how: "Press the flat front of your tongue behind the ridge above your teeth, lips spread, and let go with a short hiss. No puff.", english: "near the ch of “cheap”", not: "tʃ", word: ["cho", "to give"] },
  s: { letters: "x, s", name: "s", how: "Bring the tip of your tongue close to the ridge behind your upper teeth and let the air hiss.", english: "s in “see”", not: "z", word: ["xe", "vehicle"] },
  z: { letters: "d, gi, r", name: "z", how: "As s, with your voice on. The letter d is a z here: it’s đ that is a d.", english: "z in “zoo”", not: "j", word: ["da", "skin"] },
};
/** What Huế and Saigon share. */
const SOUTH_START: Table = {
  tɕ: { letters: "ch", name: "light ch", how: "Press the flat front of your tongue behind the ridge above your teeth, lips spread, and let go with hardly any hiss. No puff.", english: "near the ch of “cheap”", not: "ʈ", word: ["cho", "to give"] },
  ʈ: { letters: "tr", name: "curled t", how: "Curl the tip of your tongue up behind the ridge above your teeth. Let go without a puff.", english: "near the t of “trend”", not: "tɕ", word: ["trà", "tea"] },
  s: { letters: "x", name: "s", how: "Bring the tip of your tongue close to the ridge behind your upper teeth and let the air hiss.", english: "s in “see”", not: "ʂ", word: ["xe", "vehicle"] },
  ʂ: { letters: "s", name: "curled sh", how: "Curl the tip of your tongue up a little and say sh.", english: "near the sh of “show”", not: "s", word: ["sao", "star"] },
  j: { letters: "d, gi", name: "y", how: "Raise the middle of your tongue as for ee and glide on at once.", english: "y in “yes”", not: "z", word: ["da", "skin"] },
  r: { letters: "r", name: "r", how: "It differs from speaker to speaker: tapped, rolled, or close to an English r.", english: "r in “red”", not: "z", word: ["ra", "to go out"] },
};
const SAIGON_START: Table = {
  ...SOUTH_START,
  ʈ: { ...SOUTH_START.ʈ, how: SOUTH_START.ʈ.how + " Many people in the city say it like ch." },
  ʂ: { ...SOUTH_START.ʂ, how: SOUTH_START.ʂ.how + " Many people in the city say a plain s." },
  k: { ...START.k, how: START.k.how + " In qu many people leave it out, so that quá sounds like “wa”. The score expects it." },
  w: { ...START.w, how: "Round your lips as for oo and glide on at once. After h and in qu it’s mostly all you hear: hoa sounds like “wa”.", english: "w in “we”" },
  x: { ...START.x, how: "Lift the back of your tongue as for k, but leave a gap, so that the air hisses. Many people say a k with a strong puff, which counts too." },
  v: { ...START.v, how: "As f, with your voice on. Many people say a y in everyday speech, but the score expects a v.", not: "j" },
  h: { ...START.h, how: "Just breathe out. Before a w sound it’s mostly silent, so that hoa sounds like “wa”." },
};

/** After the vowel. */
const END: Table = {
  "p̚": { letters: "p", name: "p, kept shut", how: "Close your lips and stop there. No puff and no voice after it.", english: "p in “cup”, with the lips kept shut", not: "t̚", word: ["lớp", "class"] },
  "t̚": { letters: "t", name: "t, kept shut", how: "Close with the tip of your tongue and stop there, not in your throat.", english: "t in “hit”, not let go", not: "k̚", word: ["một", "one"] },
  "k̚": { letters: "c, ch", name: "k, kept shut", how: "Close with the back of your tongue and stop there. When it’s written ch, it’s further forward.", english: "k in “pick”, not let go", not: "t̚", word: ["khác", "different"] },
  kp: { letters: "c", name: "k and p at once", how: "Close the back of your tongue and your lips at the same time, and stop there. Your cheeks may puff out.", english: "ck and p of “backpack”, at once", not: "k̚", word: ["học", "to learn"] },
  ŋm: { letters: "ng", name: "ng and m at once", how: "Hum an ng and close your lips at the same time.", english: "ng and m of “ringmaster”, at once", not: "ŋ", word: ["không", "not"] },
  m: { ...START.m, word: ["tám", "eight"] },
  n: { ...START.n, english: "n in “pen”", not: "ŋ", word: ["bốn", "four"] },
  ŋ: { letters: "ng, nh", name: "ng", how: "Lift the back of your tongue and hum through your nose. When it’s written nh, it’s further forward.", english: "ng in “long”, with no g after it", not: "n", word: ["sáng", "morning"] },
  j: { ...START.j, how: "Glide from the vowel towards ee.", english: "y in “boy”", not: undefined },
  w: { letters: "o, u", name: "w", how: "Glide from the vowel towards oo and round your lips.", english: "w in “how”", word: ["sao", "star"] },
};
/** After most vowels both turn n and t into ng and k. */
const SOUTH_END: Table = {
  "t̚": { letters: "ch, t", name: "t, kept shut", how: "Close with the tip of your tongue and stop there, not in your throat. A t is only said like this after i and ê, not after iê.", english: "t in “hit”, not let go", not: "k̚", word: ["sách", "book"] },
  "k̚": { letters: "c, t", name: "k, kept shut", how: "Close with the back of your tongue and stop there. After most vowels a t is said like this too.", english: "k in “pick”, not let go", not: "t̚", word: ["khác", "different"] },
  n: { ...START.n, letters: "nh, n", how: "Put the tip of your tongue on the ridge behind your upper teeth and hum through your nose. An n is only said like this after i and ê, not after iê.", english: "n in “pen”", not: "ŋ", word: ["xanh", "green or blue"] },
  ŋ: { letters: "ng, n", name: "ng", how: "Lift the back of your tongue and hum through your nose. After most vowels an n is said like this too.", english: "ng in “long”, with no g after it", not: "n", word: ["ăn", "to eat"] },
};

const VOWELS: Table = {
  "aː": { letters: "a", name: "long a", how: "Open your mouth wide, with your tongue flat.", english: "a in “father”, a little further forward", not: "a", word: ["ba", "three"] },
  a: { letters: "ă, a", name: "short a", how: "The same a, cut short. It’s written a before y, u, nh and ch. Before nh and ch it glides a little towards ee: anh.", english: "u in British “cut”", not: "aː", word: ["năm", "five"] },
  ə: { letters: "â", name: "short uh", how: "As ơ, cut short.", english: "near the a of “about”", not: "a", word: ["cân", "to weigh"] },
  "əː": { letters: "ơ", name: "oh, lips spread", how: "Say ô and spread your lips without moving your tongue.", english: "near the ir of British “bird”", not: "o", word: ["bơ", "butter"] },
  ɯ: { letters: "ư", name: "oo, lips spread", how: "Say oo and spread your lips without moving your tongue.", not: "u", word: ["thư", "letter (mail)"] },
  i: { letters: "i, y", name: "ee", how: "Spread your lips, with your tongue high and forward.", english: "ee in “see”", not: "ɪ", word: ["đi", "to go"] },
  e: { letters: "ê", name: "ay, no glide", how: "Between the e of “bed” and the ee of “see”. Keep it still.", english: "ay in American “say”, but it stays still", not: "ɛ", word: ["về", "to go back"] },
  ɛ: { letters: "e", name: "e in “bed”", how: "Your mouth more open than for ê.", english: "e in “bed”", not: "e", word: ["xe", "vehicle"] },
  u: { letters: "u", name: "oo", how: "Round your lips, with your tongue high at the back.", english: "oo in “rule”", not: "ɯ", word: ["thu", "autumn"] },
  o: { letters: "ô", name: "oh, no glide", how: "Round your lips as for oo and open your mouth a little. Keep it still. Before ng and c it’s short and glides from uh to oo: không.", english: "o in American “go”, or aw in British “law”, but it stays still", not: "ɔ", word: ["một", "one"] },
  ɔ: { letters: "o", name: "aw", how: "Round your lips, with your mouth more open than for ô. Before ng and c it’s like the ow of “how”, cut short: học.", english: "aw in American “law”, or the o of British “lot”, held longer", not: "o", word: ["đó", "there"] },
  iə: { letters: "iê, ia, yê; ươ in rượu", name: "ee to uh", how: "Glide from ee to the a of “about”, in one go.", english: "near the eu of “museum”, in one beat", not: "i", word: ["biết", "to know"] },
  uə: { letters: "uô, ua", name: "oo to uh", how: "Glide from oo to the a of “about”, in one go.", english: "near the ue of “fluent”, in one beat", not: "u", word: ["mua", "to buy"] },
  ɯə: { letters: "ươ, ưa", name: "ư to uh", how: "Glide from ư to the a of “about”, in one go.", not: "uə", word: ["nước", "water"] },
};
/** At the end of a word ee and oo, and for many ay and oh too, glide there. Several change before certain sounds. */
const SAIGON_VOWELS: Table = {
  i: { ...VOWELS.i, how: "Spread your lips, with your tongue high and forward. At the end of a word it glides in from a little lower. Before n, nh, t and ch it moves back towards ư: xin." },
  u: { ...VOWELS.u, how: "Round your lips, with your tongue high at the back. At the end of a word it glides in from a little lower." },
  e: { ...VOWELS.e, name: "ay", how: "Between the e of “bed” and the ee of “see”. At the end of a word many people let it glide to ee. Before n, nh, t and ch it sounds like ơ: tên.", english: "ay in American “say”" },
  o: { ...VOWELS.o, name: "oh", how: "Round your lips as for oo and open your mouth a little. At the end of a word many people let it glide to oo. Before ng and c it’s short and glides from uh to oo: không.", english: "o in American “go”" },
  a: { ...VOWELS.a, how: "The same a, cut short. It’s written a before nh and ch too. Before y and u many people say it long: tay." },
  iə: { ...VOWELS.iə, letters: "iê, ia, yê", how: VOWELS.iə.how + " Before u, m and p many people say only the ee: nhiều." },
  uə: { ...VOWELS.uə, how: VOWELS.uə.how + " Before i many people say only the oo: tuổi." },
  ɯə: { ...VOWELS.ɯə, how: VOWELS.ɯə.how + " Before i many people say only the ư: mười." },
};

/** Huế, as Wiktionary's lines for it have it: nobody else has checked these yet. */
const HUE_START: Table = {
  ...SOUTH_START,
  tɕ: { ...HANOI_START.tɕ, letters: "ch" },
  x: SAIGON_START.x,
};
const HUE_END: Table = {
  ...SOUTH_END,
  n: { ...SOUTH_END.n, letters: "n, nh", how: SOUTH_END.n.how + " After a, nh is ny: anh.", word: ["tên", "name"] },
};
const HUE_VOWELS: Table = {
  i: { ...VOWELS.i, how: "Spread your lips, with your tongue high and forward. At the end of a word it glides in from a little lower. Before nh and ch it moves back towards ư: mình." },
  u: SAIGON_VOWELS.u,
  o: SAIGON_VOWELS.o,
  e: { ...SAIGON_VOWELS.e, how: "Between the e of “bed” and the ee of “see”. At the end of a word many people let it glide to ee." },
  a: { ...VOWELS.a, how: "The same a, cut short. It’s written a before y, u and ch too. Before nh it’s nearly the e of “bed”: anh." },
  iə: { ...VOWELS.iə, letters: "iê, ia, yê", how: VOWELS.iə.how + " Before u many people say only the ee: nhiều." },
  uə: SAIGON_VOWELS.uə,
  ɯə: SAIGON_VOWELS.ɯə,
};

/** From the nearest to what they all share. */
const TABLES: Record<string, { start: Table[]; end: Table[] }> = {
  Hanoi: { start: [HANOI_START, START, VOWELS], end: [END, VOWELS, START] },
  Saigon: { start: [SAIGON_START, SAIGON_VOWELS, START, VOWELS], end: [SOUTH_END, SAIGON_VOWELS, END, VOWELS, START] },
  Huế: { start: [HUE_START, HUE_VOWELS, START, VOWELS], end: [HUE_END, HUE_VOWELS, END, VOWELS, START] },
};
/** `end`: after the vowel of its syllable. */
export function vietnamese(unit: string, { accent = "Hanoi", end }: { accent?: string; end: boolean }): Told | undefined {
  const tables = (own(TABLES, accent) ?? TABLES.Hanoi)[end ? "end" : "start"];
  return own(tables.find((t) => own(t, unit)) ?? {}, unit);
}
