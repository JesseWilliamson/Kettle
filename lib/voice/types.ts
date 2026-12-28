// What the parts of voice agree on: where text comes from (Transcriber) and
// where sound goes (Speaker). Each has one file per service behind it.

import type { Word } from "@/lib/schema/timeline";

/** blocked: not allowed. device: no microphone. busy: another app has it.
 *  taken: it went away while in use. elsewhere: another tab has it.
 *  service: speech to text can't be reached or failed. language: not offered.
 *  down: it was reached and won't do it, such as when its quota is used up.
 *  cut: it failed, but what was said until then is text.
 *  limit: that was all for today. budget: and for this month. long: too long for one go.
 *  unheard: no words in it. quiet: a conversation ended by itself. silence:
 *  dictation did.
 *  away: the phone hid the page. mute: this browser can't read aloud.
 *  voice: the browser reads aloud, as the service won't. */
export type Trouble = "blocked" | "device" | "busy" | "taken" | "elsewhere" | "service" | "down" | "cut" | "language" | "limit" | "budget" | "long" | "unheard" | "quiet" | "silence" | "away" | "mute" | "voice";
export class VoiceTrouble extends Error {
  constructor(readonly code: Trouble, message: string = code) {
    super(message);
  }
}
/** The service won't do it for now, whatever the connection is like. */
export const refuses = (code?: Trouble) => code === "down" || code === "limit" || code === "budget";
/** A limit isn't raised soon: for this long nobody asks again (ms). */
export const SPENT_MS = 60 * 60_000;
export const troubleOf = (e: unknown): Trouble => (e instanceof VoiceTrouble ? e.code : "service");

/** One stretch of speech on its way to becoming text. */
export type Utterance = {
  /** Takes sound: 16 kHz, one channel. Those that hear by themselves ignore it. */
  hear(samples: Float32Array): void;
  /** Says that it is over and gives all its words. When this fails it can be
      asked again, so a service that is given sound keeps it until it is text. */
  finish(): Promise<string>;
  /** When its first words were said, as many as the service has times for. */
  when?(): Word[];
  cancel(): void;
};
/** A service that turns speech into text. */
export type Transcriber = {
  /** It opens the microphone itself, as browsers do. Others are given the sound. */
  ownMic: boolean;
  /** It decides itself when the person has finished, and says so with `turn`.
      For others the page goes by the pause (hearing.ts). */
  turns: boolean;
  /** Speech may begin soon: gets ready what takes a moment and costs nothing. */
  prepare?(): void;
  /** What is ready won't be used: the page closes. */
  drop?(): void;
  start(on: {
    /** It hears now (with a microphone of its own). */
    open?: () => void;
    /** All words so far, where it has them before the end. */
    words?: (text: string) => void;
    /** The person has finished (`turns`). Left out where nobody takes turns. */
    turn?: () => void;
    /** It can't go on. finish() still gives what it has. */
    trouble: (code: Trouble) => void;
  }): Utterance;
};

type Piece = { said: string; lang?: string };
export type Speaker = {
  /** Lets sound play later. Call it in a tap, which phones insist on. */
  unlock(): void;
  /** Reads a sentence, or a phrase of the language `lang`. True once it was read
      to its end, false when stopped; rejects when it can't read at all. `sounds`
      is called when it can be heard: a voice that is made elsewhere takes a moment. */
  say(text: string, sounds?: () => void, lang?: string): Promise<boolean>;
  stop(): void;
  // For voices that are made elsewhere. They read a reply as one piece, so that
  // it sounds like one, and are paid by the letter, so they get little ahead.
  /** A reply is coming: gets ready what takes a moment and costs nothing. `pieces`:
      all of it, where that is known. */
  prepare?(pieces?: Piece[]): void;
  /** What is ready won't be used: the page closes. */
  drop?(): void;
  /** What will be read after the sentence being read now. */
  next?(text: string, lang?: string): void;
  /** All that is known of what will be read later, in its order: the phrases in it
      (`lang`) take longer to make than the sentences. */
  soon?(pieces: Piece[]): void;
  /** That was the whole reply. */
  done?(): void;
};
