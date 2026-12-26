/** A voice that can read aloud. */
export type VoiceChoice = {
  id: string;
  name: string;
  /** How it sounds, in a few words. */
  about: string;
  /** Whether there is a sample of it to play. */
  sample: boolean;
};
export type VoiceSettings = {
  /** The one that reads, always one of `voices` when there are any. */
  voice: string;
  /** Empty where the browser's own voice reads. */
  voices: VoiceChoice[];
};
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
