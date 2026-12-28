// The notes, written here or imported. Words live here, outside React, so saving goes
// on while another view is open. Each change is
//   1. kept in this browser (a draft) until the server has it, and
//   2. saved shortly after, naming the version it was made from.
// A failed save is retried. When the note changed somewhere else, or was
// deleted there, nothing is overwritten and the person chooses.
import { create } from "zustand";
import { dismiss, toast } from "@/components/toaster";
import { preferences } from "./account";
import { api, ApiError, failure, type Note, type NoteSummary } from "./api";
import { getRoute, navigate } from "./route";
import { aliasesOf, propertyOf, splitFront } from "./editor/front";
import { scan } from "./editor/scan";
import { noteName, titleLimit, type NoteFile, type NoteVersion } from "./schema/notes";
import { getApp, loadGraph, startedJob } from "./store";

type Words = { title: string; text: string };
export type Doc = Words & {
  id: string;
  /** The version these words were changed from; 0 before the first save. */
  rev: number;
  createdAt?: string;
  updatedAt?: string;
  /** Where it was imported from. */
  file?: NoteFile;
  /** Earlier versions that are kept, newest first. */
  versions?: NoteVersion[];
  /** It is a row of this database (lib/databases.ts), which has its title. */
  database?: string;
  load: "loading" | "ready" | "missing" | "failed";
  save: "saved" | "unsaved" | "saving" | "failed" | "conflict" | "gone";
  error?: string;
  /** In a conflict: the note as it is on the server. */
  theirs?: Note;
};
/** `fresh` is the note that /note shows, until it has words and an address. */
type State = { docs: Record<string, Doc>; list?: NoteSummary[]; listError?: string; hidden: string[]; fresh: string };

const base62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
function newId() {
  let id = "note_";
  while (id.length < 17) {
    const [n] = crypto.getRandomValues(new Uint8Array(1));
    if (n < 248) id += base62[n % 62];
  }
  return id;
}
const blank = (id: string): Doc => ({ id, title: "", text: "", rev: 0, load: "ready", save: "saved" });

export const useNotes = create<State>()(() => ({ docs: {}, hidden: [], fresh: newId() }));
const { getState: get, setState: set } = useNotes;
const patch = (id: string, change: Partial<Doc>) =>
  set((s) => (s.docs[id] ? { docs: { ...s.docs, [id]: { ...s.docs[id], ...change } } } : s));
const drop = (id: string) =>
  set((s) => {
    const { [id]: _, ...docs } = s.docs;
    return { docs };
  });
const dirty = (doc?: Doc) => !!doc && doc.save !== "saved";

/** Open editors. They write a note's text out a moment after a change; this
    asks for what is still missing. */
const pens = new Map<string, () => void>();
export function holdPen(id: string, flush: () => void) {
  pens.set(id, flush);
  return () => void (pens.get(id) === flush && pens.delete(id));
}
/** The note with everything that was typed. */
export function noteNow(id: string): Doc | undefined {
  pens.get(id)?.();
  return get().docs[id];
}

// The list -------------------------------------------------------------------
const newest = (a: NoteSummary, b: NoteSummary) => b.updatedAt.localeCompare(a.updatedAt);
export async function loadNotes() {
  try {
    const list = await api.notes();
    set((s) => ({
      // Words the server hasn't got yet keep their row.
      list: [...list.filter((n) => !dirty(s.docs[n.id])), ...(s.list ?? []).filter((n) => dirty(s.docs[n.id]))].sort(newest),
      listError: undefined,
    }));
    recoverDrafts();
  } catch (e) {
    set({ listError: failure(e, "Couldn’t load your notes.") });
  }
}
/** What the list says of a note besides its name, as `entryOf` in lib/server/notes.ts does. */
function factsOf(text: string) {
  const { front } = splitFront(text);
  const { tags, links } = scan(text);
  return { icon: propertyOf(front, "icon") || undefined, tags, links, also: aliasesOf(front) };
}
function listed(doc: Doc, updatedAt: string, facts = false) {
  set((s) => {
    const old = s.list?.find((n) => n.id === doc.id);
    const row: NoteSummary = { ...old, id: doc.id, name: noteName(doc), createdAt: old?.createdAt ?? updatedAt, updatedAt, chars: doc.text.length, ...(doc.database ? { database: doc.database } : {}), ...(facts ? factsOf(doc.text) : {}) };
    return { list: [row, ...(s.list ?? []).filter((n) => n.id !== doc.id)].sort(newest) };
  });
}

// Drafts ---------------------------------------------------------------------
type Draft = Words & { database?: string; rev: number; at: number; sent: string[] };
const draftKeys = "learnbetter:note-drafts";
const draftKey = (id: string) => "learnbetter:note-draft:" + id;
/** Ids with a draft, so they can be found again after the page closed. */
function draftIds(): string[] {
  try {
    const ids = JSON.parse(preferences.getItem(draftKeys) || "[]");
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
}
function readDraft(id: string): Draft | undefined {
  try {
    const draft = JSON.parse(preferences.getItem(draftKey(id)) || "null");
    if (typeof draft?.title === "string" && typeof draft.text === "string" && Number.isInteger(draft.rev))
      return { ...draft, sent: Array.isArray(draft.sent) ? draft.sent : [] };
  } catch {}
}
/** False when the browser wouldn't keep it. */
function writeDraft(id: string) {
  const doc = get().docs[id];
  if (!dirty(doc)) return true;
  const { title, text, rev, database } = doc;
  try {
    preferences.setItem(draftKey(id), JSON.stringify({ title, text, rev, database, at: Date.now(), sent: job(id).sent } satisfies Draft));
    const ids = draftIds();
    if (!ids.includes(id)) preferences.setItem(draftKeys, JSON.stringify([...ids, id]));
    return true;
  } catch {
    return false;
  }
}
/** Forgets the draft, unless another tab has put other words there. */
function clearDraft(id: string, words?: Words) {
  const draft = readDraft(id);
  if (words && draft && hash(draft) !== hash(words) && !job(id).sent.includes(hash(draft))) return;
  preferences.removeItem(draftKey(id));
  const ids = draftIds().filter((other) => other !== id);
  if (ids.length) preferences.setItem(draftKeys, JSON.stringify(ids));
  else preferences.removeItem(draftKeys);
}
/** Saves what was left behind when a page closed. A draft still being written
    to belongs to another tab. */
function recoverDrafts() {
  const found = draftIds().map((id) => [id, readDraft(id)?.at] as const);
  if (!found.length) return;
  window.setTimeout(() => {
    for (const [id, at] of found) {
      const draft = readDraft(id);
      if (!get().docs[id] && draft && draft.at === at) openNote(id);
      else if (!draft) clearDraft(id);
    }
  }, 10000);
}

// Saving ---------------------------------------------------------------------
type Job = {
  timer: number;
  /** When the oldest unsaved change was made. */
  since: number;
  /** The next save keeps the version it replaces. */
  keep?: boolean;
  keeping: number;
  tries: number;
  sending?: Promise<void>;
  /** Saved changes that the graph hasn't read yet, and the wait before it does. */
  unread?: boolean;
  reading: number;
  deleted?: boolean;
  /** Hashes of versions sent without hearing back. If one of them turns out to
      be the server's, the "other" change is ours. */
  sent: string[];
};
const jobs = new Map<string, Job>();
function job(id: string) {
  let j = jobs.get(id);
  if (!j) jobs.set(id, (j = { timer: 0, since: 0, keeping: 0, tries: 0, reading: 0, sent: [] }));
  return j;
}
/** cyrb53, a small hash with 53 bits. */
function hash({ title, text }: Words) {
  const s = title + "\n" + text;
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) + "." + s.length;
}
const same = (a: Words, b: Words) => a.title === b.title && a.text === b.text;
const PAUSE = 800;
const LONGEST = 5000;
/** Without a change for this long, editing is over and the graph reads the note. */
const SETTLED = 45_000;

export function edit(id: string, change: Partial<Words>) {
  const before = get().docs[id];
  if (!before || before.load !== "ready") return;
  const j = job(id);
  const stopped = before.save === "conflict" || before.save === "gone";
  set((s) => ({ docs: { ...s.docs, [id]: { ...before, ...change, save: stopped ? before.save : "unsaved" } } }));
  const doc = get().docs[id];
  listed(doc, new Date().toISOString());
  if (id === get().fresh) {
    // The new note has words, so it gets its own address.
    const route = getRoute();
    if (route.view === "note" && !route.noteId) navigate({ view: "note", noteId: id }, { replace: true });
  }
  window.clearTimeout(j.keeping);
  j.keeping = window.setTimeout(() => writeDraft(id), 250);
  if (stopped) return;
  window.clearTimeout(j.reading);
  j.since ||= Date.now();
  schedule(id, Math.min(PAUSE, Math.max(0, j.since + LONGEST - Date.now())));
}
function schedule(id: string, ms: number) {
  const j = job(id);
  window.clearTimeout(j.timer);
  j.timer = window.setTimeout(() => void saveNow(id), ms);
}
export function saveNow(id: string): Promise<void> {
  const j = job(id);
  const doc = noteNow(id);
  if (j.sending) return j.sending;
  window.clearTimeout(j.timer);
  if (!doc || !dirty(doc) || doc.save === "conflict" || doc.save === "gone" || j.deleted) return Promise.resolve();
  j.since = 0;
  const words = { title: doc.title, text: doc.text };
  j.sent = [...j.sent.filter((h) => h !== hash(words)), hash(words)].slice(-30);
  patch(id, { save: "saving" });
  writeDraft(id);
  // A row's text goes after the row itself, which its database has to know.
  const first = !doc.rev && doc.database ? import("./databases").then(({ allSent }) => allSent(doc.database!)) : Promise.resolve();
  j.sending = first.then(() => api.saveNote({ id, ...words, rev: doc.rev, ...(j.keep ? { keep: true } : {}), ...(!doc.rev && doc.database ? { database: doc.database } : {}) })).then(
    (note) => {
      j.sending = j.keep = undefined;
      accepted(id, note, words);
    },
    (e) => {
      j.sending = undefined;
      refused(id, e);
    },
  );
  return j.sending;
}
function accepted(id: string, note: Note, words: Words) {
  const doc = get().docs[id];
  if (!doc) return;
  const j = job(id);
  const done = same(doc, words);
  j.tries = 0;
  patch(id, { rev: note.rev, createdAt: note.createdAt, updatedAt: note.updatedAt, file: note.file, versions: note.versions, database: note.database, save: done ? "saved" : "unsaved", error: undefined });
  if (done) {
    window.clearTimeout(j.keeping);
    clearDraft(id, words);
    listed(doc, note.updatedAt, true);
    j.unread = true;
    window.clearTimeout(j.reading);
    j.reading = window.setTimeout(() => void settle(id), SETTLED);
  } else {
    writeDraft(id);
    if (!j.deleted) schedule(id, PAUSE);
  }
  j.sent = [];
}
/** Editing is over, by leaving the note or by a pause: the graph reads what
    changed. If this never arrives, the server reads the note later by itself. */
export async function settle(id: string) {
  const j = job(id);
  await j.sending;
  if (!j.unread || j.deleted || dirty(noteNow(id))) return;
  j.unread = false;
  window.clearTimeout(j.reading);
  try {
    startedJob((await api.readNote(id)).job);
  } catch {
    j.unread = true;
  }
}
function refused(id: string, e: unknown) {
  const doc = get().docs[id];
  if (!doc) return;
  const j = job(id);
  const { status, data } = e instanceof ApiError ? e : { status: 0, data: undefined };
  if (status === 409 && data?.note) {
    // What a row is called is no part of a conflict: that is changed in its database.
    const theirs: Note = data.note.database ? { ...data.note, title: doc.title } : data.note;
    if (!j.sent.includes(hash(theirs))) return patch(id, { save: "conflict", theirs, error: undefined });
    // An earlier save of ours arrived after all.
    patch(id, { rev: theirs.rev, save: "unsaved" });
    return void saveNow(id);
  }
  if (status === 404) return patch(id, { save: "gone", error: undefined });
  // For a few minutes during an update of the site nothing can be stored: it goes on by itself.
  if (status === 503 && j.tries < 10) {
    patch(id, { save: "unsaved", error: undefined });
    writeDraft(id);
    return schedule(id, Math.min(30000, 2000 * 2 ** j.tries++));
  }
  patch(id, { save: "failed", error: failure(e) });
  if (status === 0 || status === 429 || status >= 500) schedule(id, Math.min(30000, 2000 * 2 ** j.tries++));
}
window.addEventListener("online", () => {
  for (const doc of Object.values(get().docs)) if (doc.save === "failed") void saveNow(doc.id);
});
window.addEventListener("beforeunload", (e) => {
  // Only when this browser can't keep the words either.
  for (const flush of pens.values()) flush();
  for (const doc of Object.values(get().docs)) if (dirty(doc) && !job(doc.id).deleted && !writeDraft(doc.id)) e.preventDefault();
});
window.addEventListener("pagehide", () => {
  for (const flush of pens.values()) flush();
  for (const [id, timer] of pendingDeletes) {
    window.clearTimeout(timer);
    clearDraft(id);
    api.leaving("/v2/notes/delete", { id });
  }
  pendingDeletes.clear();
  for (const doc of Object.values(get().docs)) {
    const { id, title, text, rev, save, database } = doc;
    if (job(id).unread && !dirty(doc) && !job(id).deleted) api.leaving("/v2/notes/read", { id });
    if (!dirty(doc) || job(id).deleted) continue;
    if (save === "unsaved" && !job(id).sending && text.length < 20000 && (rev || !database)) {
      job(id).sent.push(hash(doc));
      api.leaving("/v2/notes/save", { id, title, text, rev });
    }
    writeDraft(id);
  }
});

/** Goes back to how a note was. What it is now is kept as a version. */
export function goBack(id: string, was: { title: string; text: string }) {
  void noteNow(id);
  job(id).keep = true;
  edit(id, was);
  void saveNow(id);
}

// Opening --------------------------------------------------------------------
/** Shows what this browser has at once, then the server's newer version. */
export function openNote(id: string) {
  pens.get(id)?.();
  const { docs, fresh } = get();
  if (id === fresh) {
    if (!docs[id]) set({ docs: { ...docs, [id]: blank(id) } });
    return;
  }
  if (dirty(docs[id]) || docs[id]?.load === "loading") return;
  const draft = docs[id] ? undefined : readDraft(id);
  if (draft) {
    // Saving finds out whether the note has changed since.
    const { title, text, rev, sent, database } = draft;
    job(id).sent = sent;
    set({ docs: { ...docs, [id]: { ...blank(id), title, text, rev, database, save: "unsaved" } } });
    listed(get().docs[id], new Date(draft.at || Date.now()).toISOString());
    return void saveNow(id);
  }
  if (docs[id]?.load !== "ready") set({ docs: { ...docs, [id]: { ...blank(id), load: "loading" } } });
  // The server doesn't know a row that was added a moment ago.
  const row = docs[id]?.load === "ready" && !docs[id].rev && docs[id].database;
  (row ? import("./databases").then(({ allSent }) => allSent(row)) : Promise.resolve()).then(() => api.note(id)).then(
    ({ title, text, rev, createdAt, updatedAt, file, versions, database }) => {
      const doc = noteNow(id);
      // Not over words typed, or typed and saved, since we asked.
      if (doc && !dirty(doc) && rev >= doc.rev) patch(id, { title, text, rev, createdAt, updatedAt, file, versions, database, load: "ready", error: undefined });
    },
    (e) => {
      const doc = get().docs[id];
      if (dirty(doc)) return;
      // A row that was added just now.
      if (e instanceof ApiError && e.status === 404 && doc?.load === "ready" && doc.database && !doc.rev) return;
      if (e instanceof ApiError && e.status === 404) {
        patch(id, { load: "missing" });
        set((s) => ({ list: s.list?.filter((n) => n.id !== id) }));
      } else if (doc?.load === "loading") patch(id, { load: "failed", error: failure(e, "Couldn’t open this note.") });
    },
  );
}
/** A row of a database, before it is opened: without text there is nothing to wait for. */
export function readyRow(id: string, title: string, database: string) {
  if (get().docs[id] || readDraft(id) || get().list?.some((n) => n.id === id)) return;
  set((s) => ({ docs: { ...s.docs, [id]: { ...blank(id), title, database } } }));
}
/** Puts text into a row that has none. */
export function writeRow(id: string, title: string, database: string, text: string) {
  set((s) => ({ docs: { ...s.docs, [id]: { ...blank(id), title, text, database, save: "unsaved" } } }));
  listed(get().docs[id], new Date().toISOString());
  void saveNow(id);
}
/** What rows are called now, which their database says. */
export function titled(titles: Map<string, string>) {
  set((s) => ({
    docs: Object.values(s.docs).some((d) => titles.has(d.id) && d.title !== titles.get(d.id)) ? Object.fromEntries(Object.entries(s.docs).map(([id, d]) => [id, titles.has(id) ? { ...d, title: titles.get(id)! } : d])) : s.docs,
    list: s.list?.some((n) => titles.has(n.id)) ? s.list.map((n) => (titles.has(n.id) ? { ...n, name: noteName({ title: titles.get(n.id)!, text: s.docs[n.id]?.text ?? "" }) } : n)) : s.list,
  }));
}
/** Rows that were deleted with their notes. */
export function forgetRows(ids: string[]) {
  for (const id of ids) {
    settled(id);
    drop(id);
    jobs.delete(id);
  }
  set((s) => ({ list: s.list?.filter((n) => !ids.includes(n.id)) }));
}
/** Goes to an empty note; it is only stored once it has words. */
export function newNote() {
  const { docs, fresh } = get();
  if (dirty(docs[fresh]) || docs[fresh]?.rev) renewFresh();
  navigate({ view: "note" });
}
/** The next new note is another one. */
export const renewFresh = () => set({ fresh: newId() });

/** A copy as a note of its own, which opens. */
export function duplicateNote(id: string) {
  const doc = noteNow(id);
  if (doc) navigate({ view: "note", noteId: copyOf(doc, noteName(doc) + " (copy)") });
}

/** Keeps both versions: ours becomes a note of its own. */
export function keepBoth(id: string) {
  const doc = noteNow(id);
  if (!doc?.theirs) return;
  const copy = copyOf(doc, noteName(doc) + " (my version)");
  const { title, text, rev, updatedAt, versions } = doc.theirs;
  patch(id, { title, text, rev, updatedAt, versions, save: "saved", theirs: undefined });
  settled(id);
  listed(get().docs[id], updatedAt);
  toast("Your version is now its own note.", {
    action: { label: "Open", run: () => navigate({ view: "note", noteId: copy }) },
  });
}
/** Puts our version in place of the other one. */
export function keepMine(id: string) {
  const doc = noteNow(id);
  if (!doc?.theirs) return;
  patch(id, { rev: doc.theirs.rev, save: "unsaved", theirs: undefined });
  void saveNow(id);
}
/** After the note was deleted elsewhere: the words go on as a new note. */
export function saveAsNew(id: string) {
  const doc = noteNow(id);
  if (!doc) return;
  const copy = copyOf(doc, doc.title);
  navigate({ view: "note", noteId: copy }, { replace: true });
  settled(id);
  drop(id);
  set((s) => ({ list: s.list?.filter((n) => n.id !== id) }));
}
/** A new note with something in it, and its id. */
export const writeNote = (title: string, text: string) => copyOf({ title, text }, title);
function copyOf({ text }: Words, title: string) {
  const id = newId();
  set((s) => ({ docs: { ...s.docs, [id]: { ...blank(id), title: title.slice(0, titleLimit), text, save: "unsaved" } } }));
  listed(get().docs[id], new Date().toISOString());
  void saveNow(id);
  return id;
}
function settled(id: string) {
  const j = job(id);
  window.clearTimeout(j.keeping);
  window.clearTimeout(j.timer);
  window.clearTimeout(j.reading);
  j.sent = [];
  clearDraft(id);
}

// Deleting -------------------------------------------------------------------
// Waits a few seconds so Undo can bring the note back, like deleting a chat.
const pendingDeletes = new Map<string, number>();
export function deleteNote(id: string, onDeleted?: () => void) {
  if (pendingDeletes.has(id)) return;
  const database = get().docs[id]?.database ?? get().list?.find((n) => n.id === id)?.database;
  if (database) {
    void import("./databases").then(({ deleteRows }) => deleteRows(database, [id]));
    return onDeleted?.();
  }
  noteNow(id);
  const j = job(id);
  j.deleted = true;
  window.clearTimeout(j.timer);
  set((s) => ({ hidden: [...s.hidden, id] }));
  onDeleted?.();
  const shown = (back: boolean) => {
    j.deleted = false;
    set((s) => ({ hidden: s.hidden.filter((h) => h !== id) }));
    if (back && dirty(get().docs[id])) schedule(id, 0);
  };
  const send = async () => {
    pendingDeletes.delete(id);
    await j.sending;
    try {
      await api.deleteNote(id);
    } catch (e) {
      // It never reached the server, or is gone already.
      if (!(e instanceof ApiError && e.status === 404)) {
        shown(true);
        toast("Couldn’t delete the note. " + failure(e), { tone: "error" });
        return;
      }
    }
    settled(id);
    drop(id);
    set((s) => ({ list: s.list?.filter((n) => n.id !== id) }));
    shown(false);
    // What only this note said has left the graph with it.
    if (getApp().graph) void loadGraph();
  };
  pendingDeletes.set(id, window.setTimeout(() => void send(), 6000));
  const toastId = toast("Note deleted.", {
    ms: 6000,
    action: {
      label: "Undo",
      run: () => {
        window.clearTimeout(pendingDeletes.get(id));
        pendingDeletes.delete(id);
        shown(true);
        dismiss(toastId);
      },
    },
  });
}
