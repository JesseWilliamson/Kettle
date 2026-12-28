// Chat sessions live outside React so a reply keeps streaming while you look
// at the graph or another chat. Each session is one chat (or the unsent new
// chat) and notifies its subscribers on every change.
import { useSyncExternalStore } from "react";
import { chatAvailable } from "./account";
import { againGoing, attachFile, dropGoing, readyFiles, type Going } from "./attachments";
import { MAX_FILES } from "./schema/chat";
import { api, failure, type Answer, type Attached, type Chat, type ChatEvent, type ChatMessage, type ChatTurn, type Proposition } from "./api";
import { askChat } from "./chat-stream";
import { currentMind } from "./mind";
import { withEvent, type Entry } from "./interactive/split";
import { returnUsed, takeUsed } from "./interactive/used";
import { type Mark, type Pathway, type Piece } from "./schema/pathway";
import { getRoute, navigate } from "./route";
import { checkJobs, countSent, loadGraph, loadReview, loadUsage, lookup, setBusy, upsertChat } from "./store";
import { toast } from "@/components/toaster";
import { chatPad, drawings, drawingTurn, forgetDrafts, giveBack, moveDraft, type PadDraft, type Sendable } from "./draw/pads";
import { bringBack } from "./draw/reopen";
import { leftOut, plots, type Along, type PlotDraft } from "./plot/drafts";
import { calculatorNow, moveLesson, teach } from "./plot/teach";
import { boardNow, moveBoardLesson, teachBoard } from "./draw/teach";
import { newTurn } from "./draw/hands";
import { learningChanged } from "./speech/learning";
import { wordsMet } from "./speech/words";
import type { Word } from "./schema/timeline";
import type { AlongSaid } from "./timeline/along";
import { forgetTimeline, giveTimelineBack, moveTimeline, takeTimeline } from "./timeline/log";
import { pointedAway } from "./timeline/pointer";
import { messageSent } from "./timeline/reader";
import { forgetStates, giveStatesBack, moveStates, statesSent } from "./timeline/states";
import { voice } from "./voice";
import { stillIn } from "./voice/said";

export type LocalMessage = ChatMessage & {
  /** Stable React key while the server id is still unknown. */
  key?: string;
  /** Assistant replies: streaming, or how they ended early. */
  state?: "streaming" | "error" | "stopped";
  /** User messages sent from here: the attached propositions themselves. */
  attached?: Proposition[];
  /** User messages sent from here: the drawing itself. */
  drawn?: PadDraft;
  /** The same for a plot. */
  plotted?: PlotDraft;
  /** User messages sent by choosing a piece on the map. */
  jump?: string;
  /** Replies sent here: their interactive pages, from the first sign of one. */
  pages?: Entry[];
  /** Replies sent here: a diagram is being drawn. */
  sketching?: "diagram" | "sketch";
  /** Replies sent here: the question that is being looked up on the web. */
  looking?: string;
};
export type SessionView = {
  chatId?: string;
  title?: string;
  pathway?: Pathway;
  messages: LocalMessage[];
  status: "new" | "loading" | "ready" | "missing" | "error";
  loadError?: string;
  draft: string;
  attachments: Proposition[];
  /** Files for the next message or answer, some still on their way up. */
  files: Going[];
  busy: boolean;
};

let uids = 0;
const localId = (prefix: string) => prefix + "local-" + ++uids;

export class Session {
  readonly uid = ++uids;
  private listeners = new Set<() => void>();
  private controller?: AbortController;
  /** A reply to a question that Claude hasn't finished assessing. The assessment may add to the graph. */
  private unassessed = false;
  private pendingText = "";
  private frame = 0;
  /** What was told of the work before the last message sent from here, in case it is sent again. */
  private told?: { id: string; words?: Word[] } & Pick<ChatTurn, "timeline" | "moments">;
  /** What was dictated into the draft. It stays with the draft, which outlives its box. */
  private dictated: Word[][] = [];
  /** A voice conversation is on: the replies are read aloud (lib/voice/partner.ts). */
  aloud = false;
  /** Runs something when that voice comes to it. */
  shows?: (run: () => void) => void;
  view: SessionView;

  /** `chat`: as it is, when that is known. */
  constructor(chatId?: string, chat?: Chat) {
    this.view = {
      chatId,
      messages: [],
      status: chatId ? "loading" : "new",
      draft: "",
      attachments: [],
      files: [],
      busy: false,
    };
    if (chat) this.show(chat);
    else if (chatId) void this.load();
  }
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  private set(patch: Partial<SessionView>) {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach((l) => l());
  }
  private patchMessage(id: string, patch: Partial<LocalMessage> | ((m: LocalMessage) => Partial<LocalMessage>)) {
    this.set({
      messages: this.view.messages.map((m) =>
        m.id === id ? { ...m, ...(typeof patch === "function" ? patch(m) : patch) } : m,
      ),
    });
  }

  async load() {
    const id = this.view.chatId;
    if (!id) return;
    this.set({ status: "loading", loadError: undefined });
    try {
      const chat = await api.chat(id);
      if (this.view.busy) return;
      this.show(chat);
    } catch (e) {
      const missing = e instanceof Error && "status" in e && (e as { status: number }).status === 404;
      this.set(missing ? { status: "missing" } : { status: "error", loadError: failure(e, "Couldn’t load this chat.") });
    }
  }
  private show({ title, pathway, messages }: Chat) {
    this.set({ status: "ready", title, pathway, messages: messages.map((m) => (m.error ? { ...m, state: "error" } : m)) });
  }
  /** `said`: what of it was just dictated. */
  setDraft(draft: string, said?: Word[]) {
    // Another text begins.
    if (!draft.trim()) this.dictated = [];
    if (said) this.dictated = [...this.dictated, said];
    this.set({ draft });
  }
  /** What is still in the draft of what was dictated. */
  said = () => stillIn(this.dictated, this.view.draft);
  attach(node: Proposition) {
    if (this.view.attachments.some((a) => a.id === node.id) || this.view.attachments.length >= 10) return;
    this.set({ attachments: [...this.view.attachments, node] });
  }
  detach(id: string) {
    this.set({ attachments: this.view.attachments.filter((a) => a.id !== id) });
  }
  addFiles(files: File[]) {
    const room = MAX_FILES - this.view.files.length;
    if (files.length > room) toast(`A message can take ${MAX_FILES} files.`, { tone: "error" });
    for (const file of files.slice(0, room)) {
      const going = attachFile(file, (key, patch) => this.set({ files: this.view.files.flatMap((f) => (f.key !== key ? [f] : patch ? [{ ...f, ...patch }] : [])) }));
      this.set({ files: [...this.view.files, going] });
    }
  }
  removeFile(key: string) {
    const going = this.view.files.find((f) => f.key === key);
    if (going) dropGoing(going);
    this.set({ files: this.view.files.filter((f) => f.key !== key) });
  }
  setTitle(title: string) {
    this.set({ title });
  }

  /** Sends a message. Returns false when nothing could be sent. `spoken`: it
      was said in a conversation. `words`: when they were said, also when they were
      dictated, and `moments`: pictures of what stood there meanwhile. */
  send(
    text = this.view.draft,
    attachments = this.view.attachments,
    { jump, drawn, plotted, spoken = false, words = text === this.view.draft ? this.said() : undefined, moments, keepDraft = !!jump, files = keepDraft ? [] : readyFiles(this.view.files) }: { jump?: string; spoken?: boolean; keepDraft?: boolean; files?: Attached[] } & AlongSaid = {},
  ) {
    const message = text.trim();
    if (!(message || drawn || plotted || files.length) || this.view.busy || !chatAvailable) return false;
    const now = new Date().toISOString();
    const userId = localId("m_");
    const user: LocalMessage = {
      id: userId,
      key: userId,
      role: "user",
      text: message,
      at: now,
      ...(attachments.length ? { attachments: attachments.map((a) => a.id), attached: attachments } : {}),
      ...(jump ? { jump } : {}),
      ...(files.length ? { files } : {}),
      ...sentDrawing({ drawn, plotted }),
    };
    const turn = { chatId: this.view.chatId, text: message, attachments: attachments.map((a) => a.id), ...(jump ? { jump } : {}), ...turnFiles(files), ...turnDrawing({ drawn, plotted }), ...(words && moments ? { moments } : {}) };
    if (!keepDraft && !spoken) this.dictated = [];
    // Choosing a piece leaves what is being written alone, and so does speech.
    this.begin(user, turn, keepDraft ? {} : { ...(spoken ? {} : { draft: "" }), attachments: [], files: this.without(files) }, spoken, words);
    return true;
  }
  private without = (sent: Attached[]) => this.view.files.filter((f) => !sent.some((s) => s.id === f.file?.id));
  /** Sends a sentence of the app's own. */
  ask(text: string) {
    return this.send(text, [], { keepDraft: true });
  }
  /** Has the teacher open a review, in which the person has written nothing yet. */
  open() {
    const { chatId, busy } = this.view;
    if (!chatId || busy || !chatAvailable) return;
    const id = localId("m_");
    this.begin({ id, key: id, role: "user", text: "", at: new Date().toISOString(), opens: true }, { chatId, text: "", opens: true });
  }
  /** Goes to a piece of the pathway. */
  goTo(piece: Piece) {
    return this.send("Let’s work on “" + piece.title + "”.", [], { jump: piece.id });
  }
  /** Marks a piece as known or skipped, or takes that back. */
  async mark(piece: Piece, mark: Mark | null) {
    const { chatId } = this.view;
    if (!chatId) return;
    try {
      this.setPathway(await api.markPiece(chatId, piece.id, mark));
    } catch (e) {
      toast(failure(e, "Couldn’t change this piece. Try again."), { tone: "error" });
    }
  }
  private setPathway(pathway: Pathway) {
    this.set({ pathway });
    const { chatId: id } = this.view;
    if (id) upsertChat({ id, pathway: { topic: pathway.topic, shown: pathway.shown, total: pathway.total } });
  }
  /** Answers the question the last reply ended with. Returns whether it was sent. */
  answer(answer: Answer, along: AlongSaid = {}) {
    const { chatId, busy, messages } = this.view;
    if (!chatId || busy || !chatAvailable || messages.at(-1)?.question?.id !== answer.questionId) return false;
    const id = localId("m_");
    // Files don't go with something said or written in a lesson: they wait for the next message.
    const files = /^(say|write)$/.test(messages.at(-1)!.question!.kind) ? [] : readyFiles(this.view.files);
    // The answered card shows this message, so it needs no text of its own.
    const user: LocalMessage = { id, key: id, role: "user", text: "", at: new Date().toISOString(), answer, ...(files.length ? { files } : {}), ...sentDrawing(along) };
    const { words, moments } = along;
    this.begin(user, { chatId, answer, ...turnFiles(files), ...turnDrawing(along), ...(moments ? { moments } : {}) }, { files: this.without(files) }, false, words);
    return true;
  }

  private begin(user: LocalMessage, turn: ChatTurn, patch: Partial<SessionView> = {}, spoken = false, words?: Word[]) {
    // Who writes has moved on from the reply that is read aloud. What was said just before that began is only sent now.
    if (!spoken) voice.stopReading();
    const pad = chatPad(this.view.chatId);
    newTurn();
    pointedAway();
    turn = { ...turn, ...currentMind(), ...calculatorNow(pad), ...boardNow(pad), ...takeTimeline(pad, words, leftOut(pad)) };
    messageSent();
    statesSent(pad);
    this.told = { id: user.id, words, timeline: turn.timeline, moments: turn.moments };
    if (!user.opens) countSent(!!user.answer);
    if (this.aloud) turn = { ...turn, aloud: spoken ? "spoken" : "typed" };
    const now = user.at;
    const used = turn.chatId ? takeUsed(turn.chatId) : [];
    if (used.length) turn = { ...turn, interactives: used };
    const replyId = localId("m_");
    const reply: LocalMessage = { id: replyId, key: replyId, role: "assistant", text: "", at: now, steps: [], state: "streaming" };
    this.set({
      messages: [...this.view.messages, user, reply],
      ...patch,
      busy: true,
    });
    if (this.view.chatId) setBusy(this.view.chatId, true);
    if (user.plotted) plots.markSent(pad, user.plotted);
    if (user.drawn) drawings.markSent(pad, user.drawn);
    void this.stream(replyId, turn);
  }

  /** What the teacher does beside the chat, now or when its voice is there. */
  private showing(run: () => void) {
    if (this.shows) this.shows(run);
    else run();
  }

  private async stream(replyId: string, turn: ChatTurn) {
    const controller = new AbortController();
    this.controller = controller;
    const timeout = window.setTimeout(() => controller.abort(new DOMException("Timeout", "TimeoutError")), 300000);
    let failed = "";
    // Whether the server took the message. It stores it before the reply starts,
    // so any part of a reply, or a stored reply, shows that it did.
    let taken = false;
    const flush = () => {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      if (!this.pendingText) return;
      const text = this.pendingText;
      this.pendingText = "";
      this.patchMessage(replyId, (m) => ({ text: m.text + text }));
    };
    // The one place stream events are handled. A new event type gets a case here
    // and an entry in ChatEvent (lib/schema/chat.ts).
    const onEvent = (event: ChatEvent) => {
      if (this.controller !== controller) return;
      if (event.type === "heard" || event.type === "text" || event.type === "tool" || event.type === "question" || event.type === "interactive" || event.type === "diagram" || event.type === "sketch" || event.type === "calculator" || event.type === "board" || event.type === "lookup" || event.type === "checked" || (event.type === "done" && event.messageId))
        taken = true;
      switch (event.type) {
        case "chat":
          this.adopt(event.id, event.title);
          break;
        case "text":
          this.pendingText += event.text;
          if (!this.frame) this.frame = requestAnimationFrame(flush);
          break;
        case "tool":
          flush();
          // Also when a drawing didn't come out.
          this.patchMessage(replyId, (m) => ({
            sketching: undefined,
            looking: undefined,
            steps: [...(m.steps || []), { tool: event.name, label: event.label || event.name, detail: event.detail }],
          }));
          break;
        case "question":
          flush();
          this.patchMessage(replyId, { question: event.question });
          break;
        case "checked": {
          // Theirs, with what the app made of it.
          const theirs = this.sentWith(replyId);
          if (theirs?.answer) this.patchMessage(theirs.id, { answer: { ...theirs.answer, ...event.answer } });
          break;
        }
        case "words":
          wordsMet(event.lang, event.words);
          break;
        case "learning":
          flush();
          // The newest of a language counts.
          this.patchMessage(replyId, (m) => ({ learning: [...(m.learning ?? []).filter((l) => l.lang !== event.learning.lang), event.learning] }));
          learningChanged();
          break;
        case "interactive":
          flush();
          this.patchMessage(replyId, (m) => ({ pages: withEvent(m.pages, event) }));
          break;
        case "sketch": {
          flush();
          const { ref } = event;
          this.patchMessage(replyId, (m) => ({ sketching: ref ? undefined : "sketch", ...(ref ? { sketches: [...(m.sketches ?? []).filter((s) => s.id !== ref.id), ref] } : {}) }));
          break;
        }
        case "diagram": {
          flush();
          const { ref } = event;
          this.patchMessage(replyId, (m) => ({ sketching: ref ? undefined : "diagram", ...(ref ? { diagrams: [...(m.diagrams ?? []).filter((d) => d.id !== ref.id), ref] } : {}) }));
          break;
        }
        case "calculator":
          flush();
          this.patchMessage(replyId, { calculator: event.ref });
          this.showing(() => teach(chatPad(this.view.chatId), event.patch));
          break;
        case "board":
          flush();
          this.patchMessage(replyId, { board: event.ref });
          this.showing(() => teachBoard(chatPad(this.view.chatId), event.patch));
          break;
        case "lookup": {
          flush();
          const { question, sources } = event;
          this.patchMessage(replyId, (m) => {
            const more = sources?.filter((s) => !m.sources?.some((old) => old.id === s.id)) ?? [];
            return { looking: sources ? undefined : question, ...(more.length ? { sources: [...(m.sources ?? []), ...more] } : {}) };
          });
          break;
        }
        case "added":
          this.patchMessage(replyId, (m) => ({ added: [...(m.added ?? []).filter((a) => a.id !== event.added.id), event.added] }));
          void loadGraph();
          break;
        case "pathway":
          this.setPathway(event.pathway);
          if (event.map) this.patchMessage(replyId, { map: event.map });
          break;
        case "error":
          failed ||= event.message;
          break;
        case "done":
          flush();
          this.patchMessage(replyId, {
            ...(event.messageId ? { id: event.messageId } : {}),
            ...(event.usd !== undefined ? { usd: event.usd } : {}),
            ...(event.model ? { model: event.model } : {}),
          });
          if (event.messageId) replyId = event.messageId;
          break;
      }
    };
    try {
      await askChat(turn, onEvent, controller.signal);
      flush();
      if (failed) this.patchMessage(replyId, { state: "error", error: failed });
      else this.patchMessage(replyId, { state: undefined });
    } catch (e) {
      flush();
      if (this.controller !== controller) return;
      const reason = controller.signal.reason;
      if (controller.signal.aborted && !(reason instanceof DOMException && reason.name === "TimeoutError"))
        this.patchMessage(replyId, { state: "stopped" });
      else
        this.patchMessage(replyId, {
          state: "error",
          error: controller.signal.aborted
            ? "The reply took too long. Try again."
            : e instanceof TypeError
              ? "Couldn’t get a reply. Check your connection and try again."
              : failure(e, "Couldn’t get a reply. Try again."),
        });
    } finally {
      window.clearTimeout(timeout);
    }
    if (this.controller !== controller) return;
    this.controller = undefined;
    this.set({ busy: false });
    if (!taken && turn.chatId) returnUsed(turn.chatId, turn.interactives);
    if (!taken) {
      giveTimelineBack(chatPad(this.view.chatId), turn.timeline);
      giveStatesBack(chatPad(this.view.chatId));
      this.told = { ...this.told!, timeline: undefined };
    }
    const unseen = taken ? undefined : this.sentWith(replyId);
    if (unseen?.plotted) plots.giveBack(chatPad(this.view.chatId), unseen.plotted);
    if (unseen?.drawn) giveBack(chatPad(this.view.chatId), unseen.drawn);
    if ("answer" in turn && !taken) this.reopen(replyId);
    const id = this.view.chatId;
    if (id) {
      setBusy(id, false);
      upsertChat({ id, updatedAt: new Date().toISOString(), messages: this.view.messages.length });
    }
    void loadUsage();
    // The question, what the user sent, and this reply. Typed text may be an answer too.
    if (("answer" in turn && taken) || this.view.messages.at(-3)?.question) this.unassessed = true;
    // The server has started to read an answer into the graph by the time the
    // reply that assessed it ends.
    if (this.unassessed && !this.view.messages.find((m) => m.id === replyId)?.state) {
      this.unassessed = false;
      void checkJobs();
      // A wrong choice counts at once, and nothing is read into the graph for it.
      void loadReview();
    }
  }

  /** The first stream event names the chat: a new one gets its id here. */
  private adopt(id: string, title: string) {
    const wasNew = !this.view.chatId;
    this.set({ chatId: id, title: title || this.view.title, status: "ready" });
    sessions.set(id, this);
    setBusy(id, true);
    upsertChat({ id, title: title || "New chat", updatedAt: new Date().toISOString() });
    if (wasNew) {
      moveDraft(chatPad(), chatPad(id));
      plots.move(chatPad(), chatPad(id));
      moveLesson(chatPad(), chatPad(id));
      moveBoardLesson(chatPad(), chatPad(id));
      moveTimeline(chatPad(), chatPad(id));
      moveStates(chatPad(), chatPad(id));
      if (fresh === this) fresh = undefined;
      const route = getRoute();
      if (route.view === "chat" && !route.chatId) navigate({ view: "chat", chatId: id }, { replace: true });
    }
  }

  stop() {
    this.controller?.abort();
  }
  /** The person's message before a reply. */
  private sentWith(replyId: string): LocalMessage | undefined {
    return this.view.messages[this.view.messages.findIndex((m) => m.id === replyId) - 1];
  }
  /** Takes a failed or stopped exchange back out of the chat. */
  private takeBack(replyId: string) {
    const i = this.view.messages.findIndex((m) => m.id === replyId);
    const question = this.view.messages[i - 1];
    if (i < 1 || question?.role !== "user") return;
    this.set({ messages: this.view.messages.filter((_, k) => k !== i && k !== i - 1) });
    return question;
  }
  /** An answer that wasn't taken: the card reopens with what was entered. */
  private reopen(replyId: string) {
    const reply = this.view.messages.find((m) => m.id === replyId);
    if (!reply?.state) return;
    const sent = this.takeBack(replyId);
    if (sent?.files) this.set({ files: [...sent.files.map(againGoing), ...this.view.files] });
    if (reply.state !== "error") return;
    toast(reply.error || "Couldn’t send your answer. Try again.", { tone: "error" });
    // Answered elsewhere: show the chat as it is now.
    if (/no longer open/.test(reply.error || "")) void this.load();
  }
  /** What was told with a message that goes again. The pictures aren't kept on the
      server, and stand on the clock of the list. */
  private tellAgain({ id }: LocalMessage) {
    const told = this.told?.id === id ? this.told : undefined;
    giveTimelineBack(chatPad(this.view.chatId), told?.timeline);
    return told;
  }
  retry(replyId: string) {
    if (this.view.busy) return;
    // The server already has the answer and takes only one, or has words that
    // can't be sent again (`spoken`). So ask for the reply to pick up from it.
    const i = this.view.messages.findIndex((m) => m.id === replyId);
    // A drawing sent before this page opened is there too, and not here.
    const sent = this.view.messages[i - 1];
    if (sent?.answer || sent?.spoken || (sent?.drawing && !sent.drawn && !sent.plotted)) return void this.send("Please continue.", [], { files: [] });
    const question = this.takeBack(replyId);
    if (question?.opens) this.open();
    else if (question) {
      const told = this.tellAgain(question);
      this.send(question.text, attachedTo(question), { jump: question.jump, drawn: question.drawn, plotted: question.plotted, words: told?.words, moments: told?.moments, files: question.files ?? [] });
    }
  }
  edit(replyId: string) {
    if (this.view.busy) return;
    const question = this.takeBack(replyId);
    if (!question) return;
    this.set({ draft: question.text, attachments: attachedTo(question), files: [...(question.files ?? []).map(againGoing), ...this.view.files] });
    const words = this.tellAgain(question)?.words;
    this.dictated = words ? [words] : [];
    if (question.drawn) giveBack(chatPad(this.view.chatId), question.drawn);
    if (question.plotted) plots.giveBack(chatPad(this.view.chatId), question.plotted);
    if (!question.drawn && !question.plotted && question.drawing) void bringBack(this.view.chatId, question.drawing);
  }
  /** Ends this session for good, e.g. when its chat is deleted. */
  close() {
    this.controller?.abort();
    this.controller = undefined;
  }
}

const turnFiles = (files: Attached[]): Pick<ChatTurn, "files"> => (files.length ? { files: files.map(({ id, name }) => ({ id, name })) } : {});
/** A plot goes beside the drawing, or in its place when there is none. */
function turnDrawing({ drawn, plotted }: Along): Pick<ChatTurn, "drawing"> {
  const plot = plotted && { ...drawingTurn(plotted), kind: "plot" as const };
  return drawn ? { drawing: { ...drawingTurn(drawn), ...(plot ? { plot } : {}) } } : plot ? { drawing: plot } : {};
}
/** Both as the message shows them until the chat is loaded again. */
function sentDrawing({ drawn, plotted }: Along): Pick<LocalMessage, "drawing" | "drawn" | "plotted"> {
  const shown = ({ picture: { w, h }, text, accent, custom }: Sendable) => ({ id: "", images: [{ w, h }], ...(text ? { text } : {}), scene: true, ...(accent ? { accent } : {}), ...(custom ? { custom } : {}) });
  const plot = plotted && { ...shown(plotted), kind: "plot" as const };
  if (!drawn) return plot ? { plotted, drawing: plot } : {};
  return { drawn, ...(plot ? { plotted } : {}), drawing: { ...shown(drawn), ...(plot ? { plot } : {}) } };
}

/** The propositions a user message was sent with, as far as they are known. */
function attachedTo(m: LocalMessage): Proposition[] {
  if (m.attached) return m.attached;
  return (m.attachments || []).map((id) => lookup(id)).filter((n): n is Proposition => !!n);
}

const sessions = new Map<string, Session>();
let fresh: Session | undefined;

/** The session for a chat id, or the unsent new chat. */
export function sessionFor(chatId?: string): Session {
  if (!chatId) {
    // Next reports a new address a little late. A new chat that just got its id
    // must not turn into another empty one, and lose its focus, meanwhile.
    const now = getRoute();
    if (now.view === "chat" && now.chatId) return sessionFor(now.chatId);
    return (fresh ??= new Session());
  }
  let s = sessions.get(chatId);
  if (!s) {
    s = new Session(chatId);
    sessions.set(chatId, s);
  }
  return s;
}
/** Starts a new chat, optionally with propositions attached. */
export function startChat(attachments: Proposition[] = []) {
  // Words not sent yet are kept, and what is attached joins them. Without any,
  // what an earlier click attached makes way.
  const unsent = fresh && !fresh.view.messages.length && (!attachments.length || fresh.view.draft.trim() || fresh.view.files.length);
  if (!fresh || !unsent) fresh = new Session();
  for (const a of attachments) fresh.attach(a);
  navigate({ view: "chat" });
  return fresh;
}
/** Shows a review the server has made, or goes on with it. The teacher begins a new one. */
export function openReview(chat: Chat) {
  let s = sessions.get(chat.id);
  if (!s) sessions.set(chat.id, (s = new Session(chat.id, chat)));
  const { messages, ...summary } = chat;
  upsertChat({ ...summary, messages: messages.length, pathway: chat.pathway });
  navigate({ view: "chat", chatId: chat.id });
  if (!messages.length && !s.view.messages.length) s.open();
}
export function forgetSession(chatId: string) {
  sessions.get(chatId)?.close();
  sessions.delete(chatId);
  setBusy(chatId, false);
  forgetDrafts(chatId);
  plots.forget(chatId);
  forgetTimeline(chatId);
  forgetStates(chatId);
}
export const useSession = (session: Session) => useSyncExternalStore(session.subscribe, () => session.view);

window.addEventListener("learnbetter:chat-title", (e) => {
  const { id, title } = (e as CustomEvent<{ id: string; title: string }>).detail;
  sessions.get(id)?.setTitle(title);
});
window.addEventListener("learnbetter:chat-deleted", (e) => forgetSession((e as CustomEvent<string>).detail));
