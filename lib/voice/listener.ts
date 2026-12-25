// The app's one microphone switch. On, it listens until it is turned off and
// keeps what was said for the chat it was said in, until a message takes it.
// It has no React, no markup and no browser events of its own: index.ts
// connects it to the page, and any view may use it. See cloud/TEACHER.md,
// "Thinking aloud".
import { createStore } from "zustand/vanilla";
import { maxSpoken } from "@/lib/schema/chat";
import type { Meter } from "./level";
import { alreadySaid, join, latest, wordsOf } from "./words";

/** Stands for a chat, also before it has an id. */
export type ChatKey = number;
/** away: the page was out of sight and the browser stopped it. network: no
 *  speech service. device: no microphone. interrupted: something else took it. */
export type PauseReason = "away" | "network" | "device" | "interrupted";
export type VoiceError = "blocked" | "device" | "language" | "service" | "elsewhere";
/** Words waiting for the next message. */
export type Said = {
  text: string;
  /** It got too long and lost its oldest words. */
  shortened?: boolean;
  /** What was just cleared, for Undo. */
  cleared?: Said;
};
export type VoiceState = {
  /** starting: waiting for the microphone, or for the person to allow it. */
  status: "off" | "starting" | "listening" | "paused";
  reason?: PauseReason;
  error?: VoiceError;
  /** Words were heard since it was turned on. */
  heard: boolean;
  /** On for a while without a single word: maybe the wrong microphone. */
  unheard: boolean;
  /** Words heard for `target` that may still change. */
  interim: string;
  /** The chat that hears what is said now. */
  target?: ChatKey;
  said: ReadonlyMap<ChatKey, Said>;
};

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
  onaudiostart: (() => void) | null;
  onresult: ((event: { results: ResultList }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type VoiceEnvironment = {
  /** Missing where the browser has no speech recognition. */
  Recognition?: new () => Recognition;
  /** Chrome on Android repeats earlier words in continuous mode, so there each
   *  phrase is a session of its own. */
  phrases?: boolean;
  /** Opens the microphone for its level, where that can be shared. */
  openMeter?: () => Meter;
  /** Asks the screen to stay on: a phone that dims it stops listening. */
  keepAwake?: (on: boolean) => void;
};

/** No words at all for this long suggests checking the microphone. */
const UNHEARD_MS = 20_000;
/** How long the last words may settle after turning it off. */
const SETTLE_MS = 1_500;
/** A session this old works: earlier failures no longer count. */
const STEADY_MS = 10_000;
/** After trouble, a session has to last this long to count as listening again. */
const PROVEN_MS = 2_500;
const LONGEST_WAIT_MS = 30_000;
/** Failures in a row before giving up on a service that never worked. */
const GIVE_UP = 5;
const UNDO_MS = 20_000;
/** Without a word for this long, the screen may dim. */
const AWAKE_MS = 3 * 60_000;

type Item = { words: string[]; final: boolean };
/** One run of the browser's recogniser. */
type Run = {
  rec: Recognition;
  began: number;
  heard: boolean;
  /** Results before this index are settled. */
  base: number;
  /** The rest, as last heard. */
  items: Item[];
  /** Words of `items` that were sent or belong to another chat already. */
  cut?: string[];
};

export function createListener(env: VoiceEnvironment) {
  const store = createStore<VoiceState>()(() => ({ status: "off", heard: false, unheard: false, interim: "", said: new Map() }));
  const get = store.getState;
  const set = store.setState;

  /** The person wants it on, whatever the browser makes of that. */
  let on = false;
  /** The microphone opened at least once since it was turned on. */
  let worked = false;
  /** Coming back from `away`, where the browser may want a tap first. */
  let returning = false;
  let failures = 0;
  let run: Run | undefined;
  let settling = 0;
  let retry = 0;
  let proof = 0;
  let tick = 0;
  let began = 0;
  let spoke = 0;
  let meter: Meter | undefined;
  /** Measuring the level got in recognition's way on this device. */
  let meterUnsafe = false;
  // Browsers run one recognition at a time, so a new one waits for the last to
  // let go of the microphone.
  let closing: Promise<void> | undefined;

  // What was said ------------------------------------------------------------
  function put(key: ChatKey, change: (said: Said) => Said | undefined) {
    const said = new Map(get().said);
    const next = change(said.get(key) ?? { text: "" });
    if (next && (next.text || next.cleared)) said.set(key, next);
    else said.delete(key);
    set({ said });
  }
  const fit = (said: Said): Said =>
    said.text.length > maxSpoken ? { ...said, text: latest(said.text, maxSpoken), shortened: true } : said;
  function settle(text: string) {
    const { target } = get();
    if (text && target !== undefined) put(target, (said) => fit({ ...said, text: join(said.text, text) }));
  }
  /** Works out what is new in the current run. Results the recogniser is done
      with settle; with `all`, so does the rest. */
  function read(all = false) {
    if (!run) return set({ interim: "" });
    const { items } = run;
    let skip = run.cut ? alreadySaid(run.cut, items.flatMap((i) => i.words)) : 0;
    let done = 0;
    let fresh = "";
    for (const { words, final } of items) {
      if (!final && !all) break;
      fresh = join(fresh, words.slice(skip).join(" "));
      skip = Math.max(0, skip - words.length);
      done++;
    }
    if (done) {
      run.base += done;
      run.items = items.slice(done);
      // The rest of a phrase that was cut half way through these results.
      run.cut = skip && run.cut ? run.cut.slice(-skip) : undefined;
    }
    const interim = run.items.flatMap((i) => i.words).slice(skip).join(" ");
    if (interim !== get().interim) set({ interim });
    settle(fresh);
  }
  /** Settles the words still being recognised as they are, for the current
      chat, so that nothing later repeats them. */
  function cut() {
    const { interim } = get();
    if (!run || !interim) return;
    run.cut = run.items.flatMap((i) => i.words);
    set({ interim: "" });
    settle(interim);
  }

  // The recogniser ------------------------------------------------------------
  function abandon(rec: Recognition) {
    rec.onstart = rec.onaudiostart = rec.onresult = rec.onerror = null;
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
  /** Lets go of the microphone and keeps the words. */
  function release() {
    clearTimeout(retry);
    clearTimeout(proof);
    clearTimeout(settling);
    const rec = run?.rec;
    read(true);
    run = undefined;
    if (rec) abandon(rec);
    meter?.close();
    meter = undefined;
  }
  function measure() {
    if (meterUnsafe || !env.openMeter || !on) return;
    const state = meter?.state();
    // One that failed isn't tried again until it is turned on again.
    if (!meter || state === "ended") meter = env.openMeter();
  }
  const wait = () => Math.min(LONGEST_WAIT_MS, 500 * 2 ** Math.min(10, failures - 1));

  function listening() {
    clearTimeout(proof);
    returning = false;
    if (on && get().status !== "listening") set({ status: "listening", reason: undefined });
  }
  function turnOff(error?: VoiceError) {
    on = false;
    release();
    clearInterval(tick);
    env.keepAwake?.(false);
    set({ status: "off", reason: undefined, error, unheard: false });
  }
  /** It isn't hearing anything: say so, and try again later. */
  function pause(reason: PauseReason, again = true) {
    release();
    set({ status: "paused", reason, unheard: false });
    if (again) retry = +setTimeout(listen, wait());
  }

  function listen() {
    if (!on || !env.Recognition) return;
    if (closing) return void closing.then(listen);
    if (run) return;
    clearTimeout(retry);
    const rec = new env.Recognition();
    const mine: Run = { rec, began: Date.now(), heard: false, base: 0, items: [] };
    const current = () => run === mine;
    rec.continuous = !env.phrases;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    const opened = () => {
      if (!current() || !on) return;
      worked = true;
      if (get().status !== "paused" || get().reason === "away") listening();
      else {
        clearTimeout(proof);
        proof = +setTimeout(listening, PROVEN_MS);
      }
    };
    rec.onstart = opened;
    rec.onaudiostart = () => {
      opened();
      // Only once recognition holds the microphone, so it never comes second.
      if (current()) measure();
    };
    rec.onresult = ({ results }) => {
      if (!current()) return;
      failures = 0;
      mine.heard = true;
      spoke = Date.now();
      worked = true;
      listening();
      if (!get().heard || get().unheard) set({ heard: true, unheard: false });
      mine.items = [];
      for (let i = mine.base; i < results.length; i++)
        mine.items.push({ words: wordsOf(results[i][0]?.transcript ?? ""), final: results[i].isFinal && !env.phrases });
      read();
    };
    rec.onerror = ({ error }) => {
      if (!current()) return;
      // Silence: the service works. The browser ends the run next.
      if (error === "no-speech") {
        failures = 0;
        return listening();
      }
      if (!on) return release();
      trouble(error);
    };
    rec.onend = () => {
      if (!current()) return;
      read(true);
      run = undefined;
      clearTimeout(proof);
      if (!on) return release();
      const lasted = Date.now() - mine.began;
      if (!mine.heard && lasted < 1000) failures++;
      else if (lasted > STEADY_MS) failures = 0;
      // Browsers end a run after a pause or about a minute; so go on at once.
      if (!failures) return listen();
      if (failures >= 4) return pause("interrupted");
      retry = +setTimeout(listen, wait());
    };
    run = mine;
    try {
      rec.start();
    } catch {
      run = undefined;
      failures++;
      pause("interrupted");
    }
  }

  function trouble(error: string) {
    const took = error === "audio-capture" || error === "aborted";
    // Measuring the level may be what took the microphone away: do without.
    if (took && meter?.state() === "open" && (error === "audio-capture" || Date.now() - meter.openedAt() < 3000)) {
      meterUnsafe = true;
      release();
      return listen();
    }
    failures++;
    if (error === "not-allowed" || error === "service-not-allowed") {
      // Phones want a tap before listening again.
      if (returning) return pause("away", false);
      return turnOff("blocked");
    }
    if (error === "language-not-supported") return turnOff("language");
    if (error === "audio-capture") {
      // It wasn't the level after all.
      meterUnsafe = false;
      return worked && (get().heard || failures > 1) ? pause("device") : turnOff("device");
    }
    if (error === "network") return !get().heard && failures >= GIVE_UP ? turnOff("service") : pause("network");
    // One hiccup isn't worth a word.
    if (failures === 1) {
      release();
      retry = +setTimeout(listen, 300);
      return;
    }
    pause("interrupted");
  }

  function check() {
    const now = Date.now();
    const unheard = !get().heard && get().status === "listening" && now - began > UNHEARD_MS;
    if (unheard !== get().unheard) set({ unheard });
    env.keepAwake?.(now - Math.max(spoke, began) < AWAKE_MS);
  }

  return {
    store,
    supported: !!env.Recognition,
    /** Turns it on. Needs the person's own action: browsers insist, rightly. */
    start() {
      if (!env.Recognition) return;
      if (on) return this.resume(true);
      // The last words of the time before are as settled as they will get.
      release();
      on = true;
      worked = returning = false;
      failures = 0;
      began = spoke = Date.now();
      set({ status: "starting", error: undefined, reason: undefined, heard: false, unheard: false });
      tick = +setInterval(check, 1000);
      check();
      listen();
    },
    /** Turns it off. The words stay for the next message; the last few may
        still settle for a moment, unless `now`. */
    stop({ now = false, error }: { now?: boolean; error?: VoiceError } = {}) {
      const last = run;
      if (now || !last || !on || !worked) return turnOff(error);
      on = false;
      clearTimeout(retry);
      clearTimeout(proof);
      clearInterval(tick);
      env.keepAwake?.(false);
      meter?.close();
      meter = undefined;
      set({ status: "off", reason: undefined, error, unheard: false });
      settling = +setTimeout(release, SETTLE_MS);
      try {
        // stop(), unlike abort(), still delivers what was said before onend.
        last.rec.stop();
      } catch {
        release();
      }
    },
    toggle() {
      if (on) this.stop();
      else this.start();
    },
    /** Tries again now, e.g. when the connection or the page is back, or
        because the person pressed a button. */
    resume(byHand = false) {
      if (!on || get().status !== "paused") return;
      returning = !byHand && get().reason === "away";
      failures = Math.min(failures, 1);
      release();
      listen();
    },
    /** The browser is about to suspend the page, or did. */
    away() {
      if (on) pause("away", false);
    },
    /** Hides the reason it went off. */
    dismiss: () => set({ error: undefined }),

    /** Says which chat hears what is said from now on. */
    listenFor(target: ChatKey) {
      if (target === get().target) return;
      cut();
      set({ target });
    },
    /** Takes everything said for a chat since its last message, words still
        being recognised included. They won't come again. */
    take(key: ChatKey): Said | undefined {
      if (key === get().target) cut();
      const said = get().said.get(key);
      put(key, () => undefined);
      return said?.text.trim() ? { text: said.text.trim(), ...(said.shortened ? { shortened: true } : {}) } : undefined;
    },
    /** Puts words back before anything said since: their message wasn't taken. */
    giveBack(key: ChatKey, words: Said) {
      put(key, (said) => fit({ text: join(words.text, said.text), shortened: words.shortened || said.shortened }));
    },
    /** Replaces the settled words, as edited. */
    edit(key: ChatKey, text: string) {
      put(key, (said) => fit({ ...said, text, cleared: undefined }));
    },
    clear(key: ChatKey) {
      if (key === get().target) cut();
      put(key, ({ cleared, ...said }) => ({ text: "", cleared: said.text ? said : cleared }));
      const offer = get().said.get(key)?.cleared;
      setTimeout(() => {
        if (offer && get().said.get(key)?.cleared === offer) put(key, ({ cleared: _, ...said }) => said);
      }, UNDO_MS);
    },
    undo(key: ChatKey) {
      put(key, ({ cleared, ...said }) => (cleared ? fit({ ...cleared, text: join(cleared.text, said.text) }) : said));
    },
    /** A chat that is gone. */
    forget(key: ChatKey) {
      if (key === get().target) {
        cut();
        set({ target: undefined });
      }
      put(key, () => undefined);
    },
    /** Whether a chat has words waiting. */
    has: (key: ChatKey) => waiting(get(), key),

    /** The microphone's level, 0 to 1, or null where it can't be measured. */
    level: () => meter?.level() ?? null,
    /** When words last arrived (ms). */
    spokeAt: () => spoke,
  };
}
export type Listener = ReturnType<typeof createListener>;

export const waiting = (s: VoiceState, key: ChatKey) =>
  !!s.said.get(key)?.text.trim() || (s.target === key && !!s.interim);
/** Everything said for a chat since its last message. */
export const saidFor = (s: VoiceState, key: ChatKey) =>
  join(s.said.get(key)?.text ?? "", s.target === key ? s.interim : "");
