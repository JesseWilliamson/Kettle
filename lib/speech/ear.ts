// Judges how a phrase was said, with Pronunciada, in this browser: a recording
// never leaves it. What that needs, some 60 MB, is fetched when it is first
// used and kept. See cloud/SPEECH.md.
import { create } from "zustand";
import { isLocal } from "@/lib/account";
import { api, ApiError } from "@/lib/api";
import type { Phrase, Reading } from "@/lib/schema/speech";
import type { FromEar, ToEar } from "./ear.worker";
import { JUDGED, type SpeechFiles, type Target } from "./judged";
import { lasting, readingOf } from "./reading";

export type EarState =
  | { at: "asleep" }
  /** `share` of all bytes, 0 to 1, and how many there are in all. 0 bytes: none have
      to be fetched, or it isn't known yet. After the last one it still has to start,
      which takes a few seconds. */
  | { at: "loading"; share: number; bytes: number }
  | { at: "ready" }
  | { at: "failed"; why: "offline" | "browser" | "other" };
type Why = Extract<EarState, { at: "failed" }>["why"];

/** It takes 300 MB of memory or more, which are given back when nobody has spoken for this long. */
const IDLE_MS = 5 * 60_000;
/** Longer than any recording takes. */
const STUCK_MS = 60_000;
const RATE = 16_000;
const MOST_S = 60;
const KEPT = 100;

class EarTrouble extends Error {
  constructor(readonly why: Why) {
    super({ offline: "What judges your pronunciation couldn’t be fetched. Check your connection.", browser: "This browser can’t judge pronunciation. Try another one, or update it.", other: "Judging your pronunciation didn’t work. Try again." }[why]);
  }
}

const asleep: EarState = { at: "asleep" };
/** One language at a time is awake. */
const store = create<{ lang: string; state: EarState }>()(() => ({ lang: "", state: asleep }));
const show = (lang: string, state: EarState) => store.setState({ lang, state });
export const useEar = (lang: string): EarState => store((s) => (s.lang === lang ? s.state : asleep));
/** One of the languages that can be judged. The server works out the sounds, which
    the app on one's own computer can't do without an account. */
export const canJudge = (lang: string) => !isLocal && JUDGED.includes(lang);

// The worker -------------------------------------------------------------------
let worker: Worker | undefined;
/** What it has loaded. */
let awake: { lang: string; judge: string } | undefined;
let idle: ReturnType<typeof setTimeout> | undefined;

function drop() {
  worker?.terminate();
  worker = awake = undefined;
}
/** Sends one thing and waits for its answer. */
function ask(message: ToEar, { transfer = [], on, limit }: { transfer?: Transferable[]; on?: (loaded: number, bytes: number) => void; limit?: number } = {}) {
  return new Promise<Extract<FromEar, { done: any }>["done"]>((resolve, reject) => {
    const mine = (worker ??= new Worker(new URL("./ear.worker.ts", import.meta.url), { name: "Ear" }));
    const stuck = limit && setTimeout(() => fail("other", "stuck"), limit);
    // A worker that failed may be out of memory or in pieces: the next one is new.
    function fail(why: Why, reason: string) {
      clearTimeout(stuck);
      // It never holds what was said.
      console.warn("Judging speech:", reason);
      drop();
      reject(new EarTrouble(why));
    }
    mine.onerror = (e) => fail(navigator.onLine ? "other" : "offline", e.message || "its script didn’t load");
    mine.onmessage = ({ data }: MessageEvent<FromEar>) => {
      if ("bytes" in data) return on?.(data.loaded, data.bytes);
      if ("why" in data) return fail(data.why, data.reason);
      clearTimeout(stuck);
      resolve(data.done);
    };
    mine.postMessage(message, transfer);
  });
}

// One thing at a time ------------------------------------------------------------
let last: Promise<unknown> = Promise.resolve();
let turns = 0;
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  turns++;
  clearTimeout(idle);
  const mine = last.then(run).finally(() => {
    if (--turns) return;
    idle = setTimeout(() => {
      drop();
      if (store.getState().state.at === "ready") show("", asleep);
    }, IDLE_MS);
  });
  last = mine.catch(() => {});
  return mine;
}

/** Where to get each language's files, for when the connection goes. */
const known = new Map<string, SpeechFiles>();
async function addresses(lang: string) {
  try {
    const files = await api.speechFiles(lang);
    known.set(lang, files);
    return files;
  } catch (e) {
    const before = known.get(lang);
    if (before) return before;
    throw new EarTrouble(e instanceof ApiError && !e.status ? "offline" : "other");
  }
}
let askedToKeep = false;
/** So that the browser clears the files (keep.ts) last. It may say no. Only a page
    can ask, not the worker that fetches them. */
function askToKeep() {
  if (askedToKeep) return;
  askedToKeep = true;
  void navigator.storage?.persist?.().catch(() => {});
}
async function load(lang: string) {
  if (awake?.lang === lang) return;
  awake = undefined;
  if (!listening) addEventListener("online", again);
  listening = true;
  const before = returns;
  show(lang, { at: "loading", share: 0, bytes: 0 });
  try {
    if (typeof Worker === "undefined" || typeof WebAssembly === "undefined") throw new EarTrouble("browser");
    const files = await addresses(lang);
    let fetched = false;
    await ask({ load: { lang, files } }, { on: (loaded, bytes) => (loaded && (fetched = true), show(lang, { at: "loading", share: bytes ? loaded / bytes : 0, bytes })) });
    if (fetched) askToKeep();
    awake = { lang, judge: files.judge };
    show(lang, { at: "ready" });
  } catch (e) {
    const trouble = e instanceof EarTrouble ? e : new EarTrouble("other");
    show(lang, { at: "failed", why: trouble.why });
    // The connection may have come back while this was still failing.
    if (returns !== before) setTimeout(retry);
    throw trouble;
  }
}
/** How often the connection has come back. */
let returns = 0;
let listening = false;
function again() {
  returns++;
  retry();
}
function retry() {
  const { lang, state } = store.getState();
  if (state.at === "failed" && state.why === "offline") void wake(lang);
}
const waking = new Map<string, Promise<void>>();
function ready(lang: string): Promise<void> {
  if (!canJudge(lang)) return Promise.reject(new EarTrouble("other"));
  let mine = waking.get(lang);
  if (!mine) {
    mine = inTurn(() => load(lang)).finally(() => waking.delete(lang));
    waking.set(lang, mine);
  }
  return mine;
}
/** Fetches and starts what judging a language needs. Again costs nothing. It never
    rejects: useEar says how it went, and after a failure this tries again. */
export const wake = (lang: string): Promise<void> => ready(lang).catch(() => {});

// Phrases and recordings ---------------------------------------------------------
const targets = new Map<string, Promise<Target>>();
/** The sounds of a phrase, asked for once: nobody says one only once. */
export function targetOf(phrase: Phrase, accent?: string) {
  const key = JSON.stringify([phrase.lang, accent, phrase.text]);
  let target = targets.get(key);
  if (!target) {
    target = api.phraseSounds(phrase, accent);
    targets.set(key, target);
    target.catch(() => targets.delete(key));
    if (targets.size > KEPT) targets.delete(targets.keys().next().value!);
  }
  return target;
}

/** `samples`: mono, 16 kHz. `accent`: such as "Hanoi". Several calls wait for each
    other. Rejects with an error whose message is for the person. */
export async function judge(samples: Float32Array, phrase: Phrase, accent?: string): Promise<Reading> {
  const seconds = samples.length / RATE;
  if (!samples.length || seconds > MOST_S) throw Error(samples.length ? "That recording is too long." : "That recording is empty.");
  const [target] = await Promise.all([targetOf(phrase, accent), ready(phrase.lang)]);
  return inTurn(async () => {
    // Another language, or a rest, may have come between.
    await load(phrase.lang);
    const copy = samples.slice();
    try {
      const score = await ask({ samples: copy, target }, { transfer: [copy.buffer], limit: STUCK_MS });
      return lasting(readingOf(score!, { seconds, judge: awake!.judge, lang: phrase.lang }), samples);
    } catch (e) {
      show("", asleep);
      throw e;
    }
  });
}
