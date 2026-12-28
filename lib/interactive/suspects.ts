// Where a page shares the app's process, some of what it can do still freezes
// the tab (cloud/INTERACTIVE.md, "What is still possible"). Reloading would open the
// chat, and with it the page, and freeze again. So the pages that are running
// are noted while the tab is alive: a note that outlives its tab names the
// pages that didn't let it close, and those wait for a click.
import { preferences } from "@/lib/account";

const NOTES = "learnbetter:interactive-running";
const TAB = "learnbetter:interactive-tab";
const BEAT = 2000;
const STALE = 10_000;
type Notes = Record<string, { at: number; keys: string[] }>;

const running = new Map<string, number>();
const suspects = new Set<string>();
let tab = "";

const read = (): Notes => {
  try {
    return JSON.parse(preferences.getItem(NOTES) || "{}");
  } catch {
    return {};
  }
};
function note() {
  try {
    const notes = read();
    const keys = document.visibilityState === "visible" ? [...running.keys()] : [];
    if (keys.length) notes[tab] = { at: Date.now(), keys };
    else delete notes[tab];
    preferences.setItem(NOTES, JSON.stringify(notes));
  } catch {
    // Without storage there is no protection, but pages still work.
  }
}
function start() {
  if (tab) return;
  try {
    tab = sessionStorage.getItem(TAB) || "";
    if (!tab) sessionStorage.setItem(TAB, (tab = crypto.randomUUID()));
    const notes = read();
    for (const [owner, { at, keys }] of Object.entries(notes))
      if (owner === tab || Date.now() - at > STALE) {
        keys.forEach((k) => suspects.add(k));
        delete notes[owner];
      }
    preferences.setItem(NOTES, JSON.stringify(notes));
  } catch {
    tab ||= "none";
  }
  setInterval(() => running.size && note(), BEAT);
  document.addEventListener("visibilitychange", note);
  addEventListener("pagehide", () => {
    running.clear();
    note();
  });
}
/** Whether this page was running when a tab froze. */
export function isSuspect(key: string) {
  start();
  return suspects.has(key);
}
export const clearSuspect = (key: string) => void suspects.delete(key);
/** Notes a page as running until the returned function is called. */
export function noteRunning(key: string) {
  start();
  running.set(key, (running.get(key) ?? 0) + 1);
  note();
  return () => {
    const n = (running.get(key) ?? 1) - 1;
    if (n) running.set(key, n);
    else running.delete(key);
    note();
  };
}
