"use client";

// Voice, connected to this page: dictation into a text box and conversations
// with a chat. One of them at a time, in one tab at a time. Import `voice` to
// use it and `useVoice` to show it. See cloud/VOICE.md.
import { create } from "zustand";
import { accountId, preferences } from "@/lib/account";
import { browserTranscriber, type Recognition } from "./browser-speech";
import { browserSpeaker } from "./browser-voice";
import { type Conversation, type ConversationPhase, createConversation, type Partner } from "./conversation";
import { createDictation, type Dictation, type DictationPhase, type VoiceEnvironment } from "./dictation";
import { canShareMic, openMic } from "./mic";
import type { Speaker, Transcriber, Trouble } from "./types";

export type { Partner } from "./conversation";
export type { Trouble } from "./types";

type VoiceState = {
  /** The text box being dictated into, by its id. */
  dictating?: { box: string; phase: DictationPhase };
  /** The chat being talked with, by its session's uid. */
  talking?: { chat: number; phase: ConversationPhase; muted: boolean };
  /** What went wrong, until it is dismissed or voice is used again. */
  trouble?: { code: Trouble; again?: () => void };
  /** Shown once: where the sound goes. */
  note: boolean;
};
const store = create<VoiceState>()(() => ({ note: false }));
export const useVoice = store;
const set = store.setState;
const get = store.getState;

// What this browser offers -----------------------------------------------------
const agent = navigator.userAgent;
/** Phones and tablets suspend a page, and its microphone, when it's out of sight. */
const suspends = matchMedia("(pointer: coarse)").matches;

/** What turns speech into text here. Another service would come first. */
function findTranscriber(): Transcriber | undefined {
  const speech = window as unknown as Record<"SpeechRecognition" | "webkitSpeechRecognition", (new () => Recognition) | undefined>;
  const Recognition = speech.SpeechRecognition || speech.webkitSpeechRecognition;
  return Recognition && browserTranscriber({ Recognition, phrases: /Android/i.test(agent) });
}
const transcriber = findTranscriber();
const speaker: Speaker | undefined =
  "speechSynthesis" in window && "SpeechSynthesisUtterance" in window ? browserSpeaker(speechSynthesis, SpeechSynthesisUtterance, navigator.language) : undefined;
const environment: VoiceEnvironment | undefined = transcriber && {
  transcriber,
  openMic,
  shares: !transcriber.ownMic || canShareMic(),
};

// The one thing under way --------------------------------------------------------
/** A text box that takes dictation. */
export type Box = {
  id: string;
  /** The element around it: the shortcut dictates where the focus is. */
  root: () => HTMLElement | null;
  enabled: () => boolean;
  /** The one the shortcut uses when the focus is nowhere in particular. */
  main?: boolean;
  put: (text: string) => void;
};
const boxes = new Map<string, Box>();
let dictation: Dictation | undefined;
let conversation: Conversation | undefined;

const channel = new BroadcastChannel("fillament-voice-" + accountId);
function begin() {
  channel.postMessage("on");
  void keepAwake(true);
  set({ trouble: undefined, note: false });
}
const seen = "fillament:voice-note";
/** Once it listens for the first time, a note says where the sound goes. */
function tellOnce(phase: string) {
  if (phase !== "listening" || preferences.getItem(seen)) return;
  preferences.setItem(seen, "1");
  set({ note: true });
}
function ended(patch: Partial<VoiceState>) {
  void keepAwake(false);
  set({ note: false, ...patch });
}

export const voice = {
  canDictate: !!environment,
  canTalk: !!environment && !!speaker,
  /** Records for a text box. Needs the person's own action: browsers insist. */
  dictate(box: Box) {
    if (!environment || get().dictating || get().talking || !box.enabled()) return;
    begin();
    // The box may be gone when the words arrive, but it still knows its text.
    const mine: Dictation = createDictation(environment, {
      phase(phase) {
        set({ dictating: { box: box.id, phase } });
        tellOnce(phase);
      },
      over({ text, trouble, again }) {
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
        if (text?.trim()) box.put(text);
      },
    });
    dictation = mine;
  },
  /** Ends dictation and writes what was said. */
  finish: () => dictation?.finish(),
  /** Ends dictation and throws it away. */
  cancel: () => dictation?.cancel(),
  /** Starts a conversation with a chat. Needs a tap too. */
  talk(chat: number, partner: Partner) {
    if (!environment || !speaker || get().dictating || get().talking) return;
    begin();
    conversation = createConversation({ ...environment, speaker }, partner, {
      phase(phase) {
        set((s) => ({ talking: { chat, phase, muted: s.talking?.muted ?? false } }));
        tellOnce(phase);
      },
      trouble: (code, again) => set({ trouble: { code, again: again && (() => (set({ trouble: undefined }), again())) } }),
      over(code) {
        conversation = undefined;
        ended({ talking: undefined, trouble: code && { code } });
      },
    });
  },
  /** Ends a conversation. A reply under way goes on. */
  hangUp: () => conversation?.end(),
  /** Stops the reading, to talk. */
  interrupt: () => conversation?.interrupt(),
  mute() {
    const { talking } = get();
    if (!talking) return;
    set({ talking: { ...talking, muted: !talking.muted } });
    conversation?.mute(!talking.muted);
  },
  /** Leaving a chat: its conversation ends, and dictation is written down. */
  leave(chat: number) {
    if (get().talking?.chat === chat) conversation?.end();
    if (get().dictating) dictation?.finish();
  },
  /** Turns everything off at once: signed out, or the page is closing. */
  stop() {
    dictation?.cancel();
    conversation?.end();
  },
  dismiss: () => set({ trouble: undefined }),
  closeNote: () => set({ note: false }),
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
    dictation?.finish();
    set({ trouble: { code: "elsewhere" } });
  } else conversation?.fail("elsewhere");
});
const away = () => {
  dictation?.finish();
  conversation?.fail("away");
};
document.addEventListener("visibilitychange", () => document.hidden && suspends && away());
document.addEventListener("freeze", away);
window.addEventListener("pagehide", () => voice.stop());
window.addEventListener("online", () => get().trouble?.again?.());

const apple = /Mac|iPhone|iPad/.test(agent);
/** Ctrl+Shift+M, or ⌘⇧M on Apple devices. */
export const isVoiceShortcut = (e: KeyboardEvent) =>
  (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key.toLowerCase() === "m" || e.code === "KeyM");
export const voiceShortcut = apple ? { label: "⌘⇧M", aria: "Meta+Shift+M" } : { label: "Ctrl+Shift+M", aria: "Control+Shift+M" };
