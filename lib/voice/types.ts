// What the parts of voice agree on: where text comes from (Transcriber) and
// where sound goes (Speaker). Each has one file per service behind it.

/** blocked: not allowed. device: no microphone. busy: another app has it.
 *  taken: it went away while in use. elsewhere: another tab has it.
 *  service: speech to text can't be reached or failed. language: not offered.
 *  unheard: no words in it. quiet: ended by itself.
 *  away: the phone hid the page. mute: this browser can't read aloud. */
export type Trouble = "blocked" | "device" | "busy" | "taken" | "elsewhere" | "service" | "language" | "unheard" | "quiet" | "away" | "mute";
export class VoiceTrouble extends Error {
  constructor(readonly code: Trouble, message: string = code) {
    super(message);
  }
}
export const troubleOf = (e: unknown): Trouble => (e instanceof VoiceTrouble ? e.code : "service");

/** One stretch of speech on its way to becoming text. */
export type Utterance = {
  /** Takes sound: 16 kHz, one channel. Those that hear by themselves ignore it. */
  hear(samples: Float32Array): void;
  /** Says that it is over and gives all its words. When this fails it can be
      asked again, so a service that is given sound keeps it until it is text. */
  finish(): Promise<string>;
  cancel(): void;
};
/** A service that turns speech into text. */
export type Transcriber = {
  /** It opens the microphone itself, as browsers do. Others are given the sound. */
  ownMic: boolean;
  /** It decides itself when the person has finished, and says so with `turn`.
      For others the page goes by the pause (hearing.ts). */
  turns: boolean;
  start(on: {
    /** It hears now (with a microphone of its own). */
    open?: () => void;
    /** All words so far, where it has them before the end. */
    words?: (text: string) => void;
    /** The person has finished (`turns`). */
    turn?: () => void;
    /** It can't go on. finish() still gives what it has. */
    trouble: (code: Trouble) => void;
  }): Utterance;
};

export type Speaker = {
  /** Lets sound play later. Call it in a tap, which phones insist on. */
  unlock(): void;
  /** Reads a sentence. True once it was read to its end, false when stopped;
      rejects when it can't read at all. */
  say(text: string): Promise<boolean>;
  stop(): void;
};
