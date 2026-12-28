import { z } from "zod";
import type { Learning } from "./speech";

/** A voice that can read aloud. */
export type VoiceChoice = {
  id: string;
  name: string;
  /** How it sounds, in a few words. */
  about: string;
  /** Whether there is a sample of it to play. */
  sample: boolean;
};
/** One in the account at ElevenLabs. `removable`: it can be taken out of it here.
    `languages`: the codes of those being learnt whose phrases it says. */
export type OwnVoice = VoiceChoice & { removable: boolean; languages?: string[] };
export type VoiceSettings = {
  /** The one that reads, always one of `voices` when there are any. */
  voice: string;
  /** Empty where the browser's own voice reads. */
  voices: OwnVoice[];
};

/** Languages of ElevenLabs' library, in its codes: those with many voices, and all
    that can be learnt here. */
export const voiceLanguages = "en ar bg ca cs da de el es fi fil fr he hi hr hu id it ja ko ms nl no pl pt ro ru sk sv sw ta th tr uk vi zh".split(" ");
/** ElevenLabs' code for a language that can be learnt here. */
export const voiceLanguage = (lang: string) => (lang === "nb" ? "no" : lang);
const names = new Intl.DisplayNames("en", { type: "language", fallback: "code" });
export function languageName(code: string) {
  try {
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}
/** What ElevenLabs' library is searched for, in its own values. "" is any. */
export const LibraryQuery = z.object({
  search: z.string().trim().max(100).default(""),
  language: z.string().refine((code) => !code || voiceLanguages.includes(code)).default("en"),
  accent: z.string().regex(/^[\p{L}\p{M} '-]{0,40}$/u).default(""),
  gender: z.enum(["", "female", "male", "neutral"]).default(""),
  age: z.enum(["", "young", "middle_aged", "old"]).default(""),
  use: z.enum(["", "conversational", "narrative_story", "informative_educational", "social_media", "characters_animation", "entertainment_tv", "advertisement"]).default(""),
  /** The most used first, or the newest. */
  sort: z.enum(["used", "newest"]).default("used"),
  page: z.number().int().min(0).max(5_000).default(0),
});
export type LibraryQuery = z.infer<typeof LibraryQuery>;
export type Accent = { accent: string; name: string };
export type LibraryPage = {
  voices: VoiceChoice[];
  /** How many there are on all pages, about. */
  total: number;
  more: boolean;
  /** Those of the language, to filter by. */
  accents: Accent[];
};
/** One language being learnt, changed or dropped. What `set` leaves out stays as it
    was, only the voice goes when the accent changes; an empty `goal` takes it away.
    A voice of ElevenLabs' library is added to the account there first. The words of
    a language that is dropped are kept. */
export type LearningChange = { set: Learning } | { drop: string };
/** Opens one connection to the speech service. */
export type VoicePass = {
  token: string;
  /** What the server knows it by. */
  id: string;
  /** For reading: the voice, and the one to try when that won't. */
  voice?: string;
  spare?: string;
  /** For hearing: words that may well be said in this chat. */
  terms?: string[];
};
/** What was used of a pass: seconds of sound sent, or characters read. */
export type VoiceUsed = { id: string; amount: number };
