"use client";

// The app's microphone switch, connected to this page. There is one, whatever
// the view: import `voice` to use it and `useVoice` to show it.
import { create, useStore } from "zustand";
import { accountId, preferences } from "@/lib/account";
import { openMeter, canMeter } from "./level";
import { createListener, type Recognition, type VoiceState } from "./listener";

export { saidFor, waiting, type Said, type VoiceState } from "./listener";

const agent = navigator.userAgent;
/** Phones and tablets suspend a page, and its microphone, when it's out of sight. */
const suspends = matchMedia("(pointer: coarse)").matches;

let lock: Promise<WakeLockSentinel | undefined> | undefined;
/** Only phones stop listening when the screen goes dark. */
async function keepAwake(on: boolean) {
  if (on && suspends && !document.hidden) {
    const held = await lock;
    if (!held || held.released) lock = navigator.wakeLock?.request("screen").catch(() => undefined);
  } else if (!on && lock) {
    const held = lock;
    lock = undefined;
    await (await held)?.release().catch(() => {});
  }
}

const speech = window as unknown as Record<"SpeechRecognition" | "webkitSpeechRecognition", (new () => Recognition) | undefined>;
export const voice = createListener({
  Recognition: speech.SpeechRecognition || speech.webkitSpeechRecognition,
  phrases: /Android/i.test(agent),
  openMeter: canMeter() ? openMeter : undefined,
  keepAwake: (on) => void keepAwake(on),
});
export const useVoice = <T>(select: (s: VoiceState) => T) => useStore(voice.store, select);

// Trouble that is over -------------------------------------------------------
window.addEventListener("online", () => voice.resume());
navigator.mediaDevices?.addEventListener?.("devicechange", () => voice.resume());
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) voice.resume();
  else if (suspends) voice.away();
});
// A computer that sleeps, or a tab the browser freezes to save memory.
document.addEventListener("freeze", () => voice.away());
document.addEventListener("resume", () => voice.resume());
// Closing the page. If the browser brings it back, voice stays off.
window.addEventListener("pagehide", () => voice.stop({ now: true }));

// Another tab. The browser hears for one of them only, so the newest has it.
const channel = new BroadcastChannel("fillament-voice-" + accountId);
channel.addEventListener("message", () => {
  if (voice.store.getState().status !== "off") voice.stop({ now: true, error: "elsewhere" });
});
voice.store.subscribe((now, before) => {
  if (before.status === "off" && now.status === "starting") channel.postMessage("on");
});

// Shown once: where the browser sends the sound -----------------------------
const noteKey = "fillament:voice-note";
/** Whether that note is open. */
export const useVoiceNote = create(() => false);
export const closeNote = () => useVoiceNote.setState(false);
voice.store.subscribe(({ status }) => {
  if (status === "off") closeNote();
  else if (status === "listening" && !preferences.getItem(noteKey)) {
    preferences.setItem(noteKey, "1");
    useVoiceNote.setState(true);
  }
});

const apple = /Mac|iPhone|iPad/.test(agent);
/** Ctrl+Shift+M, or ⌘⇧M on Apple devices, turns voice on and off. */
export const isVoiceShortcut = (e: KeyboardEvent) =>
  (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key.toLowerCase() === "m" || e.code === "KeyM");
export const voiceShortcut = apple
  ? { label: "⌘⇧M", aria: "Meta+Shift+M" }
  : { label: "Ctrl+Shift+M", aria: "Control+Shift+M" };
