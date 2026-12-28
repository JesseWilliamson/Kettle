// The tones of Vietnamese and Mandarin: how each runs, how to say it, and which
// one a word is written with. A curve is what the picture draws and the hum
// follows. Where they come from, and what they were compared with: cloud/SPEECH.md.
import type { SpokenWord } from "@/lib/schema/speech";
import { vietnameseTone } from "./reading";

export type Curve = {
  /** From 0 to 1 through the word, and from 1 (low) to 5 (high). */
  points: readonly (readonly [at: number, level: number])[];
  seconds: number;
  /** Where the voice nearly stops. */
  squeezed?: readonly [from: number, to: number];
  /** It is cut off in the throat. */
  shut?: true;
};
export type Tone = {
  /** Its own name, such as "sắc" or "3". */
  key: string;
  /** How it runs, in a word or two. */
  name: string;
  how: string;
  /** How it's written, on an a. */
  letters?: string;
  word?: [text: string, meaning: string];
  /** The tone it's most easily mixed up with. */
  not?: string;
  /** Not where nobody has checked one. */
  curve?: Curve;
};
export type DrawnTone = Tone & { curve: Curve };
export const drawn = (tones: Tone[]): tones is DrawnTone[] => tones.length > 0 && tones.every((t) => t.curve);
type Drawn = Omit<DrawnTone, "key">;
type Table = Record<string, Omit<Tone, "key">>;

const HANOI: Record<string, Drawn> = {
  ngang: { name: "level", letters: "a", how: "Stay on one level, a little above the middle of your voice. Don’t let it fall at the end.", word: ["ba", "three"], not: "huyền", curve: { seconds: 0.6, points: [[0, 3.2], [1, 3.1]] } },
  huyền: { name: "sinking", letters: "à", how: "Start below the middle of your voice and let it sink. It may get breathy.", word: ["và", "and"], not: "ngang", curve: { seconds: 0.6, points: [[0, 2.4], [0.4, 2.1], [1, 1.2]] } },
  sắc: { name: "rising", letters: "á", how: "Start in the middle of your voice and rise.", word: ["cá", "fish"], not: "ngang", curve: { seconds: 0.6, points: [[0, 2.6], [0.45, 2.7], [0.75, 3.6], [1, 4.6]] } },
  hỏi: { name: "falling", letters: "ả", how: "Let it fall to the bottom. In careful speech it comes back up a little.", word: ["phở", "noodle soup"], not: "huyền", curve: { seconds: 0.55, points: [[0, 2.8], [0.5, 1.8], [1, 1.1]] } },
  ngã: { name: "broken, rising", letters: "ã", how: "Rise with a catch in your throat on the way, as in “uh-oh”, and end high.", word: ["ngã", "to fall"], not: "sắc", curve: { seconds: 0.6, points: [[0, 3.3], [0.35, 3], [0.55, 3.8], [1, 5]], squeezed: [0.28, 0.52] } },
  nặng: { name: "short, cut off", letters: "ạ", how: "Start below the middle of your voice, drop, and cut it off in your throat. It’s the shortest one.", word: ["mẹ", "mother"], not: "huyền", curve: { seconds: 0.33, points: [[0, 2.7], [0.5, 2.3], [1, 1.5]], shut: true } },
};
const DIPS: Drawn = { name: "dips and rises", letters: "ả", how: "Dip, then rise past where you began.", word: ["phở", "noodle soup"], not: "sắc", curve: { seconds: 0.65, points: [[0, 3], [0.45, 1.8], [1, 3.8]] } };
const SAIGON: Record<string, Drawn> = {
  ngang: { ...HANOI.ngang, name: "level, high", how: "Stay on one level, rather high in your voice. Don’t let it fall at the end.", curve: { seconds: 0.6, points: [[0, 4], [1, 3.9]] } },
  huyền: { ...HANOI.huyền, name: "falling", how: "Start in the middle of your voice and let it fall.", curve: { seconds: 0.6, points: [[0, 2.9], [0.5, 2], [1, 1.5]] } },
  sắc: { ...HANOI.sắc, name: "rising, high", how: "Start high and rise higher.", curve: { seconds: 0.6, points: [[0, 3.8], [0.4, 4], [1, 5]] } },
  hỏi: { ...DIPS, how: DIPS.how + " In Saigon ngã sounds the same." },
  ngã: { ...DIPS, letters: "ã", how: DIPS.how + " In Saigon hỏi sounds the same.", word: ["sữa", "milk"] },
  nặng: { ...HANOI.nặng, name: "low, dips", how: "Stay low: dip to the bottom of your voice and come up a little.", curve: { seconds: 0.6, points: [[0, 2.2], [0.5, 1], [1, 1.9]] } },
};
/** Before p, t, c and ch a syllable is short, and only these two tones occur. */
const HANOI_STOPPED: Table = {
  sắc: { ...HANOI.sắc, how: "Rise quickly. Before p, t, c and ch it’s short, and starts higher.", word: ["khác", "different"], curve: { seconds: 0.32, points: [[0, 3.2], [0.4, 3.6], [1, 4.7]] } },
  nặng: { ...HANOI.nặng, name: "short, falling", how: "Start below the middle of your voice and drop. Before p, t, c and ch it’s short, without a catch.", word: ["một", "one"], curve: { seconds: 0.32, points: [[0, 2.6], [0.5, 2.1], [1, 1.5]] } },
};
const SAIGON_STOPPED: Table = {
  sắc: { ...SAIGON.sắc, name: "short, high", how: "Start high and stay there. Before p, t, c and ch it’s short.", word: ["khác", "different"], curve: { seconds: 0.32, points: [[0, 4], [1, 4.5]] } },
  nặng: { ...SAIGON.nặng, name: "short, low", how: "Start low and drop a little. Before p, t, c and ch it’s short.", word: ["một", "one"], curve: { seconds: 0.36, points: [[0, 2.7], [0.6, 2], [1, 2.1]] } },
};
/** Huế's run in another way than both, and what is published about them doesn't agree.
    So none is drawn or hummed: a wrong one would be worse than none. */
const HUE: Table = Object.fromEntries(
  Object.entries(HANOI).map(([key, { letters, word }]) => [
    key,
    { name: "written " + letters, word, how: "Huế says its tones in its own way, not like Hanoi or Saigon, and hỏi and ngã sound the same there. Listen to the voice and follow it." },
  ]),
);
/** As every textbook draws them: 55, 35, 214, 51, and the light one without a height of its own. */
const MANDARIN: Table = {
  1: { name: "high, level", letters: "ā", how: "Stay high in your voice, on one level.", word: ["妈", "mother"], not: "4", curve: { seconds: 0.6, points: [[0, 5], [1, 5]] } },
  2: { name: "rising", letters: "á", how: "Rise from the middle of your voice to the top, as when you ask “what?”.", word: ["麻", "hemp"], not: "3", curve: { seconds: 0.6, points: [[0, 3], [0.3, 3.1], [1, 5]] } },
  3: { name: "low, dips", letters: "ǎ", how: "Go down to the bottom of your voice. Only at the end of a phrase does it come back up.", word: ["马", "horse"], not: "2", curve: { seconds: 0.7, points: [[0, 2.2], [0.45, 1], [1, 3.6]] } },
  4: { name: "falling", letters: "à", how: "Fall fast from the top to the bottom, as when you say “stop!”.", word: ["骂", "to scold"], not: "1", curve: { seconds: 0.45, points: [[0, 5], [1, 1]] } },
  5: { name: "light", letters: "a", how: "Short and light. Its height follows from the tone before it.", curve: { seconds: 0.25, points: [[0, 2.8], [1, 2.2]] } },
};

const STOPPED = /(p|t|c|ch)$/;
function tonesOf(lang: string, accent?: string, stopped?: boolean): Table {
  if (lang === "zh") return MANDARIN;
  if (lang !== "vi") return {};
  if (accent === "Huế") return HUE;
  const south = accent === "Saigon";
  return stopped ? { ...(south ? SAIGON : HANOI), ...(south ? SAIGON_STOPPED : HANOI_STOPPED) } : south ? SAIGON : HANOI;
}
export function tone(key: string, lang: string, { accent, stopped }: { accent?: string; stopped?: boolean } = {}): Tone | undefined {
  const table = tonesOf(lang, accent, stopped);
  return Object.hasOwn(table, key) ? { key, ...table[key] } : undefined;
}
/** The tones of a word, one for each syllable. Vietnamese spells them; Mandarin's
    come with the reading. Empty where they can't be known. */
export function tonesIn(word: Pick<SpokenWord, "text" | "tone">, lang: string, accent?: string): Tone[] {
  if (lang === "vi") {
    return word.text
      .split(/[\s-]+/)
      .map((s) => s.replace(/[^\p{L}\p{M}]/gu, ""))
      .filter(Boolean)
      .flatMap((s) => {
        const bare = s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
        // Foreign words and numbers have no tone to read off.
        return /[aeiouy]/.test(bare) ? (tone(vietnameseTone(s), lang, { accent, stopped: STOPPED.test(bare) }) ?? []) : [];
      });
  }
  const found = (word.tone?.expected ?? "").split(" ").map((key) => tone(key, lang));
  return found.every((t) => t !== undefined) ? found : [];
}

/** The tones of one word as one curve, each as long as it lasts. */
export function joined(tones: DrawnTone[]): Curve {
  const seconds = tones.reduce((sum, t) => sum + t.curve.seconds, 0);
  let before = 0;
  const points = tones.flatMap(({ curve }, i) => {
    const from = before / seconds;
    before += curve.seconds;
    // Two tones meet at one moment, so the next one starts just after it.
    return curve.points.map(([at, level]) => [from + ((at || (i ? 0.02 : 0)) * curve.seconds) / seconds, level] as const);
  });
  return { points, seconds };
}
