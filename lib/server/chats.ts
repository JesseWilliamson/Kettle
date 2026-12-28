// Server-side chat history (cloud/GRAPH.md): one JSON document per chat and an index
// of summaries, each replaced with compare-and-swap so concurrent turns,
// renames and deletions never lose each other's changes. Messages keep any
// extra fields their writer adds; only id, role, text and at are checked.
import { randomInt } from "node:crypto";
import { GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import type { Chat, ChatMessage, ChatSummary, Totals } from "@/lib/schema/chat";
import { withoutPhrases, withPhrasesKept } from "./old-phrases";
import type { Choice } from "@/lib/review/choose";
import type { Storage } from "./clients";
import { Invalid } from "./errors";
import { pathwaySummary, type StoredPathway } from "./pathways";

/** A message as stored: with a question's answer key and the context Claude got. */
export type StoredMessage = ChatMessage & { hidden?: Record<string, unknown>; context?: string;
  /** Replies: ids of the propositions the question was written to test. */
  tests?: string[] };
/** What a review's plan was made of (review.ts), by piece. It stays on the server: the statements are the answers. */
export type StoredReview = { about: Record<string, Choice[]> };
export type StoredChat = Omit<Chat, "messages" | "pathway"> & { messages: StoredMessage[]; pathway?: StoredPathway; review?: StoredReview };
export type NewMessage = Omit<StoredMessage, "id" | "at"> & { id?: string };
type ChatDoc = StoredChat & { rev: number };
type IndexEntry = ChatSummary & { rev: number } & Partial<Totals>;
/** `gone`: what deleted chats had, so that what was ever done stays counted. */
type IndexDoc = { chats?: IndexEntry[]; removed?: string[]; gone?: Totals };

const ATTEMPTS = 8;
const TITLE_CHARS = 60;
const MAX_TEXT = 200000;
const MAX_MESSAGES = 2000;
const MAX_BYTES = 4 * 1024 * 1024;
const TOMBSTONES = 200;
const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

export const newId = (prefix: string) => prefix + Array.from({ length: 12 }, () => BASE62[randomInt(62)]).join("");
export const isChatId = (id: unknown): id is string => typeof id === "string" && /^c_[0-9A-Za-z]{12}$/.test(id);
export const isMessageId = (id: unknown): id is string => typeof id === "string" && /^m_[0-9A-Za-z]{12}$/.test(id);

// One line of at most 60 characters, cut at a word boundary where possible.
function oneLine(text: unknown) {
  const line = String(text ?? "").replace(/[\p{Cc}\s]+/gu, " ").trim();
  if (line.length <= TITLE_CHARS) return line;
  let cut = line.slice(0, TITLE_CHARS - 1);
  const space = cut.lastIndexOf(" ");
  if (space >= TITLE_CHARS / 2) cut = cut.slice(0, space);
  return cut.replace(/[\ud800-\udbff]$/, "").replace(/[\s,.;:!?-]+$/, "") + "…";
}
// A new chat's title, from its first message without leading Markdown marks.
export const titleFrom = (text: unknown) => oneLine(String(text ?? "").replace(/^[\s#>*+-]+/, "")) || "New chat";

const missing = (e: any) => e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const none: Totals = { sent: 0, answered: 0 };
const plus = (a: Totals, b: Partial<Totals> = none): Totals => ({ sent: a.sent + (b.sent ?? 0), answered: a.answered + (b.answered ?? 0) });
/** What the person sent, and which of it answered a question. A review that the teacher opened is nothing they sent. */
const countIn = (messages: StoredMessage[]): Totals =>
  messages.reduce((sum, m) => (m.role === "user" && !m.opens ? { sent: sum.sent + 1, answered: sum.answered + (m.answer ? 1 : 0) } : sum), none);
const summaryOf = (chat: ChatDoc): IndexEntry => ({
  id: chat.id,
  title: chat.title,
  createdAt: chat.createdAt,
  updatedAt: chat.updatedAt,
  messages: chat.messages.length,
  ...countIn(chat.messages),
  ...(chat.pathway && !chat.review ? { pathway: pathwaySummary(chat.pathway) } : {}),
  rev: chat.rev,
});
// rev orders concurrent index updates; it is internal, like the tombstones.
const publicChat = ({ rev: _rev, ...chat }: ChatDoc): StoredChat => ({ ...chat, messages: withoutPhrases(chat.messages) });
const publicSummary = ({ rev: _rev, sent: _sent, answered: _answered, ...summary }: IndexEntry): ChatSummary => summary;
const newestFirst = (a: ChatSummary, b: ChatSummary) =>
  b.updatedAt.localeCompare(a.updatedAt) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);

function checkMessage(message: NewMessage, at: string): StoredMessage {
  if (!message || typeof message !== "object" || Array.isArray(message)) throw new Invalid("A message must be an object.");
  if (message.role !== "user" && message.role !== "assistant") throw new Invalid("A message's role is user or assistant.");
  if (typeof message.text !== "string" || message.text.length > MAX_TEXT)
    throw new Invalid("A message needs text of at most 200,000 characters.");
  const { id, at: _at, ...rest } = JSON.parse(JSON.stringify(message));
  return { id: isMessageId(id) ? id : newId("m_"), role: rest.role, text: rest.text, at, ...rest };
}

export function createChats({ s3, bucket, now = () => new Date() }: { s3: Storage; bucket: string; now?: () => Date }) {
  const iso = () => new Date(now()).toISOString();
  const root = (account: string) => {
    if (!/^[a-f0-9]{64}$/.test(account)) throw Error("Invalid account");
    return "v2/" + account + "/chats/";
  };
  const chatKey = (account: string, id: string) => root(account) + id + ".json";
  const indexKey = (account: string) => root(account) + "index.json";

  async function load<T>(key: string): Promise<{ doc?: T; raw?: string; etag?: string }> {
    try {
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      const raw = await r.Body!.transformToString();
      return { doc: JSON.parse(raw), raw, etag: r.ETag };
    } catch (e: any) {
      if (missing(e)) return { doc: undefined, raw: undefined, etag: undefined };
      throw e;
    }
  }
  // apply(current document or undefined) returns [next document, result];
  // a next document of undefined, or an unchanged one, writes nothing.
  async function cas<Doc, Result = void>(
    key: string,
    apply: (doc?: Doc) => [next: Doc | undefined, result: Result],
  ): Promise<Result> {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      if (attempt) await sleep(Math.random() * 25 * attempt);
      const { doc, raw, etag } = await load<Doc>(key);
      const [next, result] = apply(doc);
      const body = next === undefined ? raw : JSON.stringify(next);
      if (body === raw) return result;
      try {
        await s3.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: body,
            ContentType: "application/json",
            ...(etag ? { IfMatch: etag } : { IfNoneMatch: "*" }),
          }),
        );
        return result;
      } catch (e: any) {
        if (![409, 412].includes(e?.$metadata?.httpStatusCode)) throw e;
      }
    }
    throw Error("Chats are busy. Retry shortly.");
  }
  // Keeps the newest summary of each chat and never revives a deleted one.
  function reindex(account: string, summary: IndexEntry) {
    return editIndex(account, (chats, removed, gone) => {
      const current = chats.find((c) => c.id === summary.id);
      if (removed.includes(summary.id) || (current && current.rev > summary.rev)) return undefined;
      return { chats: [...chats.filter((c) => c.id !== summary.id), summary].sort(newestFirst), removed, gone };
    });
  }
  function unindex(account: string, id: string, had: Totals) {
    return editIndex(account, (chats, removed, gone) => ({
      chats: chats.filter((c) => c.id !== id),
      removed: [id, ...removed.filter((other) => other !== id)],
      // Once, even if two tabs delete it.
      gone: removed.includes(id) ? gone : plus(gone, had),
    }));
  }
  function editIndex(
    account: string,
    change: (chats: IndexEntry[], removed: string[], gone: Totals) => Required<IndexDoc> | undefined,
  ) {
    return cas<IndexDoc>(indexKey(account), (doc) => {
      const next = change(
        Array.isArray(doc?.chats) ? doc.chats : [],
        Array.isArray(doc?.removed) ? doc.removed : [],
        doc?.gone ?? none,
      );
      if (!next) return [undefined, undefined];
      const { chats, removed, gone } = next;
      return [{ chats, ...(removed.length ? { removed: removed.slice(0, TOMBSTONES) } : {}), ...(gone.sent ? { gone } : {}) }, undefined];
    });
  }

  async function list(account: string) {
    const { doc } = await load<IndexDoc>(indexKey(account));
    return (Array.isArray(doc?.chats) ? doc.chats : []).map(publicSummary);
  }
  /** What the person ever sent and answered. Chats from before this was counted are counted now, and once. */
  async function totals(account: string): Promise<Totals> {
    const { doc } = await load<IndexDoc>(indexKey(account));
    const chats = Array.isArray(doc?.chats) ? doc.chats : [];
    const counted = new Map<string, Totals>();
    const left = chats.filter((c) => c.sent === undefined);
    for (let i = 0; i < left.length; i += 12)
      await Promise.all(
        left.slice(i, i + 12).map(async ({ id }) => {
          const { doc } = await load<ChatDoc>(chatKey(account, id));
          counted.set(id, doc ? countIn(doc.messages) : none);
        }),
      );
    if (counted.size) await editIndex(account, (chats, removed, gone) => ({ chats: chats.map((c) => (c.sent === undefined ? { ...c, ...counted.get(c.id) } : c)), removed, gone }));
    return chats.reduce((sum, c) => plus(sum, counted.get(c.id) ?? c), doc?.gone ?? none);
  }
  async function get(account: string, id: unknown) {
    if (!isChatId(id)) return null;
    const { doc } = await load<ChatDoc>(chatKey(account, id));
    return doc ? publicChat(doc) : null;
  }
  async function create(account: string, title: string, more: Pick<StoredChat, "pathway" | "review"> = {}) {
    const at = iso();
    const chat: ChatDoc = { id: newId("c_"), title: titleFrom(title), createdAt: at, updatedAt: at, messages: [], ...more, rev: 1 };
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: chatKey(account, chat.id),
        Body: JSON.stringify(chat),
        ContentType: "application/json",
        IfNoneMatch: "*",
      }),
    );
    await reindex(account, summaryOf(chat));
    return publicChat(chat);
  }
  // Changes one chat: change(chat) returns the next chat, without rev. Resolves
  // to the saved chat, or null when there is no such chat.
  async function update(account: string, id: string, change: (chat: StoredChat) => StoredChat) {
    if (!isChatId(id)) return null;
    const saved = await cas<ChatDoc, ChatDoc | null>(chatKey(account, id), (doc) => {
      if (!doc) return [undefined, null];
      const changed = change(publicChat(structuredClone(doc)));
      const next = { ...changed, messages: withPhrasesKept(changed.messages, doc.messages), id: doc.id, createdAt: doc.createdAt, rev: (doc.rev || 0) + 1 };
      if (next.messages.length > MAX_MESSAGES) throw new Invalid("This chat is full. Start a new chat to continue.");
      if (JSON.stringify(next).length > MAX_BYTES) throw new Invalid("This chat is too long to save. Start a new chat to continue.");
      return [next, next];
    });
    if (!saved) return null;
    await reindex(account, summaryOf(saved));
    return publicChat(saved);
  }
  // Adds a message and resolves to it as stored, with its id and time.
  // check(chat), when given, sees the chat as it is about to change and can
  // throw to refuse, e.g. an answer to a question that is no longer open.
  async function append(account: string, id: string, message: NewMessage, check?: (chat: StoredChat) => void) {
    const at = iso();
    let entry = checkMessage(message, at);
    const chat = await update(account, id, (chat) => {
      check?.(chat);
      if (chat.messages.some((m) => m.id === entry.id)) entry = { ...entry, id: newId("m_") };
      return { ...chat, messages: [...chat.messages, entry], updatedAt: at };
    });
    if (!chat) throw new Invalid("This chat no longer exists. Start a new chat.");
    return entry;
  }
  async function rename(account: string, id: string, title: unknown) {
    const clean = oneLine(typeof title === "string" ? title : "");
    if (!clean) throw new Invalid("A chat title needs some text.");
    return Boolean(await update(account, id, (chat) => ({ ...chat, title: clean })));
  }
  async function remove(account: string, id: string) {
    if (!isChatId(id)) return false;
    const { doc } = await load<ChatDoc>(chatKey(account, id));
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: chatKey(account, id) }));
    if (doc) await unindex(account, id, countIn(doc.messages));
    else await unindex(account, id, none);
    return Boolean(doc);
  }
  return { list, totals, get, create, update, append, rename, remove };
}
