// Databases in the browser. A change shows at once: what the page has is the
// server's version with the changes on top that it hasn't heard of. Those are
// kept on this device until it has, and sent one batch after the other, so
// closing the page or losing the connection loses nothing.
import { create } from "zustand";
import { dismiss, toast } from "@/components/toaster";
import { preferences } from "./account";
import { api, ApiError, failure } from "./api";
import { apply, inverse } from "./database/change";
import { letters, newDatabaseId } from "./database/ids";
import { forgetRows, titled, useNotes } from "./notes";
import type { Batch, Change, Database, DatabaseSummary } from "./schema/database";
import { getApp, loadGraph } from "./store";

export type Held = {
  /** With everything that was done here. */
  db?: Database;
  load: "loading" | "ready" | "missing" | "failed";
  error?: string;
  /** Changes can't be sent at the moment. */
  stuck?: boolean;
};
type State = { held: Record<string, Held>; list?: DatabaseSummary[]; /** Rows about to be deleted. */ hidden: string[] };
export const useDatabases = create<State>()(() => ({ held: {}, hidden: [] }));
const { getState: get, setState: set } = useDatabases;
export const databaseNow = (id: string) => get().held[id]?.db;

// Changes on their way --------------------------------------------------------
type Waiting = Pick<Batch, "id" | "at" | "changes">;
type Line = { server?: Database; queue: Waiting[]; timer: number; tries: number; sending?: Promise<void>; undo: Change[][]; redo: Change[][] };
const lines = new Map<string, Line>();
const lineOf = (id: string) => {
  let line = lines.get(id);
  if (!line) lines.set(id, (line = { queue: [], timer: 0, tries: 0, undo: [], redo: [] }));
  return line;
};
/** Each tab keeps its own. Another tab's may be sent, too: what arrives twice counts once. */
const tab = letters(6);
const keysOf = "learnbetter:db-changes";
const keyOf = (id: string) => `${keysOf}:${id}:${tab}`;
const keys = (): string[] => {
  try {
    const all = JSON.parse(preferences.getItem(keysOf) || "[]");
    return Array.isArray(all) ? all.filter((k) => typeof k === "string") : [];
  } catch {
    return [];
  }
};
function keep(id: string) {
  const { queue } = lineOf(id);
  const others = keys().filter((k) => k !== keyOf(id));
  try {
    if (queue.length) preferences.setItem(keyOf(id), JSON.stringify(queue));
    else preferences.removeItem(keyOf(id));
    if (queue.length || others.length) preferences.setItem(keysOf, JSON.stringify(queue.length ? [...others, keyOf(id)] : others));
    else preferences.removeItem(keysOf);
    return true;
  } catch {
    return false;
  }
}
/** Takes over what a page left behind when it closed. */
function takeOver(id: string) {
  const line = lineOf(id);
  for (const key of keys()) {
    if (!key.startsWith(`${keysOf}:${id}:`) || key === keyOf(id)) continue;
    try {
      const left: Waiting[] = JSON.parse(preferences.getItem(key) || "[]");
      line.queue.unshift(...left.filter((w) => !line.queue.some((q) => q.id === w.id)));
    } catch {}
    preferences.removeItem(key);
    preferences.setItem(keysOf, JSON.stringify(keys().filter((k) => k !== key)));
  }
}
/** Sends what was left behind, also of databases that nobody opens. */
export function recoverChanges() {
  for (const id of new Set(keys().map((k) => k.split(":")[2]))) openDatabase(id);
}

function show(id: string, more: Partial<Held> = {}) {
  const { server, queue } = lineOf(id);
  const db = queue.reduce<Database | undefined>((db, w) => apply(db, { ...w, database: id }), server);
  set((s) => ({ held: { ...s.held, [id]: { ...(s.held[id] ?? { load: "loading" }), ...(db ? { db, load: "ready" as const, error: undefined } : {}), ...more } } }));
}
const PAUSE = 400;
function schedule(id: string, ms: number) {
  const line = lineOf(id);
  window.clearTimeout(line.timer);
  line.timer = window.setTimeout(() => void send(id), ms);
}
export function send(id: string): Promise<void> {
  const line = lineOf(id);
  window.clearTimeout(line.timer);
  if (line.sending) return line.sending;
  const [first] = line.queue;
  if (!first || (!line.server && first.changes[0].do !== "create")) return Promise.resolve();
  line.sending = api.changeDatabase({ database: id, ...first, rev: line.server?.rev ?? 0 }).then(
    ({ rev, database }) => {
      line.sending = undefined;
      line.tries = 0;
      line.server = database ?? apply(line.server, { ...first, database: id });
      line.queue = line.queue.filter((w) => w.id !== first.id);
      keep(id);
      show(id, { stuck: false });
      if (line.server?.rev !== rev) openDatabase(id, true);
      if (line.queue.length) schedule(id, 0);
    },
    (e) => {
      line.sending = undefined;
      const status = e instanceof ApiError ? e.status : 0;
      if (status === 404) {
        line.queue = [];
        keep(id);
        return show(id, { load: "missing", db: undefined });
      }
      if (status === 400 || status === 413) {
        // It would be refused again.
        line.queue = line.queue.filter((w) => w.id !== first.id);
        keep(id);
        show(id);
        toast("That change couldn’t be saved. " + failure(e), { tone: "error" });
        if (line.queue.length) schedule(id, 0);
        return;
      }
      if (line.tries) show(id, { stuck: true });
      schedule(id, Math.min(30_000, 1500 * 2 ** line.tries++));
    },
  );
  return line.sending;
}
/** Until the server has everything that was done here. */
export async function allSent(id: string) {
  if (!lineOf(id).server) await openDatabase(id);
  for (let line = lineOf(id); line.queue.length; ) {
    const before = line.queue.length;
    await send(id);
    if (line.queue.length >= before && line.tries) throw new ApiError("Couldn’t reach the server.", 0);
  }
}
window.addEventListener("online", () => {
  for (const [id, { queue }] of lines) if (queue.length) void send(id);
});
window.addEventListener("pagehide", () => {
  for (const [ids, { timer, run }] of pending) {
    window.clearTimeout(timer);
    pending.delete(ids);
    run();
  }
  for (const [id, { queue, server, sending }] of lines) if (queue.length === 1 && !sending && JSON.stringify(queue).length < 50_000) api.leaving("/v2/databases/change", { database: id, ...queue[0], rev: server?.rev ?? 0 });
});
window.addEventListener("beforeunload", (e) => {
  for (const [id, { queue }] of lines) if (queue.length && !keep(id)) e.preventDefault();
});

/** Typing in one place is one change. */
function joined(before: Change[], changes: Change[]): Change[] {
  const last = before.at(-1);
  const [first] = changes;
  if (last?.do !== "set" || first.do !== "set" || last.row !== first.row) return [...before, ...changes];
  return [...before.slice(0, -1), { ...last, ...first, ...(last.values || first.values ? { values: { ...last.values, ...first.values } } : {}) }, ...changes.slice(1)];
}
function put(id: string, changes: Change[]) {
  if (!changes.length) return;
  const line = lineOf(id);
  const last = line.queue.at(-1);
  const at = new Date().toISOString();
  // One that is on its way is closed.
  if (last && !(line.sending && line.queue.length === 1) && last.changes.length + changes.length <= 400 && last.changes[0].do !== "create") line.queue = [...line.queue.slice(0, -1), { ...last, at, changes: joined(last.changes, changes) }];
  else line.queue = [...line.queue, { id: letters(12), at, changes }];
  show(id);
  const titles = new Map(changes.flatMap((c) => (c.do === "set" && c.title !== undefined ? [[c.row, c.title] as const] : [])));
  if (titles.size) titled(titles);
  keep(id);
  schedule(id, PAUSE);
}
/** Does something to a database. */
export function change(id: string, changes: Change[]) {
  const line = lineOf(id);
  let db = databaseNow(id);
  if (!db) return;
  const back: Change[][] = [];
  for (const c of changes) {
    back.unshift(inverse(db!, c));
    db = apply(db, { database: id, id: letters(12), at: "", changes: [c] });
  }
  const undo = back.flat();
  if (undo.length) line.undo = [...line.undo, undo].slice(-100);
  line.redo = [];
  put(id, changes);
}
/** Undoes the last thing that was done here, or does it again. False when there is nothing. */
export function undo(id: string, again = false): boolean {
  const line = lineOf(id);
  const [from, to] = again ? (["redo", "undo"] as const) : (["undo", "redo"] as const);
  const changes = line[from].at(-1);
  let db = databaseNow(id);
  if (!changes || !db) return false;
  const back: Change[][] = [];
  for (const c of changes) {
    // A row comes back with what it had.
    if (c.do === "remove") {
      const all = db!.rows;
      back.unshift(all.flatMap((r, i): Change[] => (c.rows.includes(r.id) ? [{ do: "add", rows: [{ id: r.id, title: r.title, values: r.values }], after: all[i - 1]?.id ?? null }] : [])));
      const written = c.rows.filter((r) => useNotes.getState().list?.some((n) => n.id === r));
      if (written.length) {
        // It has text by now, so it goes like any other, with its own Undo.
        line[from] = line[from].slice(0, -1);
        deleteRows(id, c.rows);
        return true;
      }
    } else back.unshift(inverse(db!, c));
    db = apply(db, { database: id, id: letters(12), at: "", changes: [c] });
  }
  line[from] = line[from].slice(0, -1);
  line[to] = [...line[to], back.flat()];
  put(id, changes);
  return true;
}

// Opening ---------------------------------------------------------------------
export async function loadDatabases() {
  const list = await api.databases();
  set({ list });
  return list;
}
const asked = new Map<string, Promise<void>>();
/** Shows what is here at once, then the server's newer version. */
export function openDatabase(id: string, again = false): Promise<void> {
  const line = lineOf(id);
  takeOver(id);
  const going = asked.get(id);
  if (going && !again) return going;
  if (line.queue[0]?.changes[0].do === "create") return show(id), send(id);
  if (!line.server) set((s) => ({ held: { ...s.held, [id]: { ...s.held[id], load: s.held[id]?.db ? "ready" : "loading" } } }));
  const request = api.database(id).then(
    (db) => {
      if (db.rev >= (line.server?.rev ?? 0)) line.server = db;
      show(id);
      if (line.queue.length) void send(id);
    },
    (e) => {
      if (e instanceof ApiError && e.status === 404) set((s) => ({ held: { ...s.held, [id]: { load: "missing" } } }));
      else if (!line.server) set((s) => ({ held: { ...s.held, [id]: { ...s.held[id], load: "failed", error: failure(e, "Couldn’t open this database.") } } }));
    },
  ).finally(() => asked.delete(id));
  asked.set(id, request);
  return request;
}
/** A new one, and its id. */
export function createDatabase(first: Extract<Change, { do: "create" }>): string {
  const id = newDatabaseId();
  lineOf(id).queue.push({ id: letters(12), at: new Date().toISOString(), changes: [first] });
  show(id);
  keep(id);
  void send(id);
  return id;
}

// Deleting rows ----------------------------------------------------------------
// Waits a few seconds so Undo can bring them back with their text, like deleting a note.
const pending = new Map<string[], { timer: number; run: () => void }>();
export function deleteRows(id: string, rows: string[]) {
  const ids = rows.filter((r) => !get().hidden.includes(r));
  if (!ids.length) return;
  set((s) => ({ hidden: [...s.hidden, ...ids] }));
  const back = () => set((s) => ({ hidden: s.hidden.filter((r) => !ids.includes(r)) }));
  const run = () => {
    pending.delete(ids);
    const written = ids.filter((r) => useNotes.getState().list?.some((n) => n.id === r));
    // Also when it was never opened, as from the Library.
    if (!databaseNow(id)) void openDatabase(id).then(() => put(id, [{ do: "remove", rows: ids }]));
    else put(id, [{ do: "remove", rows: ids }]);
    forgetRows(ids);
    back();
    if (written.length) void send(id).then(() => getApp().graph && loadGraph());
  };
  pending.set(ids, { timer: window.setTimeout(run, 6000), run });
  const toastId = toast(ids.length > 1 ? `${ids.length} rows deleted.` : "Row deleted.", {
    ms: 6000,
    action: {
      label: "Undo",
      run: () => {
        window.clearTimeout(pending.get(ids)?.timer);
        pending.delete(ids);
        back();
        dismiss(toastId);
      },
    },
  });
}
