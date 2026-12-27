/** blocked: not allowed. device: no microphone. busy: another app has it.
 *  taken: it went away while in use. mute: this browser can't read aloud. */
export type Trouble = "blocked" | "device" | "busy" | "taken" | "mute" | "service";
export class VoiceTrouble extends Error {
  constructor(readonly code: Trouble, message: string = code) {
    super(message);
  }
}
export const troubleOf = (e: unknown): Trouble => (e instanceof VoiceTrouble ? e.code : "service");

export type Speaker = {
  /** Lets sound play later. Call it in a tap, which phones insist on. */
  unlock(): void;
  /** True once it was read to its end, false when stopped; rejects when it can't read at all. */
  say(text: string): Promise<boolean>;
  stop(): void;
};
