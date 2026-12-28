"use client";

// Voice, connected to this page: dictation into a text box, conversations with a
// chat, and any reply read aloud. One of them at a time, in one tab at a time,
// except that a conversation waits while a reply is read. Import `voice` to use
// it and `useVoice` to show it. See cloud/VOICE.md.
import { create } from "zustand";
import { accountId, voiceHost } from "@/lib/account";
import { api, ApiError } from "@/lib/api";
import type { Word } from "@/lib/schema/timeline";
import { listens } from "@/lib/speech/hush";
import { isLearning, loadLearning } from "@/lib/speech/learning";
import { sayAnew, spoken } from "@/lib/speech/voice";
import { askFidelity } from "@/lib/timeline/shoot";
import { createKept } from "./again";
import type { Sentence } from "./aloud";
import { browserTranscriber, type Recognition } from "./browser-speech";
import { browserSpeaker } from "./browser-voice";
import { type Conversation, type ConversationPhase, createConversation, type Partner } from "./conversation";
import { createDictation, type Dictation, type DictationPhase, type VoiceEnvironment } from "./dictation";
import { elevenTranscriber } from "./elevenlabs-speech";
import { elevenSpeaker, speakerWithFallback } from "./elevenlabs-voice";
import { heardAnyway } from "./heard";
import { canOpenMic, canShareMic, openMic } from "./mic";
import { speakerWithPhrases } from "./phrases";
import { createReading, type Reading } from "./reading";
import { openSound } from "./sound";
import { refuses, type Speaker, SPENT_MS, type Transcriber, type Trouble, VoiceTrouble } from "./types";
import { createUsed } from "./used";

export type { Partner } from "./conversation";
export type { Trouble } from "./types";

type VoiceState = {
  /** The text box being dictated into, by its id. */
  dictating?: { box: string; phase: DictationPhase; words: string };
  /** The chat being talked with, by its session's uid. */
  talking?: { chat: number; phase: ConversationPhase; muted: boolean; lent?: boolean };
  /** The reply that is read because somebody asked for it, by its message's id. */
  reading?: { message: string; phase: "preparing" | "speaking" };
  /** What went wrong, until it is dismissed or voice is used again. */
  trouble?: { code: Trouble; again?: () => void };
};
const store = create<VoiceState>()(() => ({}));
export const useVoice = store;
const set = store.setState;
const get = store.getState;

// What this browser offers -----------------------------------------------------
const agent = navigator.userAgent;
/** Phones and tablets suspend a page, and its microphone, when it's out of sight. */
const suspends = matchMedia("(pointer: coarse)").matches;

const used = createUsed(api.voiceUsed);
/** Asks our server for a pass to the speech service. */
const pass = (use: "hear" | "speak") => (chat?: string) =>
  used.along((list) => api.voicePass(use, list, chat)).catch((e) => {
    const { status = 0, data = undefined } = e instanceof ApiError ? e : {};
    throw new VoiceTrouble(status === 429 ? (data?.limit === "budget" ? "budget" : "limit") : status ? "down" : "service");
  });
const { SpeechRecognition, webkitSpeechRecognition } = window as unknown as Record<"SpeechRecognition" | "webkitSpeechRecognition", (new () => Recognition) | undefined>;
// Electron has the browser's, but not the service behind it.
const Recognition = process.env.DESKTOP_SITE === "1" ? undefined : SpeechRecognition || webkitSpeechRecognition;
/** Where somebody talks: the chat, and the languages it teaches. */
type Place = { chat?: () => string | undefined; taught?: () => string[] };
let place: Place = {};
/** One to hear with. In a language lesson it also waits for what they learn. */
const hears = async (chat?: string) => (await Promise.all([pass("hear")(chat), place.taught?.().length ? loadLearning().catch(() => {}) : undefined]))[0];
/** What turns speech into text: the service this deployment has, or the browser. */
const service =
  voiceHost && canOpenMic()
    ? elevenTranscriber({ host: voiceHost, language: navigator.language, others: () => (place.taught?.() ?? []).filter(isLearning), pass: hears, chat: () => place.chat?.(), used: used.add })
    : undefined;
const browsers = Recognition && browserTranscriber({ Recognition, phrases: /Android/i.test(agent) });
/** Until then the service isn't asked: it wouldn't do it. */
let downUntil = 0;
const DOWN_MS = 10 * 60_000;
const usesService = () => !!service && (!browsers || Date.now() > downUntil);
function environment(): VoiceEnvironment | undefined {
  const transcriber: Transcriber | undefined = usesService() ? service : browsers;
  return transcriber && { transcriber, openMic, shares: !transcriber.ownMic || canShareMic() };
}
/** The service won't do it, and the browser can. True when that is new. */
function fallBack(trouble?: Trouble) {
  if (!refuses(trouble) || !browsers || !usesService()) return false;
  downUntil = Date.now() + (trouble === "down" ? DOWN_MS : SPENT_MS);
  return true;
}
/** The sound of the last reply that was read. */
const kept = createKept();
/** What reads aloud. */
function findSpeaker(): Speaker | undefined {
  const browsers = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window ? browserSpeaker(speechSynthesis, SpeechSynthesisUtterance, navigator.language) : undefined;
  if (!voiceHost || typeof AudioContext === "undefined") return browsers;
  const sound = openSound();
  const speaker = speakerWithPhrases(elevenSpeaker({ host: voiceHost, pass: () => pass("speak")(), used: used.add, made: kept.put, sound }), sound, spoken, kept);
  return browsers ? speakerWithFallback(speaker, browsers, (why) => set({ trouble: { code: why === "budget" || why === "limit" ? why : "voice" } })) : speaker;
}
const speaker = findSpeaker();

let mathsAfter = 0;
/** Better words for a sentence with maths, or null. */
async function sayMaths(maths: string) {
  if (Date.now() < mathsAfter) return null;
  try {
    return (await api.spokenMaths(maths)).said;
  } catch (e) {
    // Such as the month's budget being used up.
    if (e instanceof ApiError && e.status === 429) mathsAfter = Date.now() + DOWN_MS;
    return null;
  }
}

// The one thing under way --------------------------------------------------------
/** A text box that takes dictation. */
export type Box = {
  id: string;
  /** The element around it: the shortcut dictates where the focus is. */
  root: () => HTMLElement | null;
  enabled: () => boolean;
  /** The one the shortcut uses when the focus is nowhere in particular. */
  main?: boolean;
  /** `said`: its words with when they were said, where that is known. */
  put: (text: string, said?: Word[]) => void;
} & Place;
const boxes = new Map<string, Box>();
let dictation: Dictation | undefined;
let conversation: Conversation | undefined;
let reading: Reading | undefined;
/** The person ended the dictation themselves. */
let finishing = false;
/** How many have what the conversation gave up for them (`lend`). */
let lendings = 0;
/** The last of them, and what stops it. */
let borrower: { stop?: () => void } | undefined;

const channel = new BroadcastChannel("learnbetter-voice-" + accountId);
function begin() {
  channel.postMessage("on");
  void keepAwake(true);
  set({ trouble: undefined });
}
function ended(patch: Partial<VoiceState>) {
  set(patch);
  const now = get();
  if (!now.dictating && !now.talking && !now.reading) void keepAwake(false);
}

export const voice = {
  /** Whether the speech service gets the sound, or the browser's maker. */
  service: usesService,
  /** Whether the browser can stand in for it. */
  canFallBack: !!browsers,
  canDictate: !!environment(),
  canTalk: !!environment() && !!speaker,
  canRead: !!speaker,
  /** Whether a voice of the service reads, which can be chosen. */
  hasVoices: !!voiceHost && !!speaker,
  /** Records for a text box. Needs the person's own action: browsers insist. */
  dictate(box: Box) {
    const parts = environment();
    if (!parts || get().dictating || get().talking || !box.enabled()) return;
    borrower?.stop?.();
    begin();
    finishing = false;
    place = box;
    // On the home page there is nobody to ask for.
    if (accountId) askFidelity();
    // The box may be gone when the words arrive, but it still knows its text.
    const mine: Dictation = createDictation(parts, {
      phase(phase) {
        set((s) => ({ dictating: { box: box.id, phase, words: s.dictating?.words ?? "" } }));
      },
      words: (words) => set((s) => (s.dictating ? { dictating: { ...s.dictating, words } } : s)),
      over({ text, said, trouble, again }) {
        const retry = () => {
          if (get().dictating || get().talking) return;
          dictation = mine;
          set({ trouble: undefined });
          again!();
        };
        if (dictation === mine) dictation = undefined;
        ended({
          dictating: undefined,
          // Otherwise what was said about another tab stays.
          trouble: trouble ? { code: trouble, again: again && retry } : get().trouble,
        });
        if (text?.trim()) box.put(text, said);
        // Still talking: the browser listens instead.
        if (fallBack(trouble) && !finishing && box.enabled()) {
          voice.dictate(box);
          set({ trouble: { code: trouble! } });
        }
      },
    });
    dictation = mine;
  },
  /** Ends dictation and writes what was said. */
  finish() {
    finishing = true;
    dictation?.finish();
  },
  /** Ends dictation and throws it away. */
  cancel: () => dictation?.cancel(),
  /** Starts a conversation with a chat. Needs a tap too. */
  talk(chat: number, partner: Partner) {
    const parts = environment();
    if (!parts || !speaker || get().dictating || get().talking) return;
    listens();
    borrower?.stop?.();
    begin();
    place = partner;
    conversation = createConversation({ ...parts, speaker, sayMaths }, partner, {
      phase(phase) {
        set((s) => ({ talking: { chat, phase, muted: s.talking?.muted ?? false, lent: s.talking?.lent } }));
      },
      trouble: (code, again) => set({ trouble: { code, again: again && (() => (set({ trouble: undefined }), again())) } }),
      over(code) {
        conversation = undefined;
        const muted = get().talking?.muted;
        ended({ talking: undefined, trouble: code && { code } });
        if (!fallBack(code)) return;
        // It goes on, with the browser listening.
        voice.talk(chat, partner);
        if (muted) voice.mute();
        set({ trouble: { code: code! } });
      },
    });
  },
  /** Ends a conversation, and what it waits for: a reply that is read, or is about
      to be. One that is still being written goes on. */
  hangUp() {
    conversation?.end();
    voice.stopReading();
  },
  /** Stops the reading, to talk. */
  interrupt: () => conversation?.interrupt(),
  mute() {
    const { talking } = get();
    if (!talking) return;
    set({ talking: { ...talking, muted: !talking.muted } });
    conversation?.mute(!talking.muted);
  },
  /**
   * Reads a reply aloud from its start, or stops when it is the one being read.
   * Needs a tap: browsers insist. `key`: what the conversation knows it by.
   */
  read({ id, key, say }: { id: string; key?: string; say: () => Sentence[] }) {
    if (get().reading?.message === id) return voice.stopReading();
    const sentences = speaker && say();
    if (!sentences?.length) return;
    listens();
    // The microphone would hear it. What was said until now is written down.
    if (get().dictating) voice.finish();
    // What a conversation still had to read of the same reply is read here.
    const giveBack = voice.lend("player", () => voice.stopReading(), conversation?.reads(key));
    speaker!.unlock();
    const { trouble } = get();
    begin();
    // What can be tried again still can.
    set({ reading: { message: id, phase: "preparing" }, trouble: trouble?.again && trouble });
    reading = createReading({ speaker: speaker!, sayMaths }, sentences, {
      sounds: () => set({ reading: { message: id, phase: "speaking" } }),
      over(failed) {
        reading = undefined;
        ended({ reading: undefined, ...(failed && { trouble: { code: "mute" } }) });
        giveBack();
      },
    });
  },
  /** Stops that. With `message` only if it is this one. */
  stopReading(message = get().reading?.message) {
    if (message === get().reading?.message) reading?.stop();
  },
  /**
   * Something on the page records, or plays: a conversation waits until the
   * function this gives is called. Then it goes on with what it was reading
   * aloud, except after a recording (`skip`). Dictation ends when the other one
   * records, so that nobody hears for both. There is one at a time: `stop` is
   * called when another begins, and when the person dictates or talks instead.
   */
  lend(to: "recorder" | "player", stop?: () => void, skip = to === "recorder"): () => void {
    if (to === "recorder" && get().dictating) voice.finish();
    const mine = conversation;
    const back = mine?.lend(skip);
    if (mine) lendings++;
    const mutes = to === "player" ? heardAnyway() : undefined;
    const lent = () => mine && mine === conversation && set((s) => (s.talking ? { talking: { ...s.talking, lent: lendings > 0 } } : s));
    lent();
    // Only now, so that the conversation doesn't get it back in between.
    borrower?.stop?.();
    const me = (borrower = { stop });
    let mineStill = true;
    return () => {
      if (!mineStill) return;
      mineStill = false;
      // Before the conversation opens its microphone.
      mutes?.();
      if (borrower === me) borrower = undefined;
      if (!mine) return;
      lendings--;
      lent();
      back!();
    };
  },
  /** Leaving a chat: its conversation ends, and dictation is written down. */
  leave(chat: number) {
    if (get().talking?.chat === chat) conversation?.end();
    if (get().dictating) voice.finish();
  },
  /** Turns everything off at once: signed out, or the page is closing. */
  stop() {
    dictation?.cancel();
    conversation?.end();
    borrower?.stop?.();
  },
  dismiss: () => set({ trouble: undefined }),
  /** Another voice was chosen in Settings: nothing is heard again in the one before,
      which also says the phrases of languages that have no voice of their own. */
  chosen() {
    kept.clear();
    sayAnew();
  },
  /** How loud the microphone is, 0 to 1, or undefined where that isn't known. */
  level: () => (dictation ?? conversation)?.level(),
  /** When words last arrived in a dictation (ms). */
  wordsAt: () => dictation?.wordsAt() ?? 0,

  register(box: Box) {
    boxes.set(box.id, box);
    return () => void (boxes.get(box.id) === box && boxes.delete(box.id));
  },
  /** What the shortcut does: starts or finishes dictation where the focus is,
      and in a conversation closes or opens the microphone. */
  shortcut() {
    if (get().talking) return voice.mute();
    if (get().dictating) return voice.finish();
    const all = [...boxes.values()].filter((b) => b.enabled());
    const box = all.find((b) => b.root()?.contains(document.activeElement)) ?? all.find((b) => b.main);
    if (box) voice.dictate(box);
  },
};

// The page around it ---------------------------------------------------------------
let lock: Promise<WakeLockSentinel | undefined> | undefined;
/** Only phones stop listening when the screen goes dark. */
async function keepAwake(on: boolean) {
  if (on && suspends) lock ??= navigator.wakeLock?.request("screen").catch(() => undefined);
  else if (!on && lock) {
    const held = lock;
    lock = undefined;
    await (await held)?.release().catch(() => {});
  }
}
channel.addEventListener("message", () => {
  // The browser hears for one tab only, so the newest has it.
  if (get().dictating) {
    voice.finish();
    set({ trouble: { code: "elsewhere" } });
  } else conversation?.fail("elsewhere");
  borrower?.stop?.();
});
const away = () => {
  voice.finish();
  conversation?.fail("away");
  borrower?.stop?.();
};
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  if (suspends) away();
  // Phones may close it without another word.
  used.leave();
});
document.addEventListener("freeze", away);
window.addEventListener("pagehide", () => {
  voice.stop();
  service?.drop?.();
  speaker?.drop?.();
  used.leave();
});
window.addEventListener("online", () => get().trouble?.again?.());

const apple = /Mac|iPhone|iPad/.test(agent);
/** Ctrl+Shift+M, or ⌘⇧M on Apple devices. */
export const isVoiceShortcut = (e: KeyboardEvent) =>
  (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key.toLowerCase() === "m" || e.code === "KeyM");
export const voiceShortcut = apple ? { label: "⌘⇧M", aria: "Meta+Shift+M" } : { label: "Ctrl+Shift+M", aria: "Control+Shift+M" };
