// What the mouth does for each sign of the phonetic alphabet. The names, the
// advice and the pictures are worked out from this, so that a sound nobody wrote
// about by hand has a card too.
export type Place = "lips" | "lip" | "teeth" | "ridge" | "behind" | "curled" | "front" | "palate" | "soft" | "uvula" | "throat" | "voice" | "lips and palate" | "lips and soft";
/** hiss: air through a gap. burst: a stop that ends in one. gulp: a stop whose air goes in. */
export type Manner = "stop" | "nose" | "roll" | "tap" | "hiss" | "glide" | "sides" | "side hiss" | "burst" | "gulp" | "click";
export type Consonant = { place: Place; manner: Manner; voiced: boolean };
/** open: 0 (as ee) to 3 (as ah). back: 0 (as ee) to 2 (as oo). */
export type Vowel = { open: number; back: number; round: boolean };

/** Without and with voice. "·" stands for a sound this list has no sign for. */
const CONSONANTS: [Manner, Partial<Record<Place, string>>][] = [
  ["stop", { lips: "p b", ridge: "t d", curled: "ʈ ɖ", palate: "c ɟ", soft: "k g", uvula: "q ɢ", throat: "ʡ ·", voice: "ʔ ·" }],
  ["nose", { lips: "· m", lip: "· ɱ", ridge: "· n", curled: "· ɳ", palate: "· ɲ", soft: "· ŋ", uvula: "· ɴ" }],
  ["roll", { lips: "· ʙ", ridge: "· r", uvula: "· ʀ", throat: "ʜ ʢ" }],
  ["tap", { lip: "· ⱱ", ridge: "· ɾ", curled: "· ɽ" }],
  ["hiss", { lips: "ɸ β", lip: "f v", teeth: "θ ð", ridge: "s z", behind: "ʃ ʒ", curled: "ʂ ʐ", front: "ɕ ʑ", palate: "ç ʝ", soft: "x ɣ", uvula: "χ ʁ", throat: "ħ ʕ", voice: "h ɦ" }],
  ["glide", { lip: "· ʋ", ridge: "· ɹ", curled: "· ɻ", palate: "· j", soft: "· ɰ", "lips and palate": "· ɥ", "lips and soft": "ʍ w" }],
  ["sides", { ridge: "· l", curled: "· ɭ", palate: "· ʎ", soft: "· ʟ" }],
  ["side hiss", { ridge: "ɬ ɮ" }],
  ["burst", { ridge: "ts dz", behind: "tʃ dʒ", curled: "ʈʂ ɖʐ", front: "tɕ dʑ" }],
  ["gulp", { lips: "· ɓ", ridge: "· ɗ", curled: "· ᶑ", palate: "· ʄ", soft: "· ɠ", uvula: "· ʛ" }],
  ["click", { lips: "ʘ ·", teeth: "ǀ ·", ridge: "ǃ ·", palate: "ǂ ·", behind: "ǁ ·" }],
  // Two places at once.
  ["stop", { "lips and soft": "kp ·" }],
  ["nose", { "lips and soft": "· ŋm" }],
];
const VOWELS: Record<string, [open: number, back: number, round?: true]> = {
  i: [0, 0], y: [0, 0, true], ɨ: [0, 1], ʉ: [0, 1, true], ɯ: [0, 2], u: [0, 2, true],
  ɪ: [0.5, 0.4], ʏ: [0.5, 0.4, true], ʊ: [0.5, 1.6, true],
  e: [1, 0], ø: [1, 0, true], ɘ: [1, 1], ɵ: [1, 1, true], ɤ: [1, 2], o: [1, 2, true],
  ə: [1.5, 1], ɛ: [2, 0], œ: [2, 0, true], ɜ: [2, 1], "ɜ˞": [2, 1], ɞ: [2, 1, true], ʌ: [2, 2], ɔ: [2, 2, true],
  æ: [2.5, 0], ɐ: [2.5, 1], a: [3, 0], ɶ: [3, 0, true], ɑ: [3, 2], ɒ: [3, 2, true],
};

const consonants = new Map<string, Consonant>();
for (const [manner, places] of CONSONANTS)
  for (const [place, signs] of Object.entries(places) as [Place, string][])
    signs.split(" ").forEach((sign, voiced) => sign !== "·" && consonants.set(sign, { place, manner, voiced: !!voiced }));
// An l with the back of the tongue raised, and the Czech ř: a rolled r that hisses. The
// Swedish ɧ is described in several ways; far back with a hiss is what they share.
consonants.set("l\u0334", { place: "ridge", manner: "sides", voiced: true });
consonants.set("rʒ", { place: "ridge", manner: "roll", voiced: true });
consonants.set("ɧ", { place: "soft", manner: "hiss", voiced: false });
consonants.set("ɺ", { place: "ridge", manner: "tap", voiced: true });

export const consonant = (sign: string): Consonant | undefined => consonants.get(sign);
export const vowel = (sign: string): Vowel | undefined => {
  const found = Object.hasOwn(VOWELS, sign) ? VOWELS[sign] : undefined;
  return found && { open: found[0], back: found[1], round: !!found[2] };
};
/** For tests: every sign there is something to say about. */
export const signs = () => [...consonants.keys(), ...Object.keys(VOWELS)];
