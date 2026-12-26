// Dictation: record, then put the words in a text box. Nothing is sent.
import type { Mic, MicOptions } from "./mic";
import { type Transcriber, type Trouble, troubleOf, type Utterance } from "./types";

export type DictationPhase = "starting" | "listening" | "writing";
export type VoiceEnvironment = {
  transcriber: Transcriber;
  openMic: (options: MicOptions) => Promise<Mic>;
  /** Whether the page may listen beside a transcriber that opens the microphone itself. */
  shares: boolean;
};

export function createDictation(
  { transcriber, openMic, shares }: VoiceEnvironment,
  on: {
    phase: (phase: DictationPhase) => void;
    /** It has ended, with or without words. `again` tries the same sound once more. */
    over: (end: { text?: string; trouble?: Trouble; again?: () => void }) => void;
  },
) {
  let mic: Mic | undefined;
  let utterance: Utterance | undefined;
  let ended = false;
  let writing = false;
  let wordsAt = 0;
  /** The microphone is opened once, for its level. */
  let measured = !shares;

  function release() {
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
      end({ text, trouble: trouble ?? (text.trim() ? undefined : "unheard") });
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
  const failed = (trouble: Trouble) => void (trouble === "blocked" || trouble === "device" || trouble === "language" ? (utterance?.cancel(), end({ trouble })) : write(trouble));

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
        words: () => void (wordsAt = Date.now()),
        trouble: failed,
      });
      return;
    }
    // What is said while the microphone and the service get ready counts.
    const mine = (utterance = transcriber.start({ words: () => void (wordsAt = Date.now()), trouble: failed }));
    try {
      const opened = await openMic({ calls: false, heard: (samples) => mine.hear(samples), ended: () => failed("taken") });
      if (ended || writing) return opened.close();
      mic = opened;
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
