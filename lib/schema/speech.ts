// Speaking practice: a phrase to say, and how one reading of it was judged.
// The recording never leaves the browser; only these numbers do.
import { z } from "zod";

/** A language's code as Pronunciada and ElevenLabs write it, such as "vi" or "fr". */
export const SpeechLanguage = z.string().regex(/^[a-z]{2,3}$/);

/** Words to hear and to say. */
export const Phrase = z.object({
  lang: SpeechLanguage,
  text: z.string().trim().min(1).max(200),
  /** What it means, in the language the chat is in. */
  meaning: z.string().max(300).optional(),
});
export type Phrase = z.infer<typeof Phrase>;

/** The chance, from 0 to 1, that a listener would accept it. */
const Chance = z.number().min(0).max(1);
/** Where it is in the recording, in seconds. */
const span = { start: z.number().min(0), end: z.number().min(0) };

export const Sound = z.object({ ipa: z.string().max(16), prob: Chance, ...span });
export type Sound = z.infer<typeof Sound>;

export const SpokenWord = z.object({
  text: z.string().max(60),
  prob: Chance,
  ...span,
  /** It wasn't said. */
  omitted: z.boolean().optional(),
  sounds: z.array(Sound).max(40),
  /** Only from a model that judges tones. The standard one for Vietnamese doesn't. */
  tone: z.object({ prob: Chance, expected: z.string().max(20).optional() }).optional(),
});
export type SpokenWord = z.infer<typeof SpokenWord>;

/** One reading of a phrase, judged. */
export const Reading = z.object({
  /** The phrase as a whole. */
  prob: Chance,
  /** How long the recording is. */
  seconds: z.number().positive().max(60),
  words: z.array(SpokenWord).min(1).max(60),
  /** What the scorer noticed about the recording. */
  warnings: z.array(z.string().max(200)).max(8).optional(),
  /** What judged it, such as "pronunciada 1.6.0 · vi". */
  judge: z.string().max(80),
});
export type Reading = z.infer<typeof Reading>;

/** A language someone is learning, and how it should sound. */
export const Learning = z.object({
  lang: SpeechLanguage,
  /** Such as "Hanoi". */
  accent: z.string().max(40).optional(),
  /** The voice that says its phrases. */
  voice: z.string().max(40).optional(),
});
export type Learning = z.infer<typeof Learning>;
