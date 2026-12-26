// What is drawn and not sent yet: one pad for each chat, kept in this browser.
// It goes with the next message or answer, whichever is sent first. The editor
// keeps its own pad up to date; everything else reads it from here.
import { useEffect, useSyncExternalStore } from "react";
import { accountId, scopeOf } from "@/lib/account";
import type { DrawingTurn } from "@/lib/schema/chat";

/** An element of a drawing, as far as this app looks at it. */
export type Mark = {
  id: string;
  type: string;
  x: number;
  y: number;
  height: number;
  isDeleted?: boolean;
  text?: string;
  originalText?: string;
};
export type PadDraft = {
  scene: readonly Mark[];
  /** As it is sent: dark ink on white paper, a PNG as a data URL. */
  picture: { src: string; w: number; h: number };
  /** Text typed on it, in reading order. */
  text: string;
  /** The editable drawing, gzipped and base64-encoded. Left out when large. */
  packed?: string;
  /** The accent colour in the picture. Drawings from before colours followed the theme have none. */
  accent?: string;
  /** Its colours that aren't of the list, as "$#rrggbb". */
  custom?: string[];
};
export type PadState = {
  /** False while the pad is being read from the browser's storage. */
  ready: boolean;
  draft?: PadDraft;
  /** There is something on the open canvas, perhaps not in the draft yet. */
  marked?: boolean;
  /** Kept back: it stays on the pad when something is sent. */
  out?: boolean;
};
/** The mounted editor, for whoever needs its latest state or wants to change it. */
export type LivePad = {
  key: string;
  /** Finishes what is being typed or rendered and stores it. */
  flush(): Promise<void>;
  /** Shows another drawing, or an empty canvas. */
  show(draft?: PadDraft): void;
  /** Empties the canvas, which Undo brings back. */
  clear(): void;
};

const pads = new Map<string, PadState>();
const listeners = new Set<() => void>();
let live: LivePad | undefined;
const changed = () => listeners.forEach((l) => l());

export const chatPad = (chatId?: string) => (chatId ?? "new") + "/message";

// Storage ---------------------------------------------------------------------
type Stored = PadDraft & { out?: boolean };
/** What was stored while a drawing was sent with pictures of earlier versions. */
type Older = { saved: { scene: Mark[] }; work: { shots: { src: string; w: number; h: number }[]; text: string; scene?: string } };
export function current(stored: Stored | Older): Stored {
  if (!("work" in stored)) return stored;
  const { shots, text, scene } = stored.work;
  const { src, w, h } = shots.at(-1)!;
  return { scene: stored.saved.scene, picture: { src, w, h }, text, ...(scene ? { packed: scene } : {}) };
}

let database: Promise<IDBDatabase> | undefined;
const openDatabase = () =>
  (database ??= new Promise((resolve, reject) => {
    // Its first name, so that drawings started before are found.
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
    // Without storage, say in a private window, drawings last as long as the page.
    console.warn("drawing storage", e);
  }
}
function store(key: string) {
  const { draft, out } = pads.get(key) ?? none;
  void storage("readwrite", (drafts) => (draft ? drafts.put({ ...draft, ...(out ? { out } : {}) }, key) : drafts.delete(key)));
}
const inChat = (key: string) => {
  const prefix = key.slice(0, key.indexOf("/") + 1);
  return IDBKeyRange.bound(prefix, prefix + "￿");
};

async function read(key: string) {
  if (pads.has(key)) return;
  pads.set(key, { ready: false });
  let found = await storage<Stored | Older>("readonly", (drafts) => drafts.get(key));
  if (!found) {
    // Every question used to have a pad of its own.
    const [other] = (await storage<IDBValidKey[]>("readonly", (drafts) => drafts.getAllKeys(inChat(key)))) ?? [];
    if (other) {
      found = await storage<Stored | Older>("readonly", (drafts) => drafts.get(other));
      if (found) await storage("readwrite", (drafts) => drafts.put(found, key));
      await storage("readwrite", (drafts) => drafts.delete(other));
    }
  }
  if (pads.get(key)?.ready) return;
  const { out, ...draft } = found ? current(found) : {};
  pads.set(key, { ready: true, ...(found ? { draft: draft as PadDraft } : {}), out });
  changed();
}

// The pads --------------------------------------------------------------------
const none: PadState = { ready: false };
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export function usePad(key: string): PadState {
  useEffect(() => void read(key), [key]);
  return useSyncExternalStore(
    subscribe,
    () => pads.get(key) ?? none,
    () => none,
  );
}
/** Whether something on this pad goes with the next message or answer. */
export const goesAlong = ({ draft, marked, out }: PadState) => !out && !!(draft || marked);

export function setDraft(key: string, draft?: PadDraft) {
  const before = pads.get(key);
  const marked = live?.key === key && before?.marked;
  // An emptied pad starts over.
  pads.set(key, { ready: true, draft, marked, out: !!(draft || marked) && before?.out });
  store(key);
  changed();
}
export function setMarked(key: string, marked: boolean) {
  const pad = pads.get(key) ?? none;
  if (!!pad.marked === marked) return;
  pads.set(key, { ...pad, marked });
  changed();
}
/** Keeps the drawing back, or lets it go along again. */
export function leaveOut(key: string, out: boolean) {
  pads.set(key, { ...(pads.get(key) ?? none), out });
  store(key);
  changed();
}
/** Puts another drawing on a pad, on the canvas too when it is open. */
export function replaceDraft(key: string, draft?: PadDraft) {
  setDraft(key, draft);
  if (live?.key === key) live.show(draft);
}
/** What is on a pad now, its last marks included. */
export async function latestDraft(key: string): Promise<PadDraft | undefined> {
  if (live?.key === key) await live.flush();
  return pads.get(key)?.draft;
}
/** What is to be sent now, with its last marks in, if there is anything. */
export async function takeDrawing(key: string): Promise<PadDraft | undefined> {
  return pads.get(key)?.out ? undefined : latestDraft(key);
}
/** The drawing has been sent: an empty pad for the next one. */
export function clearDraft(key: string) {
  if (live?.key === key) live.clear();
  setMarked(key, false);
  setDraft(key);
}
/** A drawing that wasn't taken comes back, under whatever was drawn since. */
export async function giveBack(key: string, draft: PadDraft) {
  const since = await latestDraft(key);
  if (!since) return replaceDraft(key, draft);
  const { render } = await import("./render");
  const newer = new Set(since.scene.map((m) => m.id));
  replaceDraft(key, await render([...draft.scene.filter((m) => !newer.has(m.id)), ...since.scene]));
}
/** A new chat has its id: what was drawn meanwhile belongs to it. */
export function moveDraft(from: string, to: string) {
  const pad = pads.get(from);
  if (live?.key === from) live = { ...live, key: to };
  if (pad) pads.set(to, pad);
  pads.set(from, { ready: true });
  store(to);
  store(from);
  changed();
}
export function forgetDrafts(chatId: string) {
  const prefix = chatId + "/";
  for (const key of pads.keys()) if (key.startsWith(prefix)) pads.delete(key);
  void storage("readwrite", (drafts) => drafts.delete(inChat(prefix)));
  changed();
}
export function setLive(pad?: LivePad) {
  if (live && live.key !== pad?.key) setMarked(live.key, false);
  live = pad;
}

export const drawingTurn = ({ picture, text, packed, accent, custom }: PadDraft): DrawingTurn => ({
  images: [{ data: picture.src.slice(picture.src.indexOf(",") + 1) }],
  ...(text ? { text } : {}),
  ...(packed ? { scene: packed } : {}),
  ...(accent ? { accent } : {}),
  ...(custom ? { custom } : {}),
});
