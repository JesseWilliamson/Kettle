// Speech to text by the browser itself (Web Speech API). The browser opens the microphone and, in most of them, sends the
// sound to its maker.
import type { Transcriber, Trouble } from "./types";

// The parts of SpeechRecognition used here (TypeScript's DOM types lack it).
type ResultList = {
  readonly length: number;
  [index: number]: { readonly isFinal: boolean; [index: number]: { transcript: string } };
};
export interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: { results: ResultList }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

/** How long the last words may take after it is told to stop. */
const SETTLE_MS = 1_500;
/** Failures in a row before giving up. */
const GIVE_UP = 5;

export function browserTranscriber({
  Recognition,
  phrases = false,
}: {
  Recognition: new () => Recognition;
  /** Chrome on Android repeats earlier words in continuous mode, so there each
   *  phrase is a run of its own. */
  phrases?: boolean;
}): Transcriber {
  // Browsers run one recognition at a time, so a new one waits for the last to
  // let go of the microphone.
  let closing: Promise<void> | undefined;
  function abandon(rec: Recognition) {
    rec.onstart = rec.onresult = rec.onerror = null;
    const closed: Promise<void> = new Promise<void>((resolve) => {
      rec.onend = resolve;
      setTimeout(resolve, 600);
    }).then(() => {
      rec.onend = null;
      if (closing === closed) closing = undefined;
    });
    closing = closed;
    try {
      rec.abort();
    } catch {}
  }

  return {
    ownMic: true,
    turns: false,
    start({ open, words, trouble }) {
      /** Words of the runs before this one. */
      let settled = "";
      let current = "";
      let rec: Recognition | undefined;
      let over = false;
      let failures = 0;
      let retry = 0;
      let finished: (() => void) | undefined;
      const all = () => (settled + " " + current).replace(/\s+/g, " ").trim();
      const settle = () => {
        settled = all();
        current = "";
      };
      function stop() {
        over = true;
        clearTimeout(retry);
        settle();
        if (rec) abandon(rec);
        rec = undefined;
        finished?.();
      }
      function fail(code: Trouble) {
        stop();
        trouble(code);
      }
      function again() {
        if (++failures >= GIVE_UP) return fail("service");
        retry = +setTimeout(run, 300 * 2 ** (failures - 1));
      }
      function run() {
        if (over) return;
        if (closing) return void closing.then(run);
        const mine = new Recognition();
        const began = Date.now();
        let heard = false;
        let failed = false;
        mine.continuous = !phrases;
        mine.interimResults = true;
        mine.maxAlternatives = 1;
        mine.onstart = () => rec === mine && !over && open?.();
        mine.onresult = ({ results }) => {
          if (rec !== mine) return;
          heard = true;
          failures = 0;
          current = Array.from({ length: results.length }, (_, i) => results[i][0]?.transcript ?? "").join(" ");
          words?.(all());
        };
        mine.onerror = ({ error }) => {
          if (rec !== mine || finished) return;
          if (error === "no-speech") return;
          if (error === "not-allowed" || error === "service-not-allowed") return fail("blocked");
          if (error === "language-not-supported") return fail("language");
          if (error === "audio-capture") return fail(settled || heard ? "taken" : "device");
          // A lost connection, or something interrupted it: the browser ends the run next.
          failed = true;
        };
        // Browsers end a run after a pause or about a minute, so go on at once.
        mine.onend = () => {
          if (rec !== mine) return;
          settle();
          rec = undefined;
          if (finished) return stop();
          if (failed || (!heard && Date.now() - began < 1000)) again();
          else run();
        };
        rec = mine;
        try {
          mine.start();
        } catch {
          rec = undefined;
          again();
        }
      }
      run();
      return {
        hear() {},
        async finish() {
          if (!over) {
            await new Promise<void>((resolve) => {
              finished = resolve;
              if (!rec) return stop();
              setTimeout(() => !over && stop(), SETTLE_MS);
              try {
                // stop(), unlike abort(), still delivers what was said before.
                rec.stop();
              } catch {
                stop();
              }
            });
          }
          return all();
        },
        cancel: () => !over && stop(),
      };
    },
  };
}
