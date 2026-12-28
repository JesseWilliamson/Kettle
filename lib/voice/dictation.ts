// Dictation: record, then put the words in a text box. Nothing is sent.
import type { Word } from "@/lib/schema/timeline";
import type { Mic, MicOptions } from "./mic";
import { type Transcriber, type Trouble, troubleOf, type Utterance } from "./types";
import { createTimes } from "./when";

export type DictationPhase = "starting" | "listening" | "writing";
export type VoiceEnvironment = {
  transcriber: Transcriber;
  openMic: (options: MicOptions) => Promise<Mic>;
  /** Whether the page may listen beside a transcriber that opens the microphone itself. */
  shares: boolean;
};

/** Without a word for this long it ends: a service is paid by the minute. */
export const SILENCE_MS = 60_000;

export function createDictation(
  { transcriber, openMic, shares }: VoiceEnvironment,
  on: {
    phase: (phase: DictationPhase) => void;
    /** All words so far. They may still change. */
    words?: (text: string) => void;
    /** It has ended, with or without words. `said`: when they were said, where that
        is known. `again` tries the same sound once more. */
    over: (end: { text?: string; said?: Word[]; trouble?: Trouble; again?: () => void }) => void;
  },
) {
  let mic: Mic | undefined;
  let utterance: Utterance | undefined;
  let ended = false;
  let writing = false;
  let wordsAt = 0;
  let silence: ReturnType<typeof setTimeout> | undefined;
  const times = createTimes();
  const heardWords = (text: string) => {
    wordsAt = Date.now();
    times.hear(text);
    watch();
    on.words?.(text);
  };
  /** Browsers look after this themselves. */
  function watch() {
    clearTimeout(silence);
    if (!transcriber.ownMic) silence = setTimeout(() => void write("silence"), SILENCE_MS);
  }
  /** The microphone is opened once, for its level. */
  let measured = !shares;

  function release() {
    clearTimeout(silence);
    mic?.close();
    mic = undefined;
  }
  function end(result: Parameters<typeof on.over>[0]) {
    if (ended) return;
    ended = true;
    release();
    on.over(result);
  }
  async function write(trouble?: Trouble) {
    if (ended || writing) return;
    writing = true;
    release();
    if (!utterance) return end({ trouble });
    on.phase("writing");
    try {
      const text = await utterance.finish();
      // A service that is given the sound may still have managed it.
      if (trouble === "service" && !transcriber.ownMic && text.trim()) trouble = "cut";
      // Without words while they were said, or times from the service, it would be a guess.
      const exact = utterance.when?.();
      const said = wordsAt || exact?.length ? times.of(text, exact) : [];
      end({ text, ...(said.length ? { said } : {}), trouble: trouble ?? (text.trim() ? undefined : "unheard") });
    } catch (e) {
      writing = false;
      if (ended) return;
      const mine = utterance;
      ended = true;
      on.over({
        trouble: troubleOf(e),
        again: () => {
          ended = false;
          utterance = mine;
          void write();
        },
      });
    }
  }
  const listening = () => !ended && !writing && on.phase("listening");
  /** Goes on with what was heard, and says what happened. */
  const failed = (trouble: Trouble) => void (trouble === "blocked" || trouble === "device" || trouble === "language" || trouble === "limit" ? (utterance?.cancel(), end({ trouble })) : write(trouble));

  async function start() {
    on.phase("starting");
    if (transcriber.ownMic) {
      utterance = transcriber.start({
        open() {
          listening();
          // Only once recognition has the microphone, so it never comes second.
          if (measured) return;
          measured = true;
          openMic({ calls: false, ended: () => {} }).then(
            (opened) => (ended || writing ? opened.close() : (mic = opened)),
            () => {},
          );
        },
        words: heardWords,
        trouble: failed,
      });
      return;
    }
    // What is said while the microphone and the service get ready counts.
    const mine = (utterance = transcriber.start({ words: heardWords, trouble: failed }));
    try {
      const opened = await openMic({ calls: false, heard: (samples) => mine.hear(samples), ended: () => failed("taken") });
      if (ended || writing) return opened.close();
      mic = opened;
      watch();
      listening();
    } catch (e) {
      mine.cancel();
      end({ trouble: troubleOf(e) });
    }
  }
  void start();
  return {
    finish: () => void write(),
    cancel() {
      utterance?.cancel();
      end({});
    },
    /** Undefined where it can't be measured. */
    level: () => mic?.level(),
    /** When words last arrived (ms). */
    wordsAt: () => wordsAt,
  };
}
export type Dictation = ReturnType<typeof createDictation>;
