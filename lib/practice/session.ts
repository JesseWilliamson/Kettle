// Practice sessions as this page has them. They live outside React, like chats
// (lib/sessions.ts), so an answer goes on being judged while somebody looks at
// another view. The server has the session itself; here is which question is on
// screen, what is under way, and what hasn't reached the server yet.
import { create } from "zustand";
import { toast } from "@/components/toaster";
import { preferences } from "@/lib/account";
import { api, failure } from "@/lib/api";
import { askChat } from "@/lib/chat-stream";
import { chatPad, clearDraft, forgetDrafts } from "@/lib/draw/pads";
import { currentMind } from "@/lib/mind";
import { plots, type Along } from "@/lib/plot/drafts";
import type { ChatEvent } from "@/lib/schema/chat";
import type { Outcome, PracticeAnswer, PracticeItem, PracticeSession } from "@/lib/schema/practice";
import { turnDrawing } from "@/lib/sessions";
import { loadUsage } from "@/lib/store";
import { placeNow } from "./place";

type Doing = "ask" | "answer" | "judge" | "again";
export type Live = {
  /** For the drawing pad, which tells its places apart by number. */
  uid: number;
  status: "loading" | "ready" | "missing" | "error";
  /** Why it couldn't be loaded, or what went wrong with the last turn. */
  error?: string;
  session?: PracticeSession;
  /** The question on screen, from 0. Past the last one, the next is being written or the session is over. */
  at: number;
  /** The turn under way from here. */
  doing?: Doing;
  /** The server has what was sent with it. */
  taken?: boolean;
  /** Its result, which comes before the explanation, and the explanation so far. */
  outcome?: Outcome;
  said: string;
  /** Drawings and plots sent from here, by the time they were taken: the first answer's and the second's. */
  drawn: { [question: string]: { first?: Along; again?: Along } };
};
export const useLive = create<Record<string, Live>>()(() => ({}));
const live = (id: string): Live | undefined => useLive.getState()[id];
function patch(id: string, change: Partial<Live> | ((live: Live) => Partial<Live>)) {
  const now = live(id);
  if (now) useLive.setState({ [id]: { ...now, ...(typeof change === "function" ? change(now) : change) } });
}
let uids = 0;
const fresh = (more: Partial<Live>): Live => ({ uid: --uids, status: "ready", at: 0, said: "", drawn: {}, ...more });

/** Whether an answer waits for its result. */
export const waiting = (item?: PracticeItem) => !!item?.answer && !item.outcome;
/** Whether the end is on screen. */
export const over = ({ session, at }: Live) => !!session?.done && at >= session.items.length;

// What this browser remembers of the session that is open ----------------------

const placeKey = "fillament:practice-at";
const draftKey = "fillament:practice-draft";
function saved<T>(key: string): Partial<T> {
  try {
    return JSON.parse(preferences.getItem(key) || "{}") ?? {};
  } catch {
    return {};
  }
}
const save = (key: string, value: object) => {
  try {
    preferences.setItem(key, JSON.stringify(value));
  } catch {}
};
/** Where somebody was: at a result they hadn't left yet, or else at the first question without one. */
function placeIn({ id, items, done }: PracticeSession) {
  if (done) return items.length;
  const { session, at } = saved<{ session: string; at: number }>(placeKey);
  if (session === id && typeof at === "number" && at >= 0 && at <= items.length) return at;
  const open = items.findIndex((i) => !i.outcome);
  return open < 0 ? items.length : open;
}
/** What was written and not sent, by the question it answers. */
export const draftOf = (question: string) => {
  const { of, text } = saved<{ of: string; text: string }>(draftKey);
  return of === question && typeof text === "string" ? text : undefined;
};
export const keepDraft = (question: string, text: string) => (text ? save(draftKey, { of: question, text }) : draftOf(question) === undefined || preferences.removeItem(draftKey));

// Loading ---------------------------------------------------------------------

/** A session that has just begun. */
export const adopt = (session: PracticeSession) => useLive.setState({ [session.id]: fresh({ session }) });
/** Shows a session, and goes on with whatever is missing from it. */
export async function openPractice(id: string) {
  const now = live(id);
  if (now?.status === "loading") return;
  if (now?.status === "ready") return goOn(id);
  useLive.setState({ [id]: fresh({ ...now, status: "loading", error: undefined }) });
  try {
    const session = await api.practiceSession(id);
    if (!session) return patch(id, { status: "missing" });
    patch(id, { status: "ready", session, at: placeIn(session) });
    await settled(id);
    goOn(id);
  } catch (e) {
    patch(id, { status: "error", error: failure(e, "Couldn’t open this session.") });
  }
}
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Waits while the server is at work on a session this page isn't connected to: after a reload, or in another tab. */
async function settled(id: string) {
  for (let i = 0; i < 160 && live(id)?.session?.busy; i++) {
    await sleep(2000);
    if (live(id)?.doing) return;
    const session = await api.practiceSession(id).catch(() => undefined);
    if (session && !live(id)?.doing) patch(id, { session });
  }
}
/** Has done whatever is missing: a result that never came, or the next question. */
export function goOn(id: string, tried = false) {
  const now = live(id);
  if (!now?.session || now.status !== "ready" || now.doing || now.session.busy) return;
  const { items, done } = now.session;
  const last = items.at(-1);
  if (waiting(last)) {
    if (tried || !last!.error || now.at >= items.length) void turn(id, { do: "judge" });
  } else if (now.at >= items.length && !done) void turn(id, { do: "ask" });
}

// A turn ----------------------------------------------------------------------

type Sent = { do: "ask"; instead?: string } | { do: "judge" } | { do: "answer" | "again"; answer: PracticeAnswer };
async function turn(id: string, sent: Sent, along: Along = {}) {
  const now = live(id);
  if (!now?.session || now.doing) return;
  patch(id, { doing: sent.do, taken: false, outcome: undefined, said: "", error: undefined });
  // The result stays on screen until they leave it, also after a reload or a lost connection.
  if (sent.do === "answer" || sent.do === "again") save(placeKey, { session: id, at: now.at });
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(new DOMException("Timeout", "TimeoutError")), 300_000);
  let failed = "";
  let text = "";
  let frame = 0;
  const flush = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    if (!text) return;
    const more = text;
    text = "";
    patch(id, ({ said }) => ({ said: said + more }));
  };
  const onEvent = (event: ChatEvent) => {
    if (event.type === "text") {
      text += event.text;
      frame ||= requestAnimationFrame(flush);
    } else if (event.type === "practice") {
      flush();
      if (event.session) took(id, sent, event.session, along);
      if (event.outcome) patch(id, { outcome: event.outcome });
    } else if (event.type === "error") failed ||= event.message;
  };
  try {
    await askChat({ practice: id, place: placeNow(), ...sent, ...turnDrawing(along), ...currentMind() }, onEvent, controller.signal);
  } catch (e) {
    failed ||= controller.signal.aborted
      ? "That took too long. Try again."
      : e instanceof TypeError
        ? "Couldn’t reach Fillament. Check your connection and try again."
        : failure(e);
  } finally {
    window.clearTimeout(timeout);
  }
  flush();
  // The connection may have been lost while the server goes on.
  const lost = !!failed && !!live(id)?.session?.busy;
  patch(id, { doing: undefined, error: lost ? undefined : failed || undefined });
  void loadUsage();
  if (failed) return lookAgain(id, sent, failed);
  const { session } = live(id)!;
  // Nothing came of it. Asking again by itself could go on for ever.
  if (!session!.done && !("answer" in sent) && session!.items.length <= now.session.items.length && waiting(session!.items.at(-1)) === waiting(now.session.items.at(-1)) && !(sent.do === "ask" && sent.instead)) patch(id, { error: "That didn’t work out. Try again." });
  else goOn(id);
}
/** The first time the session comes back it holds what was sent. */
function took(id: string, sent: Sent, session: PracticeSession, along: Along) {
  if (!live(id)?.taken && (sent.do === "answer" || sent.do === "again")) {
    const { questionId } = sent.answer;
    preferences.removeItem(draftKey);
    if (along.drawn) clearDraft(chatPad(id));
    if (along.plotted) plots.markSent(chatPad(id), along.plotted);
    if (along.drawn || along.plotted) {
      patch(id, (l) => ({ drawn: { ...l.drawn, [questionId]: { ...l.drawn[questionId], [sent.do === "again" ? "again" : "first"]: along } } }));
    }
  }
  patch(id, { taken: true, session });
}
/** After a failure: how the session stands. What was sent may have come through all the same. */
async function lookAgain(id: string, sent: Sent, failed: string) {
  const session = await api.practiceSession(id).catch(() => undefined);
  if (live(id)?.doing) return;
  if (!session) return patch(id, (l) => ({ session: { ...l.session!, busy: undefined }, error: failed }));
  patch(id, { session });
  await settled(id);
  const now = live(id);
  if (!now?.session || now.doing) return;
  const { items } = now.session;
  const item = "answer" in sent ? items.find((i) => i.question.id === sent.answer.questionId) : items.at(-1);
  const done = sent.do === "ask" ? items.length > now.at : sent.do === "again" ? item?.retry?.outcome : item?.outcome;
  if (done) patch(id, { error: undefined });
}

/** Sends the answer to the question on screen. What was typed stays until the server has it. */
export const answerPractice = (id: string, answer: PracticeAnswer, along?: Along) => turn(id, { do: "answer", answer }, along);
/** A second try at it, which counts for nothing. */
export const tryAgain = (id: string, answer: PracticeAnswer, along?: Along) => turn(id, { do: "again", answer }, along);
/** The question on screen can't be answered here: another that can. */
export const askInstead = (id: string, question: string) => turn(id, { do: "ask", instead: question });
/** Leaves a result for the question after it. */
export function nextQuestion(id: string) {
  patch(id, ({ at }) => ({ at: at + 1, error: undefined }));
  save(placeKey, { session: id, at: live(id)!.at });
  goOn(id);
}
/** Stops here. What was answered counts already. */
export async function finishPractice(id: string) {
  try {
    const session = await api.finishPractice(id);
    if (live(id)) patch(id, { session, at: session.items.length, error: undefined });
    else adopt(session);
    preferences.removeItem(draftKey);
    preferences.removeItem(placeKey);
    forgetDrafts(id);
    plots.forget(id);
  } catch (e) {
    toast(failure(e, "Couldn’t end the session. Try again."), { tone: "error" });
  }
}
