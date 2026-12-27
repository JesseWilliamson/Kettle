// What is drawn or plotted: one pad of each kind for each chat, kept in this
// browser. It goes with the next message or answer, whichever is sent first,
// stays where it is, and goes again once it has changed. The editor keeps its own pad up to date; everything else reads
// it from here. The plots' pads are in lib/plot/drafts.ts.
import { useEffect, useSyncExternalStore } from "react";
import { accountId, scopeOf } from "@/lib/account";
import type { DrawingTurn } from "@/lib/schema/chat";
import type { Frame } from "./board";
import type { TeachersMark } from "./hand";
import type { Box } from "./place";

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
/** What is sent of a pad, whatever is on it. */
export type Sendable = {
  /** As it is sent: dark ink on white paper, a PNG as a data URL. */
  picture: { src: string; w: number; h: number };
  /** A drawing: text typed on it, in reading order. A plot: what is on it (lib/plot/describe.ts). */
  text: string;
  /** What can be opened again, gzipped and base64-encoded. Left out when large. */
  packed?: string;
  /** The accent colour in the picture. Drawings from before colours followed the theme have none. */
  accent?: string;
  /** Its colours that aren't of the list, as "$#rrggbb". */
  custom?: string[];
  /** There is a photo on it, whose colours stay. */
  photo?: true;
};
export type PadDraft = Sendable & {
  scene: readonly Mark[];
  /** Where the picture begins on the board, and how many of its pixels a unit takes: of the last one the person sent or is about to. */
  frame?: Frame;
};
export type PadState<Draft = PadDraft> = {
  /** False while the pad is being read from the browser's storage. */
  ready: boolean;
  draft?: Draft;
  /** There is something on the open canvas, perhaps not in the draft yet. */
  marked?: boolean;
  /** Kept back: it stays on the pad when something is sent. */
  out?: boolean;
  /** It went with a message, and nothing on it has changed since. Only for pads that aren't emptied then. */
  sent?: boolean;
};
/** The mounted editor, for whoever needs its latest state or wants to change it. */
export type LivePad<Draft = PadDraft> = {
  key: string;
  /** Finishes what is being typed or rendered and stores it. */
  flush(): Promise<void>;
  /** Shows another drawing, or an empty canvas. */
  show(draft?: Draft): void;
};

export const chatPad = (chatId?: string) => (chatId ?? "new") + "/message";
const inChat = (key: string) => {
  const prefix = key.slice(0, key.indexOf("/") + 1);
  return IDBKeyRange.bound(prefix, prefix + "￿");
};

/** What is kept beside a draft. */
type Flags = { out?: boolean; sent?: boolean };
const none: PadState<never> = { ready: false };

/** The pads of one kind, by key, and their place in the browser's storage. */
export function createPads<Draft extends object, Live extends LivePad<Draft> = LivePad<Draft>>({
  database: name,
  revive,
  adopt,
  stays = false,
}: {
  database: string;
  /** What was stored, as it is now. */
  revive(stored: unknown): Draft & Flags;
  /** Finds the draft of a pad that has none under its own key. */
  adopt?(key: string, storage: Ask): Promise<unknown>;
  /** It isn't emptied when it is sent, and its editor says what has changed and not what there is. */
  stays?: boolean;
}) {
  type State = PadState<Draft>;
  const pads = new Map<string, State>();
  const listeners = new Set<() => void>();
  let live: Live | undefined;
  const changed = () => listeners.forEach((l) => l());
  const state = (key: string): State => pads.get(key) ?? none;

  // Storage -------------------------------------------------------------------
  let database: Promise<IDBDatabase> | undefined;
  const openDatabase = () =>
    (database ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(scopeOf(accountId) + name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("drafts");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }));
  const storage: Ask = async (mode, run) => {
    try {
      const db = await openDatabase();
      return await new Promise((resolve, reject) => {
        const request = run(db.transaction("drafts", mode).objectStore("drafts"));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } catch (e) {
      // Without storage, say in a private window, drafts last as long as the page.
      console.warn("drawing storage", e);
    }
  };
  function store(key: string) {
    const { draft, out, sent } = state(key);
    void storage("readwrite", (drafts) => (draft ? drafts.put({ ...draft, ...(out ? { out } : {}), ...(sent ? { sent } : {}) }, key) : drafts.delete(key)));
  }
  /** Reads a pad from storage, the first time it is asked for. */
  async function read(key: string) {
    if (pads.has(key)) return;
    pads.set(key, { ready: false });
    const found = (await storage("readonly", (drafts) => drafts.get(key))) ?? (await adopt?.(key, storage));
    if (pads.get(key)?.ready) return;
    if (!found) pads.set(key, { ready: true });
    else {
      const { out, sent, ...draft } = revive(found);
      pads.set(key, { ready: true, draft: draft as unknown as Draft, out, ...(sent ? { sent } : {}) });
    }
    changed();
  }

  // The pads ------------------------------------------------------------------
  const subscribe = (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  };
  function use(key: string): State {
    useEffect(() => void read(key), [key]);
    return useSyncExternalStore(
      subscribe,
      () => state(key),
      () => none,
    );
  }
  /** Whether something on this pad goes with the next message or answer. */
  const goesAlong = ({ draft, marked, out, sent }: State) => !out && !sent && !!(draft || marked);

  function set(key: string, draft?: Draft) {
    const before = pads.get(key);
    const marked = !stays && live?.key === key && before?.marked;
    // An emptied pad starts over.
    pads.set(key, { ready: true, draft, marked, out: !!(draft || marked) && before?.out });
    store(key);
    changed();
  }
  function setMarked(key: string, marked: boolean) {
    const { sent, ...pad } = state(key);
    if (!!pad.marked === marked) return;
    pads.set(key, { ...pad, marked, ...(sent && !marked ? { sent } : {}) });
    changed();
  }
  /** Keeps what is on it back, or lets it go along again. */
  function leaveOut(key: string, out: boolean) {
    pads.set(key, { ...state(key), out });
    store(key);
    changed();
  }
  /** Puts something else on a pad, on the canvas too when it is open. */
  function replace(key: string, draft?: Draft) {
    set(key, draft);
    if (live?.key === key) live.show(draft);
  }
  /** What is on a pad now, its last marks included. */
  async function latest(key: string): Promise<Draft | undefined> {
    if (live?.key === key) await live.flush();
    return pads.get(key)?.draft;
  }
  /** What is to be sent now, with its last marks in, if there is anything. */
  async function take(key: string): Promise<Draft | undefined> {
    const { out, sent } = state(key);
    return out || sent ? undefined : latest(key);
  }
  /** It was sent, and stays on the pad. Whatever is newer than `what` still has to go. */
  function markSent(key: string, what = state(key).draft) {
    const { draft, marked } = state(key);
    if (!draft || marked || draft !== what) return;
    pads.set(key, { ready: true, draft, sent: true });
    store(key);
    changed();
  }
  /** A new chat has its id: what was put on its pad meanwhile belongs to it. */
  function move(from: string, to: string) {
    const pad = pads.get(from);
    if (live?.key === from) live = { ...live, key: to };
    if (pad) pads.set(to, pad);
    pads.set(from, { ready: true });
    store(to);
    store(from);
    changed();
  }
  function forget(chatId: string) {
    const prefix = chatId + "/";
    for (const key of pads.keys()) if (key.startsWith(prefix)) pads.delete(key);
    void storage("readwrite", (drafts) => drafts.delete(inChat(prefix)));
    changed();
  }
  function setLive(pad?: Live) {
    if (live && live.key !== pad?.key) setMarked(live.key, false);
    live = pad;
  }
  return { read, state, use, goesAlong, set, setMarked, leaveOut, replace, latest, take, markSent, move, forget, setLive, live: () => live };
}
/** One request to the drafts in storage. */
type Ask = (mode: IDBTransactionMode, run: (drafts: IDBObjectStore) => IDBRequest) => Promise<any>;

// The drawings ----------------------------------------------------------------
/** What was stored while a drawing was sent with pictures of earlier versions. */
type Older = { saved: { scene: Mark[] }; work: { shots: { src: string; w: number; h: number }[]; text: string; scene?: string } };
export function current(stored: (PadDraft & Flags) | Older): PadDraft & Flags {
  if (!("work" in stored)) return stored;
  const { shots, text, scene } = stored.work;
  const { src, w, h } = shots.at(-1)!;
  return { scene: stored.saved.scene, picture: { src, w, h }, text, ...(scene ? { packed: scene } : {}) };
}

type LiveDrawing = LivePad & {
  /** Empties the canvas, which Undo brings back. */
  clear(): void;
  /** What is on it now. */
  scene(): readonly Mark[];
  /** What is at a place of the window, and where that is on the board. */
  at(x: number, y: number): { ids: string[]; place: [number, number] } | undefined;
  /** The part of it that is on the screen and not under the controls. */
  seen(): Box;
  /** It has loaded and shows its drawing. */
  ready(): boolean;
  /** Waits while a stroke or a word is being made. */
  idle(): Promise<void>;
  /** The teacher's marks, added and taken off: one step to undo. */
  put(add: readonly TeachersMark[], gone: readonly string[]): void;
  /** Hides all of the teacher's marks, shows them again or takes them off, for the person. */
  teachers(what: "hide" | "show" | "remove"): void;
  /** Brings elements into view, unless they are; `go` in any case. While the person is at it, it only offers to, unless they `asked`. */
  look(ids: readonly string[], go: boolean, asked?: boolean): void;
};
const pads = createPads<PadDraft, LiveDrawing>({
  // Its first name, so that drawings started before are found.
  database: "thinkpad",
  revive: (stored) => current(stored as PadDraft | Older),
  // Every question used to have a pad of its own.
  async adopt(key, storage) {
    const [other] = (await storage("readonly", (drafts) => drafts.getAllKeys(inChat(key)))) ?? [];
    if (!other) return;
    const found = await storage("readonly", (drafts) => drafts.get(other));
    if (found) await storage("readwrite", (drafts) => drafts.put(found, key));
    await storage("readwrite", (drafts) => drafts.delete(other));
    return found;
  },
  stays: true,
});
export const drawings = {
  ...pads,
  /**
   * A new draft. If only the teacher has changed the board, and not the person
   * (`theirs`), it needn't be sent, and the picture that is known stays the one
   * before. `show` puts it on the open canvas as well.
   */
  drawn(key: string, draft: PadDraft | undefined, theirs: boolean, show = false) {
    const { sent, draft: before } = pads.state(key);
    const quiet = !theirs && (!!sent || !before);
    const { frame, ...rest } = draft ?? {};
    const known = quiet ? before?.frame : frame;
    pads[show ? "replace" : "set"](key, draft && ({ ...rest, ...(known ? { frame: known } : {}) } as PadDraft));
    if (quiet) pads.markSent(key);
  },
};
export const {
  use: usePad,
  goesAlong,
  set: setDraft,
  setMarked,
  leaveOut,
  replace: replaceDraft,
  latest: latestDraft,
  take: takeDrawing,
  move: moveDraft,
  forget: forgetDrafts,
  setLive,
} = drawings;

/** An empty pad, for the next question of a practice session or the next drawing in a note. */
export function clearDraft(key: string) {
  const live = drawings.live();
  if (live?.key === key) live.clear();
  setMarked(key, false);
  setDraft(key);
}
/** A message with it wasn't taken, so it goes with the next one, unless there is something newer to go. */
export function giveBack(key: string, draft: PadDraft) {
  const now = pads.state(key);
  if (now.marked || (now.draft && !now.sent)) return;
  // The open whiteboard needn't be told when it is the one it shows.
  if (now.draft === draft) setDraft(key, draft);
  else replaceDraft(key, draft);
}

/** As it goes to the server; see lib/schema/chat.ts. */
export const drawingTurn = ({ picture, text, packed, accent, custom, photo }: Sendable): DrawingTurn => ({
  images: [{ data: picture.src.slice(picture.src.indexOf(",") + 1) }],
  ...(text ? { text } : {}),
  ...(packed ? { scene: packed } : {}),
  ...(accent ? { accent } : {}),
  ...(custom ? { custom } : {}),
  ...(photo ? { photo } : {}),
});
