// What Pronunciada says about a recording, as a Reading: only what the app
// shows, in the ranges the server accepts.
import type { SentenceScore, WordScore } from "pronunciada";
import type { Reading, SpokenWord } from "@/lib/schema/speech";
import { settle } from "./doubt";
import type { Target } from "./judged";
import { heard } from "./scores";

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;
const chance = (n: unknown) => (typeof n === "number" && n >= 0 ? round(Math.min(1, n), 4) : 0);
/** Something that wasn't said has no time. */
const time = (n: unknown) => (typeof n === "number" && n >= 0 && Number.isFinite(n) ? round(n, 3) : 0);
const span = ({ start, end }: { start: unknown; end: unknown }) => ({ start: time(start), end: Math.max(time(start), time(end)) });

const VIETNAMESE: Record<string, string> = { "̀": "huyền", "́": "sắc", "̉": "hỏi", "̃": "ngã", "̣": "nặng" };
/** The tone a Vietnamese syllable is written with. */
export const vietnameseTone = (syllable: string) => VIETNAMESE[/[̣̀́̉̃]/.exec(syllable.normalize("NFD"))?.[0] ?? ""] ?? "ngang";

/** Only from a model that judges tones: Mandarin's does, the usual one for
    Vietnamese doesn't. */
function toneOf(word: WordScore, lang: string): SpokenWord["tone"] {
  if (typeof word.tone_prob !== "number" || word.tone_prob < 0) return;
  const tones = lang === "vi" ? word.text.split(/[\s-]+/).filter(Boolean).map(vietnameseTone) : (word.syllables ?? []).flatMap((s) => (s.tone_expected ? [String(s.tone_expected)] : []));
  const expected = tones.join(" ").slice(0, 20);
  return { prob: chance(word.tone_prob), ...(expected && { expected }) };
}

export function readingOf(judged: SentenceScore, { seconds, judge, lang }: { seconds: number; judge: string; lang: string }): Reading {
  const score = settle(judged);
  // Notes for programs, such as "no_pron:…", have no spaces after their name.
  const warnings = score.warnings.filter((w) => /^[a-z']+ /i.test(w)).map((w) => w.slice(0, 200));
  return {
    prob: chance(score.prob),
    seconds: round(seconds, 3),
    words: score.words.slice(0, 60).map((w) => {
      const tone = toneOf(w, lang);
      return {
        text: w.text.slice(0, 60),
        prob: chance(w.prob),
        ...span(w),
        ...(w.omitted && { omitted: true }),
        sounds: w.phones.slice(0, 40).map((p) => ({ ipa: p.ipa.slice(0, 16), prob: chance(p.prob), ...span(p) })),
        ...(tone && { tone }),
      };
    }),
    ...(warnings.length && { warnings: warnings.slice(0, 8) }),
    judge: judge.slice(0, 80),
  };
}

type Syllable = { tone?: unknown; phones?: { ipa?: unknown }[] };
/** The words of a phrase that nobody has said yet, with the sounds they should have.
    Words without any, such as a dash, are left out. */
export function unsaid({ words }: Target): SpokenWord[] {
  const nothing = { prob: 0, start: 0, end: 0 };
  return words.flatMap((word) => {
    const syllables = Array.isArray(word.syllables) ? (word.syllables as Syllable[]) : [];
    const sounds = syllables.flatMap((s) => s.phones ?? []).flatMap(({ ipa }) => (typeof ipa === "string" && ipa ? [{ ipa: ipa.slice(0, 16), ...nothing }] : []));
    const expected = syllables.flatMap((s) => (s.tone ? [String(s.tone)] : [])).join(" ").slice(0, 20);
    return sounds.length ? [{ text: word.text, ...nothing, sounds, ...(expected && { tone: { prob: 0, expected } }) }] : [];
  });
}

/** No word goes on longer than this after its last sound was recognized. */
const LINGERS_S = 0.5;
/** Pronunciada says when it recognized a sound, not how long it lasted: the vowel
    of "có" would end after a tenth of it. So a sound lasts until the next one, and
    a word for as long as it is heard, up to the next word. */
export function lasting(reading: Reading, samples: Float32Array): Reading {
  const sound = heard(samples);
  const words = reading.words.map((word, i) => {
    if (word.omitted) return word;
    const next = reading.words.slice(i + 1).find((w) => !w.omitted);
    const most = Math.min(next?.start ?? reading.seconds, word.end + LINGERS_S);
    let { end } = word;
    while (end + 0.02 <= most && sound[Math.floor(end * 50 + 1e-6)]) end = round(end + 0.02, 3);
    const sounds = word.sounds.map((s, j) => ({ ...s, end: Math.max(s.end, word.sounds[j + 1]?.start ?? end) }));
    return { ...word, end, sounds };
  });
  return { ...reading, words };
}
