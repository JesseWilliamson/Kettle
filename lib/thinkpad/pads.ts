// Drafts on the thinkpad: one per chat's message box and one per open
// question, kept in this browser until sent or discarded. Editor.tsx keeps the
// open one up to date; everything else reads it from here.
import { useEffect, useSyncExternalStore } from "react";
import type { SavedMoments } from "./snapshots";
import { preferences, scopeOf, accountId } from "@/lib/account";
import type { DrawingTurn } from "@/lib/schema/chat";
import type { Shot, Work } from "./types";

export type PadDraft = {
  saved: SavedMoments;
  /** The pictures and text as they would be sent. */
  work: Work;
};
export type PadState = {
  /** False while the draft is being read from the browser's storage. */
  ready: boolean;
  draft?: PadDraft;
  /** There is something on the open canvas, perhaps not in the draft yet. */
  marked?: boolean;
};
/** The mounted editor, for whoever needs its latest state or wants to change it. */
export type LivePad = {
  key: string;
  /** Finishes what is being typed or rendered and stores it. */
  flush(): Promise<void>;
  /** Shows another draft, or an empty canvas. */
  show(draft?: PadDraft): void;
};

const pads = new Map<string, PadState>();
const listeners = new Set<() => void>();
let open: { key: string; from: Element | null } | undefined;
let live: LivePad | undefined;
const changed = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export const chatPad = (chatId?: string) => (chatId ?? "new") + "/message";
export const questionPad = (chatId: string | undefined, questionId: string) => (chatId ?? "new") + "/" + questionId;

// Storage ---------------------------------------------------------------------
let database: Promise<IDBDatabase> | undefined;
const openDatabase = () =>
  (database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(scopeOf(accountId) + "thinkpad", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("drafts");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
async function storage<T = unknown>(
  mode: IDBTransactionMode,
  run: (drafts: IDBObjectStore) => IDBRequest,
): Promise<T | undefined> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const request = run(db.transaction("drafts", mode).objectStore("drafts"));
      request.onsuccess = () => resolve(request.result as T);
      request.onerror = () => reject(request.error);
    });
  } catch (e) {
    // Without storage, say in a private window, drafts last as long as the page.
    console.warn("thinkpad storage", e);
  }
}
const store = (key: string, draft?: PadDraft) =>
  void storage("readwrite", (drafts) => (draft ? drafts.put(draft, key) : drafts.delete(key)));

async function read(key: string) {
  if (pads.has(key)) return;
  pads.set(key, { ready: false });
  const draft = await storage<PadDraft | undefined>("readonly", (drafts) => drafts.get(key));
  if (pads.get(key)?.ready) return;
  pads.set(key, { ready: true, draft });
  changed();
}

// Drafts ----------------------------------------------------------------------
const none: PadState = { ready: false };
export function usePad(key: string): PadState {
  useEffect(() => void read(key), [key]);
  return useSyncExternalStore(
    subscribe,
    () => pads.get(key) ?? none,
    () => none,
  );
}
export function setDraft(key: string, draft?: PadDraft) {
  pads.set(key, { ready: true, draft, marked: live?.key === key && pads.get(key)?.marked });
  store(key, draft);
  changed();
}
export function setMarked(key: string, marked: boolean) {
  const pad = pads.get(key) ?? none;
  if (!!pad.marked === marked) return;
  pads.set(key, { ...pad, marked });
  changed();
}
/** Replaces a draft, on the canvas too when it is open. */
export function replaceDraft(key: string, draft?: PadDraft) {
  setDraft(key, draft);
  if (live?.key === key) live.show(draft);
}
export const currentDraft = (key: string) => pads.get(key)?.draft;
/** Whether finishDraft() could return something. */
export const padInUse = (key: string) => live?.key === key || !!currentDraft(key);
/** The draft with its last marks in, ready to send. */
export async function finishDraft(key: string): Promise<PadDraft | undefined> {
  if (live?.key === key) await live.flush();
  return currentDraft(key);
}
/** Empties a pad. The returned function brings the drawing back. */
export async function discardDraft(key: string): Promise<() => void> {
  if (live?.key === key) await live.flush();
  const draft = currentDraft(key);
  replaceDraft(key);
  return () => replaceDraft(key, draft);
}
/** A sent drawing is no longer a draft. */
export function clearDraft(key: string) {
  // Emptied first, or closing would save it once more.
  if (live?.key === key) live.show();
  if (open?.key === key) closePad();
  setDraft(key);
}
/** A new chat has its id: what was drawn meanwhile belongs to it. */
export function moveDraft(from: string, to: string) {
  const draft = pads.get(from)?.draft;
  if (draft) setDraft(to, draft);
  setDraft(from);
  if (open?.key === from) open = { ...open, key: to };
  if (live?.key === from) live = { ...live, key: to };
  changed();
}
export function forgetDrafts(chatId: string) {
  const prefix = chatId + "/";
  for (const key of pads.keys()) if (key.startsWith(prefix)) pads.delete(key);
  void storage("readwrite", (drafts) => drafts.delete(IDBKeyRange.bound(prefix, prefix + "￿")));
  changed();
}

// The open pad ------------------------------------------------------------------
export const useOpenPad = () =>
  useSyncExternalStore(
    subscribe,
    () => open?.key,
    () => undefined,
  );
export function openPad(key: string) {
  if (open?.key === key) return;
  open = { key, from: document.activeElement };
  changed();
}
export function closePad() {
  const from = open?.from;
  open = undefined;
  changed();
  // After the chat behind it can take the focus again.
  requestAnimationFrame(() => {
    if (
      from instanceof HTMLElement &&
      from.isConnected &&
      (!document.activeElement || document.activeElement === document.body)
    )
      from.focus({ preventScroll: true });
  });
}
export function setLive(pad?: LivePad) {
  if (live && live.key !== pad?.key) setMarked(live.key, false);
  live = pad;
}

// Pictures of work in progress ---------------------------------------------------
const stepsKey = "thinkpad:earlier-versions";
export const useSteps = () => useSyncExternalStore(subscribe, sendsSteps, () => true);
export const sendsSteps = () => preferences.getItem(stepsKey) !== "off";
export function setSteps(on: boolean) {
  preferences.setItem(stepsKey, on ? "on" : "off");
  changed();
}
/** Exactly the pictures that go: all of them, or only the finished one. */
export const shotsToSend = (work: Work, steps = sendsSteps()): Shot[] => (steps ? work.shots : work.shots.slice(-1));
export const drawingTurn = (work: Work): DrawingTurn => ({
  images: shotsToSend(work).map(({ src, at, change }) => ({
    data: src.slice(src.indexOf(",") + 1),
    at,
    ...(change ? { change } : {}),
  })),
  ...(work.text ? { text: work.text } : {}),
  ...(work.scene ? { scene: work.scene } : {}),
});
