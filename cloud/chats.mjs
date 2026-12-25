// Server-side chat history (GRAPH.md): one JSON document per chat and an index
// of summaries, each replaced with compare-and-swap so concurrent turns,
// renames and deletions never lose each other's changes. Messages keep any
// extra fields their writer adds; only id, role, text and at are checked.
import { randomInt } from "node:crypto";
import { GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { Invalid } from "./store.mjs";

const ATTEMPTS = 8;
const TITLE_CHARS = 60;
const MAX_TEXT = 200000;
const MAX_MESSAGES = 2000;
const MAX_BYTES = 4 * 1024 * 1024;
const TOMBSTONES = 200;
const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

export const newId = (prefix) => prefix + Array.from({ length: 12 }, () => BASE62[randomInt(62)]).join("");
export const isChatId = (id) => typeof id === "string" && /^c_[0-9A-Za-z]{12}$/.test(id);
export const isMessageId = (id) => typeof id === "string" && /^m_[0-9A-Za-z]{12}$/.test(id);

// One line of at most 60 characters, cut at a word boundary where possible.
function oneLine(text) {
  const line = String(text ?? "").replace(/[\p{Cc}\s]+/gu, " ").trim();
  if (line.length <= TITLE_CHARS) return line;
  let cut = line.slice(0, TITLE_CHARS - 1);
  const space = cut.lastIndexOf(" ");
  if (space >= TITLE_CHARS / 2) cut = cut.slice(0, space);
  return cut.replace(/[\ud800-\udbff]$/, "").replace(/[\s,.;:!?-]+$/, "") + "…";
}
// A new chat's title, from its first message without leading Markdown marks.
export const titleFrom = (text) => oneLine(String(text ?? "").replace(/^[\s#>*+-]+/, "")) || "New chat";

const missing = (e) => e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const summaryOf = (chat) => ({
  id: chat.id,
  title: chat.title,
  createdAt: chat.createdAt,
  updatedAt: chat.updatedAt,
  messages: chat.messages.length,
  rev: chat.rev,
});
// rev orders concurrent index updates; it is internal, like the tombstones.
const publicChat = ({ rev: _rev, ...chat }) => chat;
const publicSummary = ({ rev: _rev, ...summary }) => summary;
const newestFirst = (a, b) =>
  b.updatedAt.localeCompare(a.updatedAt) || b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);

function checkMessage(message, at) {
  if (!message || typeof message !== "object" || Array.isArray(message)) throw new Invalid("A message must be an object.");
  if (message.role !== "user" && message.role !== "assistant") throw new Invalid("A message's role is user or assistant.");
  if (typeof message.text !== "string" || message.text.length > MAX_TEXT)
    throw new Invalid("A message needs text of at most 200,000 characters.");
  const { id, at: _at, ...rest } = JSON.parse(JSON.stringify(message));
  return { id: isMessageId(id) ? id : newId("m_"), role: rest.role, text: rest.text, at, ...rest };
}

export function createChats({ s3, bucket, now = () => new Date() }) {
  const iso = () => new Date(now()).toISOString();
  const root = (account) => {
    if (!/^[a-f0-9]{64}$/.test(account)) throw Error("Invalid account");
    return "v2/" + account + "/chats/";
  };
  const chatKey = (account, id) => root(account) + id + ".json";
  const indexKey = (account) => root(account) + "index.json";

  async function load(key) {
    try {
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      const raw = await r.Body.transformToString();
      return { doc: JSON.parse(raw), raw, etag: r.ETag };
    } catch (e) {
      if (missing(e)) return { doc: undefined, raw: undefined, etag: undefined };
      throw e;
    }
  }
  // apply(current document or undefined) returns [next document, result];
  // a next document of undefined, or an unchanged one, writes nothing.
  async function cas(key, apply) {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      if (attempt) await sleep(Math.random() * 25 * attempt);
      const { doc, raw, etag } = await load(key);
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
      } catch (e) {
        if (![409, 412].includes(e?.$metadata?.httpStatusCode)) throw e;
      }
    }
    throw Error("Chats are busy. Retry shortly.");
  }
  // Keeps the newest summary of each chat and never revives a deleted one.
  function reindex(account, summary, removed = false) {
    return cas(indexKey(account), (doc) => {
      const chats = Array.isArray(doc?.chats) ? doc.chats : [];
      const tombstones = Array.isArray(doc?.removed) ? doc.removed : [];
      const current = chats.find((c) => c.id === summary.id);
      if (!removed && (tombstones.includes(summary.id) || (current && current.rev > summary.rev))) return [undefined];
      const rest = chats.filter((c) => c.id !== summary.id);
      const next = { chats: removed ? rest : [...rest, summary].sort(newestFirst) };
      const graves = removed ? [summary.id, ...tombstones.filter((id) => id !== summary.id)] : tombstones;
      if (graves.length) next.removed = graves.slice(0, TOMBSTONES);
      return [next];
    });
  }

  async function list(account) {
    const { doc } = await load(indexKey(account));
    return (Array.isArray(doc?.chats) ? doc.chats : []).map(publicSummary);
  }
  async function get(account, id) {
    if (!isChatId(id)) return null;
    const { doc } = await load(chatKey(account, id));
    return doc ? publicChat(doc) : null;
  }
  async function create(account, title) {
    const at = iso();
    const chat = { id: newId("c_"), title: titleFrom(title), createdAt: at, updatedAt: at, messages: [], rev: 1 };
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
  async function update(account, id, change) {
    if (!isChatId(id)) return null;
    const saved = await cas(chatKey(account, id), (doc) => {
      if (!doc) return [undefined, null];
      const next = { ...change(publicChat(structuredClone(doc))), id: doc.id, createdAt: doc.createdAt, rev: (doc.rev || 0) + 1 };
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
  async function append(account, id, message, check) {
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
  async function rename(account, id, title) {
    const clean = oneLine(typeof title === "string" ? title : "");
    if (!clean) throw new Invalid("A chat title needs some text.");
    return Boolean(await update(account, id, (chat) => ({ ...chat, title: clean })));
  }
  async function remove(account, id) {
    if (!isChatId(id)) return false;
    const { doc } = await load(chatKey(account, id));
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: chatKey(account, id) }));
    await reindex(account, { id }, true);
    return Boolean(doc);
  }
  return { list, get, create, update, append, rename, remove };
}
