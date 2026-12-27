// Practice (cloud/PRACTICE.md): sessions of questions about what the person
// most likely lost. Code picks the piece and how demanding the question is
// (lib/practice/choose.ts); the model judges an answer and writes the next
// question in one call (practice-turn.ts). A session is a document of its own,
// not a chat, so nothing reads it for the graph: the pieces are known beforehand
// and what an answer counts for goes straight into the log (memory.ts).
import type Anthropic from "@anthropic-ai/sdk";
import type { ChatEvent, Drawing } from "@/lib/schema/chat";
import type { Dispute } from "@/lib/schema/knowledge";
import { CLAUDE_MIND, effortFor, isClaude, isEffort, isModel, type Effort } from "@/lib/schema/models";
import { choose, isReady, readyAt, upNext, type Candidate, type Choice } from "@/lib/practice/choose";
import { places, type Place } from "@/lib/practice/forms";
import { lengths, type Outcome, type PracticeAnswer, type PracticeHome, type PracticeItem, type PracticeSession, type Topic } from "@/lib/schema/practice";
import { explain } from "./ai";
import type { Checks } from "./checks";
import { isChatId, newId, type createChats } from "./chats";
import type { Storage } from "./clients";
import { createDocument } from "./document";
import { loadPictures, sentBlocks } from "./drawing-content";
import { checkDrawing, type CheckedDrawing, type Drawings } from "./drawings";
import { Invalid } from "./errors";
import { isNodeId, type createGraph } from "./graph";
import { answersIn, scheduler, type Memory } from "./memory";
import type { createNotes } from "./notes";
import { around, candidates, readyAgain, type Known } from "./practice-pieces";
import { PRACTICE_PROMPT, PRACTICE_TOOL } from "./practice-prompt";
import {
  answerTo,
  arrived,
  asking,
  counted,
  judgementIn,
  judging,
  known,
  NOTHING,
  outcomeIn,
  questionIn,
  turnsOf,
  type Idea,
  type Judgement,
  type Next,
  type Plan,
  type StoredItem,
} from "./practice-turn";
import { publicSketches } from "./sketches";
import { cost, type createUsage } from "./usage";

type Block = Anthropic.Beta.BetaContentBlockParam;
type Message = Anthropic.Beta.BetaMessageParam;
type StoredSession = {
  version: 1;
  id: string;
  at: string;
  updatedAt: string;
  length: number;
  /** The chat or note its pieces come from, or the one piece it is about. */
  topic?: string;
  node?: string;
  /** What that is called. */
  about?: string;
  /** They wanted to go on although nothing was due. */
  ahead?: true;
  items: StoredItem[];
  /** When the turn now running began. */
  busy?: string;
  done?: true;
  due?: number[];
};
type Doing = "ask" | "answer" | "judge" | "again";
type Prepared = { id: string; doing: Doing; place: Place; model: string; effort: Effort; instead?: unknown; answer?: unknown; drawing: CheckedDrawing | null };

const HOUR = 60 * 60 * 1000;
/** One left alone for this long is over. */
const STALE = 24 * HOUR;
/** A turn is cut off after 270 s (chat-stream.ts). */
const TURN = 280 * 1000;
const NEXT = 5;
/** What a question may build on: pieces they more likely have than not. */
const HAVE = 0.5;
const NEAR = 5;
const TOPICS = 200;
const minutes = (ms: number) => Math.ceil(ms / 60_000);
const maxTokens = (effort: Effort) => (effort === "low" || effort === "medium" ? 16000 : 32000);
const GONE = "This practice session no longer exists. Start a new one.";
const CLOSED = "That question is no longer open.";

const publicItem = ({ question, form, demand, reason, figure, answer, drawing, outcome, feedback, changes, retry, error, about, hidden }: StoredItem): PracticeItem => ({
  question,
  form,
  demand,
  reason,
  ...(figure ? { figure: publicSketches([figure])[0] } : {}),
  ...(answer ? { answer } : {}),
  ...(drawing ? { drawing } : {}),
  ...(retry ? { retry } : {}),
  ...(error ? { error } : {}),
  // Only now may they see what it was about and what was right.
  ...(outcome ? { outcome, feedback, changes, piece: { id: about.id, name: about.name }, key: hidden.order ?? hidden.correct } : {}),
});
export const publicSession = ({ id, at, length, about, topic, node, items, busy, done, due }: StoredSession, now: number): PracticeSession => ({
  id,
  at,
  length,
  ...(about ? { about } : {}),
  ...(topic ? { topic } : {}),
  ...(node ? { node } : {}),
  items: items.map(publicItem),
  ...(busy && now - Date.parse(busy) < TURN ? { busy: true } : {}),
  ...(done ? { done: true } : {}),
  ...(due ? { due } : {}),
});

export function createPractice({
  client,
  model: usual = CLAUDE_MIND.model,
  s3,
  bucket,
  graph,
  memory,
  checks,
  chats,
  notes,
  drawings,
  usage,
  now = () => new Date(),
}: {
  client: Pick<Anthropic, "beta">;
  model?: string;
  s3: Storage;
  bucket: string;
  graph: Pick<ReturnType<typeof createGraph>, "read">;
  memory: Pick<Memory, "read" | "recall" | "record">;
  checks: Pick<Checks, "overview">;
  chats: Pick<ReturnType<typeof createChats>, "list">;
  notes: Pick<ReturnType<typeof createNotes>, "index">;
  drawings: Drawings;
  usage: Pick<ReturnType<typeof createUsage>, "startTurn" | "recordModel">;
  now?: () => Date | number;
}) {
  const time = () => new Date(now()).getTime();
  const iso = () => new Date(now()).toISOString();
  const index = createDocument<{ version: 1; open?: string }>({ s3, bucket, path: "practice/index.json", shape: (doc) => ({ ...doc, version: 1 }) });
  const document = (id: string) => {
    if (!isChatId(id)) throw new Invalid(GONE);
    return createDocument<StoredSession | null>({ s3, bucket, path: `practice/${id}.json`, shape: (doc) => doc ?? null });
  };
  /** Changes a session that is there. */
  async function update(account: string, id: string, change: (session: StoredSession) => StoredSession): Promise<StoredSession> {
    const saved = await document(id).update(account, (session) => {
      if (!session) throw new Invalid(GONE);
      const next = change(session);
      return next === session ? session : { ...next, updatedAt: iso() };
    });
    return saved!;
  }
  const itemIn = (session: StoredSession, id: unknown) => session.items.find((i) => i.question.id === id);
  const withItem = (session: StoredSession, id: string, change: (item: StoredItem) => StoredItem): StoredSession => {
    if (!itemIn(session, id)) throw new Invalid(CLOSED);
    return { ...session, items: session.items.map((i) => (i.question.id === id ? change(i) : i)) };
  };
  const view = (session: StoredSession) => publicSession(session, time());

  // Pieces --------------------------------------------------------------------

  async function load(account: string): Promise<Known> {
    const [{ nodes, chains }, log, { disputes }] = await Promise.all([graph.read(account), memory.read(account), checks.overview(account)]);
    const { recall } = await memory.recall(account, nodes);
    return { nodes, chains, recall, memory: log, disputes: disputes as Record<string, Dispute[]> };
  }
  const piecesOf = async (known: Known) => candidates(known, await scheduler());
  /** Those a session is about. */
  const within = (pieces: Candidate[], { topic, node }: Pick<StoredSession, "topic" | "node">) =>
    node ? around(pieces, node) : topic ? pieces.filter((p) => p.topics.includes(topic)) : pieces;

  async function topicsOf(account: string, pieces: Candidate[], place: Place): Promise<Topic[]> {
    const [{ sources }, listed, written] = await Promise.all([graph.read(account), chats.list(account), notes.index(account)]);
    const names = new Map([
      ...Object.values(sources).map((s) => ["src:" + s.id, s.name] as const),
      ...listed.map((c) => ["chat:" + c.id, c.title] as const),
      ...written.map((n) => ["note:" + n.id, n.name] as const),
    ]);
    const topics = new Map<string, Topic>();
    for (const piece of pieces)
      for (const key of piece.topics) {
        const name = names.get(key);
        if (!name) continue;
        const topic = topics.get(key) ?? { key, name, pieces: 0, ready: 0 };
        topics.set(key, { ...topic, pieces: topic.pieces + 1, ready: topic.ready + Number(isReady(piece, { place, now: time() })) });
      }
    return [...topics.values()].sort((a, b) => b.ready - a.ready || b.pieces - a.pieces || a.name.localeCompare(b.name)).slice(0, TOPICS);
  }

  /** Ends a session, now or because it was left alone. What was answered counts already. */
  async function finish(account: string, id: string): Promise<PracticeSession> {
    const [log, fsrs] = await Promise.all([memory.read(account), scheduler()]);
    const session = await update(account, id, (session) => ended(session, log, fsrs));
    await index.update(account, (doc) => (doc.open === id ? { version: 1 } : doc));
    return view(session);
  }
  function ended(session: StoredSession, log: Known["memory"], fsrs: Awaited<ReturnType<typeof scheduler>>): StoredSession {
    if (session.done) return session;
    const items = session.items.filter((i) => i.answer);
    const asked = new Set(items.flatMap((i) => (i.outcome && i.outcome !== "void" ? i.tests.map((t) => t.id) : [])));
    return { ...session, items, done: true, due: readyAgain(asked, log, fsrs).map(minutes).sort((a, b) => a - b) };
  }

  // What the page asks for ----------------------------------------------------

  const placeOf = (value: unknown): Place => {
    if (!places.includes(value as Place)) throw new Invalid("place must be keys or touch.");
    return value as Place;
  };
  async function home(account: string, input: { place?: unknown }): Promise<PracticeHome> {
    const place = placeOf(input.place);
    const [data, { open }] = await Promise.all([load(account), index.read(account)]);
    const pieces = await piecesOf(data);
    const at = time();
    const ready = pieces.filter((p) => isReady(p, { place, now: at }));
    const first = upNext(pieces, NEXT, { place, now: at });
    const [topics, session] = await Promise.all([topicsOf(account, pieces, place), open ? document(open).read(account) : null]);
    const byId = new Map(pieces.map((p) => [p.id, p]));
    if (session && !session.done && at - Date.parse(session.updatedAt) > STALE) await finish(account, session.id);
    else if (session && !session.done)
      return { ...page(), open: { id: session.id, asked: session.items.filter((i) => i.outcome).length, length: session.length, ...(session.about ? { about: session.about } : {}) } };
    return page();
    function page(): PracticeHome {
      return {
        answers: answersIn(data.memory).map((t) => minutes(Date.parse(t))),
        next: first.map(({ id, why, for: other }) => {
          const { chance, asked } = byId.get(id)!;
          return {
            id,
            name: data.nodes[id].name,
            reason: { why, ...(other ? { for: data.nodes[other]?.name } : {}) },
            ...(chance === undefined ? {} : { chance }),
            ...(data.recall[id]?.basis ? { basis: data.recall[id].basis } : {}),
            ...(asked ? { asked: new Date(asked).toISOString() } : {}),
          };
        }),
        ready: ready.length,
        due: pieces
          .filter((p) => !ready.includes(p))
          .map((p) => minutes(readyAt(p, place)))
          .sort((a, b) => a - b),
        pieces: pieces.length,
        topics,
      };
    }
  }

  async function start(account: string, input: { length?: unknown; topic?: unknown; node?: unknown; place?: unknown }): Promise<PracticeSession> {
    const place = placeOf(input.place);
    const { length, topic, node } = input;
    if (!(lengths as readonly unknown[]).includes(length)) throw new Invalid(`length must be one of ${lengths.join(", ")}.`);
    if (topic !== undefined && !(typeof topic === "string" && /^(chat|note|src):[\w-]{1,80}$/.test(topic))) throw new Invalid("There is no such topic.");
    if (node !== undefined && !isNodeId(node)) throw new Invalid("There is no such piece.");
    const data = await load(account);
    const pieces = await piecesOf(data);
    const about = { ...(topic ? { topic: topic as string } : {}), ...(node ? { node: node as string } : {}) };
    const mine = within(pieces, about);
    if (node && !mine.some((p) => p.id === node))
      throw new Invalid(data.nodes[node as string] ? "A fact check found a problem with this one. Settle that in its note first." : "That piece is no longer in your graph.");
    if (!mine.length) throw new Invalid(topic ? "Nothing in your graph comes from there any more." : "There is nothing in your graph to practise yet.");
    // Asking for one topic, one piece or more when nothing is due means now.
    const ahead = !!topic || !!node || !mine.some((p) => isReady(p, { place, now: time() }));
    const name = node ? data.nodes[node as string].name : topic && (await topicsOf(account, mine, place)).find((t) => t.key === topic)?.name;
    const { open } = await index.read(account);
    if (open) await finish(account, open).catch((e) => console.error("practice", e?.name, e?.message));
    const at = iso();
    const session: StoredSession = { version: 1, id: newId("c_"), at, updatedAt: at, length: length as number, ...about, ...(name ? { about: name } : {}), ...(ahead ? { ahead: true } : {}), items: [] };
    await document(session.id).update(account, () => session);
    await index.update(account, () => ({ version: 1, open: session.id }));
    return view(session);
  }
  async function get(account: string, id: unknown): Promise<PracticeSession | null> {
    const session = isChatId(id) ? await document(id).read(account) : null;
    return session && view(session);
  }

  // A turn --------------------------------------------------------------------

  /** Questions about a piece from earlier sessions and this one, latest first. */
  async function before(account: string, id: string, { memory: log }: Known, session: StoredSession): Promise<Next["before"]> {
    const from = (s: StoredSession | null) => (s?.items ?? []).filter((i) => i.about.id === id).map((i) => ({ question: i.question.question, outcome: i.outcome }));
    const here = from(session).reverse();
    const chatsOf = (log.nodes[id]?.reviews ?? []).filter((r) => r.form && r.chat !== session.id).map((r) => r.chat);
    const last = [...new Set(chatsOf.reverse())].slice(0, 2 - here.length);
    const earlier = await Promise.all(last.map((chat) => document(chat).read(account).catch(() => null)));
    return [...here, ...earlier.flatMap((s) => from(s).reverse())].slice(0, 2);
  }
  async function toNext(account: string, choice: Choice | undefined, data: Known, pieces: Candidate[], session: StoredSession): Promise<Next | undefined> {
    if (!choice) return;
    const idea = (id: string): Idea => ({ id, name: data.nodes[id].name, statement: data.nodes[id].statement });
    const piece = pieces.find((p) => p.id === choice.id)!;
    // Something to build on: what they can be expected to have, nearest first.
    const near = pieces.filter((p) => p.id !== piece.id && !p.unshown && (p.chance ?? 0) >= HAVE && (piece.rests.includes(p.id) || p.rests.includes(piece.id) || p.rests.some((r) => piece.rests.includes(r)) || p.topics.some((t) => piece.topics.includes(t))));
    const rank = (p: Candidate) => (piece.rests.includes(p.id) ? 0 : p.rests.includes(piece.id) ? 1 : 2);
    const wants = choice.demand === "recall" ? 0 : choice.demand === "explain" || choice.demand === "use" ? 2 : NEAR;
    return {
      choice,
      idea: idea(piece.id),
      before: await before(account, piece.id, data, session),
      near: near.sort((a, b) => rank(a) - rank(b) || (b.chance ?? 0) - (a.chance ?? 0)).slice(0, wants).map((p) => idea(p.id)),
      ...(choice.for ? { for: data.nodes[choice.for]?.name } : {}),
    };
  }
  /** What may come after this answer. `compared`: how it came out, if that is known already. */
  async function planFor(account: string, session: StoredSession, data: Known, place: Place, compared?: Outcome): Promise<Plan> {
    const pieces = within(await piecesOf(data), session);
    const items = session.items;
    const open = items.at(-1);
    const left = session.length - items.length;
    if (session.done || left <= 0) return {};
    const after = (outcome?: Outcome) =>
      choose(pieces, {
        turns: turnsOf(outcome && open && !open.outcome ? [...items.slice(0, -1), { ...open, outcome }] : items),
        place,
        now: time(),
        left,
        ahead: session.ahead,
        ...(session.node ? { focus: session.node } : {}),
      });
    const next = (choice?: Choice) => toNext(account, choice, data, pieces, session);
    if (!open || open.outcome) {
      const only = await next(after());
      return { good: only, bad: only };
    }
    if (compared) {
      const only = await next(after(compared));
      return { good: only, bad: only };
    }
    const [good, bad] = [after("right"), after("wrong")];
    if (good?.id === bad?.id && good?.demand === bad?.demand) {
      const only = await next(good);
      return { good: only, bad: only };
    }
    return { good: await next(good), bad: await next(bad) };
  }

  function check(input: any): Prepared {
    if (!input || typeof input !== "object" || !isChatId(input.practice)) throw new Invalid(GONE);
    if (!["ask", "answer", "judge", "again"].includes(input.do)) throw new Invalid("do must be ask, answer, judge or again.");
    if (input.model != null && !isModel(input.model)) throw new Invalid("There is no such model to choose.");
    if (input.effort != null && !isEffort(input.effort)) throw new Invalid("There is no such effort to choose.");
    const model = input.model ?? usual;
    return {
      id: input.practice,
      doing: input.do,
      place: placeOf(input.place),
      model,
      effort: effortFor(model, input.effort ?? CLAUDE_MIND.effort),
      instead: input.instead,
      answer: input.answer,
      drawing: checkDrawing(input.drawing),
    };
  }
  /** The answer as it may be stored; throws Invalid when its question isn't open. */
  function given(session: StoredSession, { doing, answer, drawing }: Prepared): PracticeAnswer {
    // By the time somebody tries again, the question after it is there.
    const item = doing === "again" ? itemIn(session, (answer as PracticeAnswer | undefined)?.questionId) : session.items.at(-1);
    const open = item && (doing === "answer" ? !item.answer && !session.done : item.outcome === "half" || item.outcome === "wrong");
    if (!item || !open) throw new Invalid(CLOSED);
    // After a choice they say why in their own words.
    const question = doing === "again" && item.question.kind === "choice" ? { ...item.question, kind: "open" as const } : item.question;
    return answerTo(doing === "again" && question.kind === "open" ? { ...question, confidence: false } : question, answer, !!drawing);
  }
  /** Refuses what can't be done before the stream opens. */
  async function prepare(account: string, input: unknown): Promise<Prepared> {
    const turn = check(input);
    const session = await document(turn.id).read(account);
    if (!session) throw new Invalid(GONE);
    if (turn.doing === "answer" || turn.doing === "again") given(session, turn);
    return turn;
  }

  async function run(account: string, input: unknown, emit: (event: ChatEvent) => void, signal?: AbortSignal, prepared?: Prepared) {
    const turn = prepared ?? check(input);
    const { id, doing, place, model, effort } = turn;
    const fsrs = await scheduler();
    let session = (await document(id).read(account))!;
    if (!session) throw new Invalid(GONE);
    const tell = () => emit({ type: "practice", session: view(session) });
    const done = (usd = 0) => emit({ type: "done", messageId: null, usd, model });
    const last = session.items.at(-1);
    // Steps put in order again need nobody to judge them.
    const again = doing === "again";
    const second = again ? given(session, turn) : undefined;
    const tried = second && itemIn(session, second.questionId)!;
    const compared = tried?.question.kind === "order" ? known(tried, second!) : undefined;
    // Another tab has done it, or a reload asks for what is there.
    const pending = last?.answer && !last.outcome;
    // Asked for a computer, and now they are on a phone.
    const swapped = doing === "ask" && !session.done && !!last && !last.answer && turn.instead === last.question.id;
    if ((doing === "ask" && !swapped && (session.done || (last && !last.outcome))) || (doing === "judge" && !pending)) {
      tell();
      return done();
    }
    if (!compared) await usage.startTurn(account);

    let saved: Drawing | undefined;
    if (turn.drawing) saved = await drawings.save(account, id, turn.drawing);
    try {
      session = await update(account, id, (current) => {
        const busy = iso();
        if (swapped) return { ...current, items: current.items.filter((i) => i.answer || i.question.id !== turn.instead), busy };
        if (doing !== "answer" && !again) return { ...current, busy };
        const answer = given(current, turn);
        const drawing = saved ? { drawing: saved } : {};
        return {
          ...withItem(current, answer.questionId, ({ error: _, ...item }) =>
            again ? { ...item, retry: { answer, ...drawing, ...(compared ? { outcome: compared } : {}) } } : { ...item, answer, ...drawing, answeredAt: iso(), place },
          ),
          ...(compared ? {} : { busy }),
        };
      });
    } catch (e) {
      for (const part of saved ? [saved, ...(saved.plot ? [saved.plot] : [])] : []) await drawings.discard(account, id, part.id).catch((e) => console.error("practice undo", e?.message));
      throw e;
    }
    tell();
    if (compared) return done();

    let spent = 0;
    let error: string | undefined;
    try {
      await (again ? judgeAgain() : judgeAndAsk());
    } catch (e: any) {
      if (!(e instanceof Invalid)) console.error("practice", e?.name, e?.status, e?.message);
      error = e instanceof Invalid ? "That didn’t work out. Try again." : explain(e, signal, model);
    }
    const usd = Math.round(spent * 10000) / 10000;
    session = await update(account, id, ({ busy: _, ...current }) => {
      if (!error) return current;
      if (tried) return withItem(current, tried.question.id, (i) => ({ ...i, retry: { ...i.retry!, error } }));
      const item = current.items.at(-1);
      return !item?.answer || item.outcome ? current : withItem(current, item.question.id, (i) => ({ ...i, error }));
    });
    if (session.done) await index.update(account, (doc) => (doc.open === id ? { version: 1 } : doc));
    tell();
    if (error) emit({ type: "error", message: error });
    done(usd);

    /** One request. Sends the result and the feedback on as they arrive. */
    async function request(messages: Message[], speak: boolean) {
      const stream = client.beta.messages.stream(
        {
          model,
          max_tokens: maxTokens(effort),
          // The same for everybody, so it stays in the cache; somebody at a
          // computer may think for longer than the usual five minutes.
          system: [{ type: "text", text: PRACTICE_PROMPT, cache_control: { type: "ephemeral", ...(place === "keys" ? { ttl: "1h" as const } : {}) } }],
          tools: [PRACTICE_TOOL as unknown as Anthropic.Beta.BetaToolUnion],
          messages,
          thinking: { type: "adaptive" },
          output_config: { effort },
          ...(!isClaude(model) ? { session_id: id } : model.startsWith("claude-haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
        } as Parameters<typeof client.beta.messages.stream>[0],
        { signal },
      );
      let json: string | null = null;
      let told = false;
      let said = "";
      if (speak)
        stream.on("streamEvent", (event) => {
          if (event.type === "content_block_start") json = event.content_block.type === "tool_use" ? "" : null;
          else if (json !== null && event.type === "content_block_delta" && event.delta.type === "input_json_delta") {
            json += event.delta.partial_json;
            const outcome = outcomeIn(json);
            if (!told && outcome && outcome !== "none") {
              told = true;
              sayOutcome(outcome);
            }
            const text = arrived(json, "feedback").trimStart();
            if (told && text.length > said.length) {
              emit({ type: "text", text: text.slice(said.length) });
              said = text;
            }
          }
        });
      let message;
      try {
        message = await stream.finalMessage();
      } catch (e) {
        // A request that failed part-way was still billed for what it used.
        const partial = stream.currentMessage?.usage;
        if (partial) {
          spent += cost(partial, model);
          await usage.recordModel(account, partial, model).catch(() => {});
        }
        throw e;
      }
      spent += cost(message.usage, model);
      const room = await usage.recordModel(account, message.usage, model);
      if (message.stop_reason === "refusal") throw new Invalid("The reply was declined.");
      const call = message.content.find((b) => b.type === "tool_use" && b.name === PRACTICE_TOOL.name) as Anthropic.Beta.BetaToolUseBlock | undefined;
      return { message, call, room };
    }
    /** The same again with what was wrong, once. */
    async function repair(messages: Message[], { message, call, room }: Awaited<ReturnType<typeof request>>, problem: string) {
      console.warn("practice refused:", problem);
      if (!room) throw new Invalid(problem);
      const content: Block[] = call ? [{ type: "tool_result", tool_use_id: call.id, content: problem, is_error: true }] : [{ type: "text", text: problem }];
      return request([...messages, { role: "assistant", content: message.content as Block[] }, { role: "user", content }], false);
    }
    function sayOutcome(outcome: Outcome) {
      const item = session.items.at(-1)!;
      const answer = second ?? (item.answer as PracticeAnswer);
      const compared = again ? undefined : known(item, answer);
      // Wrong for certain stays wrong, unless the question was at fault.
      emit({ type: "practice", outcome: compared && outcome !== "void" && !(compared === "right" && outcome === "half" && answer.thinking) ? compared : outcome });
    }
    async function picture(drawing?: Drawing): Promise<Block[]> {
      if (!drawing) return [];
      const pictures = await loadPictures(drawings, account, id, [drawing]);
      return sentBlocks(drawing, pictures) as Block[];
    }

    async function judgeAgain() {
      const item = tried!;
      const text = [judging(item, second!, { again: true, drawn: !!saved }), asking({}, place, true)].join("\n\n");
      const messages: Message[] = [{ role: "user", content: [...(await picture(saved)), { type: "text", text }] }];
      let reply = await request(messages, true);
      let judged: Judgement;
      try {
        judged = judgementIn(reply.call?.input, item, second!, true);
      } catch (e) {
        if (!(e instanceof Invalid)) throw e;
        reply = await repair(messages, reply, e.message + " Call practice again.");
        judged = judgementIn(reply.call?.input, item, second!, true);
      }
      session = await update(account, id, (s) => withItem(s, item.question.id, (i) => ({ ...i, retry: { ...i.retry!, outcome: judged.outcome, feedback: judged.feedback, error: undefined } })));
    }

    async function judgeAndAsk() {
      const item = session.items.at(-1);
      const answer = item && !item.outcome ? (item.answer as PracticeAnswer | undefined) : undefined;
      let data = await load(account);
      const sure = answer && !answer.thinking ? known(item!, answer) : undefined;
      // Known at once, so they needn't wait for the explanation to hear it.
      if (sure) emit({ type: "practice", outcome: sure });
      const plan = await planFor(account, session, data, place, sure);
      if (!answer && !plan.good) {
        session = await update(account, id, (s) => ended(s, data.memory, fsrs));
        return;
      }
      const misses = item && answer ? missesOf(item.about.id, data) : 0;
      const text = [answer ? judging(item!, answer, { misses, drawn: !!item!.drawing }) : NOTHING, asking(plan, place, !!answer)].join("\n\n");
      const messages: Message[] = [{ role: "user", content: [...(answer ? await picture(item!.drawing) : []), { type: "text", text }] }];
      let reply = await request(messages, !!answer);

      let judged: Judgement | undefined;
      if (answer) {
        try {
          judged = judgementIn(reply.call?.input, item!, answer);
        } catch (e) {
          if (!(e instanceof Invalid)) throw e;
          reply = await repair(messages, reply, e.message + " Call practice again with everything asked for.");
          judged = judgementIn(reply.call?.input, item!, answer);
        }
        data = await keep(item!, judged, data);
      }
      const wanted = judged?.outcome === "wrong" ? plan.bad : plan.good;
      let next: StoredItem | undefined;
      let problem: unknown;
      try {
        next = await questionIn(reply.call?.input, plan, place, iso(), judged?.outcome);
      } catch (e) {
        if (!(e instanceof Invalid)) throw e;
        // What was judged is kept. Only the question is written again.
        if (judged) tell();
        try {
          const again = await repair(messages, reply, `${judged ? "The result is recorded. " : ""}The question was not shown: ${e.message}\nCall practice again with result none, no pieces, empty feedback, and the whole question put right in next.`);
          next = await questionIn(again.call?.input, plan, place, iso(), judged?.outcome);
        } catch (e) {
          problem = e;
        }
      }
      session = await update(account, id, (s) => {
        const length = session.items.length;
        // Stopped meanwhile, or another tab was quicker.
        if (s.done || s.items.length !== length) return s;
        if (next) return { ...s, items: [...s.items, next] };
        return wanted ? s : ended(s, data.memory, fsrs);
      });
      if (problem) throw problem;
    }
    /** Stores a result and enters it in the log, with how the pieces changed by it. */
    async function keep(item: StoredItem, { outcome, feedback, shown }: Judgement, before: Known): Promise<Known> {
      const judged = { ...item, outcome, feedback, shown };
      const tested = counted(id, judged);
      await memory.record(account, tested);
      const after = tested.length ? await load(account) : before;
      const changes = tested.flatMap(({ node }) => {
        const now = after.recall[node];
        if (!now) return [];
        return [{ id: node, name: after.nodes[node]?.name ?? item.tests.find((t) => t.id === node)!.name, from: before.recall[node]?.now, to: now.now, ...(now.basis ? { basis: now.basis } : {}) }];
      });
      session = await update(account, id, (s) => withItem(s, item.question.id, ({ error: _, ...i }) => ({ ...i, outcome, feedback, shown, changes, usd: Math.round(spent * 10000) / 10000 })));
      return after;
    }
  }
  const missesOf = (node: string, { memory: log }: Known) => {
    const reviews = log.nodes[node]?.reviews ?? [];
    return reviews.length - 1 - reviews.findLastIndex((r) => r.grade !== 1);
  };

  return { home, start, get, finish, prepare, run };
}
export type Practice = ReturnType<typeof createPractice>;
