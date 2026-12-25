// Thinking aloud: a recording with the browser's speech recognition (Web
// Speech API). While it runs the words are held here, apart from the text box,
// so cancelling leaves the box as it was; finishing hands them to `onText`.
// Pauses are part of thinking, so silence never reads as an error.
// See cloud/TEACHER.md, "Thinking aloud". The markup is in components/voice.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { canMeter, openMeter, type Meter } from "./voice-level";

export type DictationErrorCode =
  | "not-allowed"
  | "audio-capture"
  | "network"
  | "quiet"
  | "aborted"
  | "language-not-supported"
  | "full"
  | "unknown";

export type DictationError = {
  code: DictationErrorCode;
  message: string;
  /** Words from this recording were put in the box. */
  kept: boolean;
  /** Recording again could work. */
  retry: boolean;
};

/** starting: waiting for the microphone or its permission. finishing: the last
 *  words are being settled after Done. */
export type DictationPhase = "idle" | "starting" | "recording" | "finishing";

type State = {
  phase: DictationPhase;
  /** Settled words, except the newest phrase. */
  settled: string;
  /** The newest settled phrase. */
  latest: string;
  /** Words heard but not settled yet. */
  interim: string;
  /** When the microphone opened (ms), 0 before that. */
  since: number;
  /** Nothing heard for a few seconds. */
  quiet: boolean;
  /** Recording for a while without a single word. */
  unheard: boolean;
  error: DictationError | null;
  /** Show the one-time note on where the browser sends the audio. */
  notice: boolean;
  /** Words of a cancelled recording, for Undo. */
  discarded: string;
  /** How the last recording ended, for screen readers. */
  outcome: "" | "added" | "discarded";
};

export type Dictation = State & {
  /** False where the browser has no speech recognition: hide the mic. */
  supported: boolean;
  /** A recording is on screen (any phase but idle). */
  active: boolean;
  /** Everything heard in this recording, settled or not. */
  words: string;
  /** The microphone's level, 0 to 1, or null where it can't be measured. */
  level(): number | null;
  /** When words last arrived (ms). */
  spokeAt(): number;
  start(): void;
  /** Finish: the last words settle, then everything goes to `onText`. */
  done(): void;
  /** Throw this recording's words away. */
  cancel(): void;
  /** Start, or finish. */
  toggle(): void;
  /** End now and return the words, settled or not, e.g. to send them. */
  take(): string;
  /** End now and hand the words to `onText`, e.g. when the box is disabled. */
  release(): void;
  /** Put a cancelled recording's words in the box after all. */
  undo(): void;
  /** Hide the error, the note or the Undo offer. */
  dismiss(): void;
};

export type DictationOptions = {
  /** Called once with a recording's words when it finishes. */
  onText: (words: string) => void;
  /** How many more characters fit in the box. */
  room?: () => number;
  /** BCP 47 language, e.g. "en-GB". Defaults to the page's language. */
  lang?: string;
};

const messages: Record<DictationErrorCode, string> = {
  "not-allowed": "Your browser is blocking the microphone. Allow it in the site settings, then try again.",
  "audio-capture": "No microphone found. Connect one, then try again.",
  network: "Couldn’t reach your browser’s speech service. Check your connection, then try again.",
  quiet: "Recording stopped after a long silence.",
  aborted: "The recording was interrupted.",
  "language-not-supported": "Your browser can’t turn speech into text in this language.",
  full: "Recording stopped because the box is full.",
  unknown: "The recording stopped unexpectedly.",
};

// The parts of SpeechRecognition used here (TypeScript's DOM types lack it).
type ResultList = {
  readonly length: number;
  [index: number]: { readonly isFinal: boolean; [index: number]: { transcript: string } };
};
interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  lang: string;
  onstart: (() => void) | null;
  onaudiostart: (() => void) | null;
  onresult: ((event: { resultIndex: number; results: ResultList }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionClass = new () => Recognition;

function recognitionClass(): RecognitionClass | undefined {
  if (typeof window === "undefined") return;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionClass;
    webkitSpeechRecognition?: RecognitionClass;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition;
}

/** Quiet this long shows "Still listening". */
const QUIET_MS = 5_000;
/** No words at all for this long suggests checking the microphone. */
const UNHEARD_MS = 20_000;
/** Only a forgotten microphone is quiet this long; sooner in a hidden tab. */
const FORGOTTEN_MS = 10 * 60_000;
const FORGOTTEN_HIDDEN_MS = 2 * 60_000;
/** How long Done waits for the last words to settle. */
const SETTLE_MS = 1_500;
const UNDO_MS = 15_000;

const NOTICE_KEY = "fillament:dictation-notice";
let noticeShown = false;
function takeNotice() {
  if (noticeShown) return false;
  noticeShown = true;
  try {
    if (localStorage.getItem(NOTICE_KEY)) return false;
    localStorage.setItem(NOTICE_KEY, "1");
  } catch {}
  return true;
}

// One microphone at a time: starting in the composer finishes a recording in a
// question card and the other way round.
let current: { release(): void } | null = null;
// Browsers run one recognition session at a time, so a new one waits for the
// last to let go of the microphone.
let closing: Promise<void> | null = null;
function abandon(r: Recognition) {
  r.onstart = r.onaudiostart = r.onresult = r.onerror = null;
  const closed: Promise<void> = new Promise<void>((resolve) => {
    r.onend = resolve;
    setTimeout(resolve, 600);
  }).then(() => {
    if (closing === closed) closing = null;
  });
  closing = closed;
  try {
    r.abort();
  } catch {}
}
// Set once measuring the level got in recognition's way on this device.
let meterUnsafe = false;

const blank = { settled: "", latest: "", interim: "", since: 0, quiet: false, unheard: false };
const idle: State = { phase: "idle", ...blank, error: null, notice: false, discarded: "", outcome: "" };
const wordsOf = (s: State) => appendText(appendText(s.settled, s.latest), s.interim);

function createController(options: () => DictationOptions) {
  const Recognition = recognitionClass();
  // Chrome on Android repeats earlier words in continuous mode, so there each
  // phrase is its own session and the restart below joins them up.
  const continuous = !/Android/i.test(typeof navigator === "undefined" ? "" : navigator.userAgent);
  let state = idle;
  const listeners = new Set<() => void>();
  let rec: Recognition | null = null;
  let meter: Meter | null = null;
  let spoke = 0;
  /** Sessions in a row that ended at once without a word. */
  let empty = 0;
  let tick = 0;
  let timer = 0;
  let undoTimer = 0;
  let wake: WakeLockSentinel | null = null;

  const patch = (p: Partial<State>) => {
    state = { ...state, ...p };
    listeners.forEach((l) => l());
  };
  const open = () => state.phase === "starting" || state.phase === "recording";

  /** Lets go of everything the recording holds. */
  function shut() {
    clearInterval(tick);
    clearTimeout(timer);
    if (current === controller) current = null;
    const r = rec;
    rec = null;
    if (r) abandon(r);
    meter?.close();
    meter = null;
    void wake?.release().catch(() => {});
    wake = null;
  }
  /** Ends the recording and returns its words. */
  function end(p: Partial<State> = {}) {
    const words = wordsOf(state);
    shut();
    patch({ phase: "idle", ...blank, ...p });
    return words;
  }
  /** Ends the recording and hands its words over, in one render so the text
   *  doesn't flicker between the two places it's shown. */
  function deliver(error?: DictationErrorCode) {
    flushSync(() => hand(error));
  }
  function hand(error?: DictationErrorCode) {
    const words = wordsOf(state);
    const kept = !!words;
    end({
      outcome: kept ? "added" : "",
      ...(error
        ? {
            notice: false,
            error: {
              code: error,
              message: messages[error] + (kept ? " Your words are in the box." : ""),
              kept,
              retry: error !== "language-not-supported" && error !== "full",
            },
          }
        : {}),
    });
    if (words) options().onText(words);
  }
  function settle(text: string) {
    const t = text.trim();
    if (!t) return;
    patch({ settled: appendText(state.settled, state.latest), latest: t });
    if (wordsOf(state).length >= (options().room?.() ?? Infinity)) deliver("full");
  }

  /** The microphone is open and recognition is hearing it. */
  function opened() {
    if (state.phase !== "starting") return;
    spoke = Date.now();
    patch({ phase: "recording", since: spoke, notice: takeNotice() });
  }
  function measure() {
    if (!meter && !meterUnsafe && open() && canMeter()) meter = openMeter();
  }

  function listen() {
    if (!Recognition || !open()) return;
    if (closing) return void closing.then(listen);
    if (rec) return;
    const r = new Recognition();
    const began = Date.now();
    let heard = false;
    r.continuous = continuous;
    r.interimResults = true;
    r.maxAlternatives = 1;
    const lang = options().lang;
    if (lang) r.lang = lang;
    r.onstart = opened;
    r.onaudiostart = () => {
      opened();
      // Only once recognition holds the microphone, so it never comes second.
      measure();
    };
    r.onresult = (event) => {
      if (rec !== r) return;
      opened();
      heard = true;
      empty = 0;
      spoke = Date.now();
      let final = "";
      let live = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0]?.transcript ?? "";
        if (result.isFinal) final += text;
        else live += text;
      }
      patch({ interim: live.trim(), quiet: false, unheard: false });
      settle(final);
    };
    r.onerror = ({ error }) => {
      // Silence: the browser ends the session next and onend starts a new one.
      if (rec !== r || error === "no-speech") return;
      if (state.phase === "finishing") return deliver();
      // The level may be what took the microphone away: give it up and go on.
      if (meter && (error === "audio-capture" || (error === "aborted" && Date.now() - (meter.openedAt() || Infinity) < 3000))) {
        meterUnsafe = true;
        meter.close();
        meter = null;
        rec = null;
        abandon(r);
        return listen();
      }
      if (error === "not-allowed" || error === "service-not-allowed") deliver("not-allowed");
      else if (error === "aborted" || error === "audio-capture" || error === "network" || error === "language-not-supported")
        deliver(error);
      else deliver("unknown");
    };
    r.onend = () => {
      if (rec !== r) return;
      rec = null;
      const rest = state.interim;
      if (rest) {
        patch({ interim: "" });
        settle(rest);
      }
      if (state.phase === "finishing") return deliver();
      if (!open()) return;
      // Browsers end a session after a pause or about a minute: carry on until
      // the user finishes. Give up only if sessions keep closing at once.
      if (!heard && Date.now() - began < 1000) empty++;
      else empty = 0;
      if (empty >= 6) return deliver("unknown");
      if (empty) timer = window.setTimeout(listen, 250 * empty);
      else listen();
    };
    rec = r;
    try {
      r.start();
    } catch {
      rec = null;
      deliver("unknown");
    }
  }

  function watch() {
    if (state.phase !== "recording") return;
    const now = Date.now();
    const silence = now - Math.max(spoke, meter?.loudAt() ?? 0);
    if (now - spoke > (document.hidden ? FORGOTTEN_HIDDEN_MS : FORGOTTEN_MS)) return deliver("quiet");
    const quiet = silence > QUIET_MS;
    const unheard = !wordsOf(state) && now - state.since > UNHEARD_MS;
    if (quiet !== state.quiet || unheard !== state.unheard) patch({ quiet, unheard });
  }

  const controller = {
    supported: !!Recognition,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    state: () => state,
    level: () => meter?.level() ?? null,
    spokeAt: () => spoke,
    start() {
      if (!Recognition || state.phase !== "idle") return;
      current?.release();
      current = controller;
      clearTimeout(undoTimer);
      empty = 0;
      patch({ ...idle, phase: "starting" });
      tick = window.setInterval(watch, 500);
      // A phone that dims its screen mid-thought would end the recording.
      void navigator.wakeLock?.request("screen").then(
        (lock) => {
          if (current === controller) wake = lock;
          else void lock.release();
        },
        () => {},
      );
      listen();
    },
    done() {
      if (!open()) return;
      if (state.phase === "starting" || !rec) return deliver();
      patch({ phase: "finishing", quiet: false });
      timer = window.setTimeout(() => deliver(), SETTLE_MS);
      // stop(), unlike abort(), still delivers what was said before onend.
      rec.stop();
    },
    cancel() {
      if (state.phase === "idle") return;
      const words = wordsOf(state);
      end({ discarded: words, outcome: "discarded", ...(words ? { notice: false } : {}) });
      if (words) undoTimer = window.setTimeout(() => patch({ discarded: "" }), UNDO_MS);
    },
    toggle() {
      if (state.phase === "idle") controller.start();
      else controller.done();
    },
    take() {
      clearTimeout(undoTimer);
      if (state.phase !== "idle") return end({ ...idle });
      if (state !== idle) patch(idle);
      return "";
    },
    release() {
      if (state.phase !== "idle") hand();
    },
    undo() {
      const words = state.discarded;
      clearTimeout(undoTimer);
      patch({ discarded: "", outcome: words ? "added" : "" });
      if (words) options().onText(words);
    },
    dismiss() {
      clearTimeout(undoTimer);
      patch({ error: null, notice: false, discarded: "" });
    },
  };
  return controller;
}

export function useDictation(options: DictationOptions): Dictation {
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  const [controller] = useState(() => createController(() => latest.current));
  const state = useSyncExternalStore(controller.subscribe, controller.state);
  // Leaving the page keeps what was said: it goes to the box, not the bin.
  useEffect(() => () => controller.release(), [controller]);
  return useMemo(
    () => ({ ...controller, ...state, active: state.phase !== "idle", words: wordsOf(state) }),
    [controller, state],
  );
}

/** Adds words to the end of a text, with a space between. */
export function appendText(value: string, phrase: string, max = Infinity) {
  const add = phrase.replace(/\s+/g, " ").trim();
  if (!add) return value;
  const gap = !value || /\s$/.test(value) ? "" : " ";
  return (value + gap + add).slice(0, max);
}

const apple = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);

/** Ctrl+Shift+M, or ⌘⇧M on Apple devices, starts and finishes a recording. */
export function isMicShortcut(e: { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }) {
  return (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key.toLowerCase() === "m" || e.code === "KeyM");
}
export const micShortcut = apple
  ? { label: "⌘⇧M", aria: "Meta+Shift+M", spoken: "Command Shift M" }
  : { label: "Ctrl+Shift+M", aria: "Control+Shift+M", spoken: "Control Shift M" };
