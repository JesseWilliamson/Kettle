// Keeps the rows of rows.ts up to date. What the teacher is doing comes from the
// chats themselves (lib/sessions.ts), and the background jobs from lib/store.ts,
// which asks the server about them. It runs outside React, so the list knows
// what happened while the sidebar was closed.
import { create } from "zustand";
import { toast } from "@/components/toaster";
import { preferences } from "@/lib/account";
import { api, failure, type Job } from "@/lib/api";
import { useNotes } from "@/lib/notes";
import { usePdf } from "@/lib/pdf/status";
import { getRoute } from "@/lib/route";
import { atWork } from "@/lib/schema/graph";
import { sessionFor, type Session } from "@/lib/sessions";
import { getApp, startedJob, useApp } from "@/lib/store";
import { broke, rowsOf, settle, wake, type Row, type Shown } from "./rows";

export type { Row };
export type VisibleRow = Row & { leaving: boolean };
type State = {
  rows: VisibleRow[];
  /** The last thing that went wrong while this page was open, for a screen reader. */
  said: string;
  /** The list hasn't been on the screen since. */
  unseen: boolean;
};
export const useAtWork = create<State>(() => ({ rows: [], said: "", unseen: false }));
export const sawList = () => useAtWork.setState({ unseen: false });

// The teacher ---------------------------------------------------------------
type Writing = { session: Session; /** The reply's: its id changes. */ key?: string; doing: string; /** What the teacher has looked up meanwhile. */ lookup?: string; stop: () => void };
const writing = new Map<string, Writing>();
/** Chats whose last reply was finished. */
const answered = new Set<string>();
/** Why the last reply failed, in chats that weren't open to show it. */
const lost = new Map<string, string>();

const making = { building: "building a page", checking: "trying out a page", repairing: "fixing a page", ready: "", failed: "" };
function doing({ view }: Session) {
  const reply = view.messages.at(-1);
  return making[reply?.pages?.at(-1)?.state ?? "ready"] || (reply?.sketching ? "drawing a " + reply.sketching : "replying");
}
const lookupOf = ({ view }: Session) => view.messages.at(-1)?.looking;
const isOpen = (chat: string) => {
  const route = getRoute();
  return route.view === "chat" && route.chatId === chat;
};
function followReplies(busy: string[]) {
  for (const chat of busy) {
    if (writing.has(chat)) continue;
    const session = sessionFor(chat);
    const stop = session.subscribe(() => {
      const w = writing.get(chat);
      if (!w || (w.doing === doing(session) && w.lookup === lookupOf(session))) return;
      w.doing = doing(session);
      w.lookup = lookupOf(session);
      update();
    });
    writing.set(chat, { session, key: session.view.messages.at(-1)?.key, doing: doing(session), lookup: lookupOf(session), stop });
    answered.delete(chat);
    lost.delete(chat);
  }
  for (const [chat, { session, key, stop }] of writing) {
    if (busy.includes(chat)) continue;
    stop();
    writing.delete(chat);
    // An answer that wasn't taken goes out of the chat again, and says so itself.
    const reply = session.view.messages.find((m) => m.key === key);
    if (!reply) continue;
    if (!reply.state) answered.add(chat);
    else if (reply.state === "error" && !isOpen(chat)) lost.set(chat, reply.error || "This reply couldn’t be finished.");
  }
}
/** The chat is on the screen and shows by itself what went wrong. */
export function sawChat(chat: string) {
  if (lost.delete(chat)) update();
}

// All of them ---------------------------------------------------------------
const awayKey = "learnbetter:put-away";
const away = (): string[] => {
  try {
    const list = JSON.parse(preferences.getItem(awayKey) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

const known = <T extends { title?: string }>(row: T): row is T & { title: string } => row.title !== undefined;
function rows(now: number): Row[] {
  const { chats, hidden, graph, jobs, jobsLost, signedOut } = getApp();
  const { list: notes, hidden: hiddenNotes } = useNotes.getState();
  if (signedOut) return [];
  // Undefined for what is gone, and empty for what isn't loaded yet.
  const title = (id: string) => {
    const chat = !hidden.includes(id) && chats?.find((c) => c.id === id);
    return chat ? chat.title || "New chat" : chats ? undefined : "";
  };
  const name = ({ kind, target }: Job) => {
    if (kind === "memory") return "Your older answers";
    if (kind === "groups") return "Your propositions";
    if (kind === "chat") return title(target);
    if (hiddenNotes.includes(target)) return undefined;
    const list: { id: string; name: string }[] | undefined = target.startsWith("src_") ? graph?.sources : notes;
    return list ? list.find((n) => n.id === target)?.name : "";
  };
  // Of a large import only the newest jobs are listed.
  const files = (graph?.sources ?? [])
    .filter((s) => (s.status === "queued" || s.status === "extracting") && !jobs.some((j) => j.kind === "source" && j.target === s.id))
    .map((s): Job => ({ id: "", kind: "source", target: s.id, state: s.status === "queued" ? "queued" : "running", createdAt: s.importedAt, updatedAt: s.importedAt }));
  return rowsOf({
    replies: [...writing].map(([chat, { doing, lookup }]) => ({ chat, title: title(chat), doing, lookup })).filter(known),
    lost: [...lost].map(([chat, why]) => ({ chat, title: title(chat), why })).filter(known),
    pdf: usePdf.getState(),
    // How they are now isn't known without a connection.
    jobs: jobsLost ? jobs.filter((j) => !atWork(j)) : [...jobs, ...files],
    name,
    away: away(),
    now,
  });
}
const well = ({ chat, jobs = [] }: Row) =>
  chat ? answered.has(chat) : jobs.length > 0 && jobs.every(({ id }) => getApp().jobs.some((j) => j.id === id && j.state === "done" && !broke(j)));

let shown: Shown[] = [];
let timer = 0;
function update() {
  const now = Date.now();
  const before = shown;
  followReplies(getApp().busy);
  shown = settle(before, rows(now), now, well);
  window.clearTimeout(timer);
  const next = wake(shown, now);
  if (next) timer = window.setTimeout(update, next - now);
  const visible = shown.filter((r) => r.from <= now).map(({ from, until, ...row }) => ({ ...row, leaving: until !== undefined && until <= now }));
  if (JSON.stringify(visible) !== JSON.stringify(useAtWork.getState().rows)) useAtWork.setState({ rows: visible });
  // Not what had failed before the page was opened.
  const ran = new Set(before.flatMap((r) => (r.state === "failed" ? [] : (r.jobs?.map((j) => j.id) ?? [r.chat ?? "pdf"]))));
  const stopped = shown.find((r) => r.state === "failed" && !before.some((b) => b.key === r.key) && (r.jobs?.map((j) => j.id) ?? [r.chat ?? "pdf"]).some((id) => ran.has(id)));
  if (stopped) useAtWork.setState({ said: `${stopped.agent} ${stopped.doing}: ${stopped.on}. ${stopped.why ?? ""}`, unseen: true });
}
useApp.subscribe(update);
useNotes.subscribe((now, before) => {
  if (now.list !== before.list || now.hidden !== before.hidden) update();
});

usePdf.subscribe(update);

/** Takes a failed row out of the list, for good. */
export function putAway({ key, chat, jobs = [] }: Row) {
  if (key === "pdf-failed") return usePdf.setState({ failed: undefined });
  if (chat) lost.delete(chat);
  // Only what the server still lists can come back.
  const listed = new Set(getApp().jobs.map((j) => j.id));
  if (jobs.length) preferences.setItem(awayKey, JSON.stringify([...away().filter((id) => listed.has(id)), ...jobs.map((j) => j.id)]));
  update();
}
const starting = new Set<string>();
/** Starts failed jobs again. */
export async function tryAgain(row: Row) {
  if (starting.has(row.key)) return;
  starting.add(row.key);
  try {
    for (const { kind, target } of row.jobs ?? []) {
      const source = kind === "source" && getApp().index?.sources.get(target);
      if (source) await (await import("@/lib/imports")).readAgain(source);
      else {
        const { job } = kind === "groups" ? await api.groups({ [target === "find" ? "find" : "sort"]: true }) : kind === "chat" ? await api.extractChat(target) : await api.readNote(target);
        if (job) startedJob(job);
      }
    }
    putAway(row);
  } catch (e) {
    toast("Couldn’t start again. " + failure(e), { tone: "error" });
  } finally {
    starting.delete(row.key);
  }
}
