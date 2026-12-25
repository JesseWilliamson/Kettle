// Thinking aloud: the browser's speech recognition (Web Speech API) with live
// interim results. Final text goes to `onText`; the caller decides where it
// lands. See cloud/TEACHER.md, "Thinking aloud".
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

export type DictationErrorCode =
  | "not-allowed"
  | "audio-capture"
  | "network"
  | "no-speech"
  | "aborted"
  | "language-not-supported"
  | "unknown";

export type DictationError = { code: DictationErrorCode; message: string };

export type Dictation = {
  /** False where the browser has no speech recognition: hide the mic. */
  supported: boolean;
  /** On from start() until stop(), cancel() or an error, across Chrome's own restarts. */
  listening: boolean;
  /** Words heard but not final yet. */
  interim: string;
  error: DictationError | null;
  /** Show the one-time note that the browser's speech service hears the audio. */
  notice: boolean;
  start(): void;
  /** Stop listening; words already spoken still arrive. */
  stop(): void;
  /** Stop and drop anything not final yet, e.g. when the text was just sent. */
  cancel(): void;
  toggle(): void;
  dismissError(): void;
  dismissNotice(): void;
};

export type DictationOptions = {
  /** Called with each finished phrase, trimmed. */
  onText: (text: string) => void;
  /** BCP 47 language, e.g. "en-GB". Defaults to the page's language. */
  lang?: string;
};

const messages: Record<DictationErrorCode, string> = {
  "not-allowed": "Microphone access is blocked. Allow it in your browser's site settings, then try again.",
  "audio-capture": "No microphone found. Connect one and try again.",
  network: "Dictation couldn't reach your browser's speech service. Check your connection and try again.",
  "no-speech": "Dictation stopped after a minute of silence.",
  aborted: "Dictation was interrupted. Press the mic to continue.",
  "language-not-supported": "Your browser can't dictate in this language.",
  unknown: "Dictation stopped unexpectedly. Try again.",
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

export const dictationSupported = () => !!recognitionClass();

// Without speech for this long, dictation turns itself off instead of
// streaming a forgotten microphone.
const SILENCE_MS = 60_000;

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

// One microphone at a time: starting dictation in the composer stops it in a
// question card and the other way round.
let active: { stop(): void } | null = null;

type Setters = {
  listening(on: boolean): void;
  interim(text: string): void;
  error(error: DictationError | null): void;
  notice(on: boolean): void;
};

function createController(set: Setters, options: () => DictationOptions) {
  const Recognition = recognitionClass();
  // Chrome on Android repeats earlier words in continuous mode, so there each
  // phrase is its own session and the restart below joins them up.
  const continuous = !/Android/i.test(typeof navigator === "undefined" ? "" : navigator.userAgent);
  let want = false;
  let rec: Recognition | null = null;
  let pending = "";
  let heard = 0;
  let starts: number[] = [];

  const interim = (text: string) => {
    pending = text;
    set.interim(text);
  };
  const commit = (text: string) => {
    const t = text.trim();
    if (t) options().onText(t);
  };
  const finish = (code?: DictationErrorCode) => {
    want = false;
    if (active === controller) active = null;
    set.listening(false);
    if (code) set.error({ code, message: messages[code] });
  };

  function begin() {
    if (!Recognition) return;
    const r = new Recognition();
    r.continuous = continuous;
    r.interimResults = true;
    r.maxAlternatives = 1;
    const lang = options().lang;
    if (lang) r.lang = lang;
    r.onresult = (event) => {
      if (rec !== r) return;
      heard = Date.now();
      let final = "";
      let live = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0]?.transcript ?? "";
        if (result.isFinal) final += text;
        else live += text;
      }
      if (final) commit(final);
      interim(live);
    };
    r.onerror = ({ error }) => {
      if (rec !== r) return;
      // Silence: Chrome ends the session next and onend starts a new one.
      if (error === "no-speech") return;
      if (error === "aborted") {
        if (want) finish("aborted");
        return;
      }
      if (error === "not-allowed" || error === "service-not-allowed") finish("not-allowed");
      else if (error === "audio-capture" || error === "network" || error === "language-not-supported")
        finish(error);
      else finish("unknown");
    };
    r.onend = () => {
      if (rec !== r) return;
      rec = null;
      if (pending) {
        commit(pending);
        interim("");
      }
      if (!want) return;
      // Chrome ends sessions after a pause or about a minute: carry on until
      // the user stops, unless nothing has been heard for a long while.
      const now = Date.now();
      if (now - heard > SILENCE_MS) return finish("no-speech");
      starts = starts.filter((t) => now - t < 10_000);
      if (starts.length >= 5) return finish("unknown");
      begin();
    };
    rec = r;
    starts.push(Date.now());
    try {
      r.start();
    } catch {
      rec = null;
      finish("unknown");
    }
  }

  const controller = {
    supported: !!Recognition,
    start() {
      if (!Recognition || want) return;
      if (active && active !== controller) active.stop();
      active = controller;
      // A session still finishing after stop(): keep its words, drop the rest.
      if (rec) {
        const old = rec;
        rec = null;
        if (pending) commit(pending);
        interim("");
        old.abort();
      }
      want = true;
      heard = Date.now();
      starts = [];
      set.error(null);
      set.listening(true);
      if (takeNotice()) set.notice(true);
      begin();
    },
    stop() {
      if (!want) return;
      finish();
      // stop(), unlike abort(), still delivers what was said before onend.
      rec?.stop();
    },
    cancel() {
      want = false;
      if (active === controller) active = null;
      const r = rec;
      rec = null;
      interim("");
      set.listening(false);
      r?.abort();
    },
    toggle() {
      if (want) controller.stop();
      else controller.start();
    },
  };
  return controller;
}

export function useDictation(options: DictationOptions): Dictation {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<DictationError | null>(null);
  const [notice, setNotice] = useState(false);
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  const [controller] = useState(() =>
    createController(
      { listening: setListening, interim: setInterim, error: setError, notice: setNotice },
      () => latest.current,
    ),
  );
  useEffect(() => () => controller.cancel(), [controller]);
  return useMemo(
    () => ({
      supported: controller.supported,
      listening,
      interim,
      error,
      notice,
      start: controller.start,
      stop: controller.stop,
      cancel: controller.cancel,
      toggle: controller.toggle,
      dismissError: () => setError(null),
      dismissNotice: () => setNotice(false),
    }),
    [controller, listening, interim, error, notice],
  );
}

/** Adds a dictated phrase to the end of a text, with a space between. */
export function appendText(value: string, phrase: string, max = Infinity) {
  const add = phrase.replace(/\s+/g, " ").trim();
  if (!add) return value;
  const gap = !value || /\s$/.test(value) ? "" : " ";
  return (value + gap + add).slice(0, max);
}

const apple = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);

/** Ctrl+Shift+M, or ⌘⇧M on Apple devices, toggles the mic. */
export function isMicShortcut(e: { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }) {
  return (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key.toLowerCase() === "m" || e.code === "KeyM");
}
export const micShortcut = apple
  ? { label: "⌘⇧M", aria: "Meta+Shift+M" }
  : { label: "Ctrl+Shift+M", aria: "Control+Shift+M" };
