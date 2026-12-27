// Files and pictures attached to a message. They are uploaded one by one while
// the message is being written, and wait on a shelf of the account's own. When
// the message is sent they move to its chat's folder, beside the chat's drawings
// (drawings.ts), and go when the chat does. The browser has read them already:
// what comes here is a JPEG, or text, or a PDF's text and the pictures of its
// pages without any. No file is kept as it was, and none is served as a page.
import { MAX_FILES, type Attached } from "@/lib/schema/chat";
import { Source } from "@/lib/schema/graph";
import { newId } from "./chats";
import type { Storage } from "./clients";
import { base64, createShelf } from "./drawings";
import { Invalid } from "./errors";
import { readJpeg } from "./jpeg";

export const LIMITS = Object.freeze({
  side: 1600,
  /** Lambda takes 6 MB in one request, and base64 makes a third more of a picture. */
  picture: 3 * 1024 * 1024,
  text: 2 * 1024 * 1024,
  name: 200,
  /** Pages of one PDF that are kept as pictures. */
  scans: 60,
});
/** The largest request body of an upload. */
export const MAX_UPLOAD = 5 * 1024 * 1024;
/** How much of a text can go out with the message itself. */
export const START = 8000;
/** A file that no message was sent with is thrown away after two days. */
const WAITS = 2 * 24 * 60 * 60 * 1000;

const ID = /^a_[0-9A-Za-z]{12}$/;
const CHAT = /^c_[0-9A-Za-z]{12}$/;
export const isFileId = (id: unknown): id is string => typeof id === "string" && ID.test(id);
const isPage = (page: unknown): page is number => Number.isInteger(page) && (page as number) >= 1 && (page as number) < 1e6;

/** A file's name on one line. It is only ever shown and quoted, never a path. */
export const cleanName = (name: unknown) =>
  (typeof name === "string" ? name : "")
    .toWellFormed()
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, " ")
    .split(/[\\/]/).at(-1)!
    .trim()
    .slice(0, LIMITS.name)
    .toWellFormed() || "File";

/** Which files a turn was sent with. */
export function filesOf({ files }: Record<string, unknown>): { id: string; name: string }[] {
  if (files === undefined || files === null) return [];
  if (!Array.isArray(files) || files.length > MAX_FILES || files.some((f) => !isFileId(f?.id))) throw new Invalid(`Attach at most ${MAX_FILES} files.`);
  return [...new Map(files.map((f) => [f.id as string, { id: f.id as string, name: cleanName(f.name) }])).values()];
}

function picture(data: unknown) {
  const read = readJpeg(base64(data, LIMITS.picture, "The picture"), LIMITS.side);
  if (!read) throw new Invalid("The picture couldn’t be read.");
  return read;
}
function words(text: unknown) {
  if (typeof text !== "string") throw new Invalid("The file couldn’t be read.");
  const clean = text.toWellFormed().replace(/\r\n?/g, "\n").replace(/(?![\n\t\f])\p{Cc}/gu, "");
  if (Buffer.byteLength(clean) > LIMITS.text) throw new Invalid("A file can have at most 2 MB of text.");
  return clean;
}

export function createAttachments({ s3, bucket, maxBytes = Infinity, used = async () => 0, now = Date.now }: {
  s3: Storage;
  bucket: string;
  /** What the account may store, and what it stores apart from drawings and attached files. */
  maxBytes?: number;
  used?: (account: string) => Promise<number>;
  now?: () => number;
}) {
  const { put, get, root, folder, list, remove } = createShelf({ s3, bucket });
  const waiting = (account: string) => root(account) + "new/";
  const chatFolder = (account: string, chatId: unknown) => (typeof chatId === "string" && CHAT.test(chatId) ? folder(account, chatId) : null);

  /** Throws away what was never sent, and refuses more than the account may store. */
  async function room(account: string, bytes: number) {
    const [all, others] = await Promise.all([list(root(account)), used(account)]);
    const stale = new Set(all.filter((o) => o.key.startsWith(waiting(account)) && o.at < now() - WAITS).map((o) => o.key.slice(waiting(account).length).split("/")[0]));
    await Promise.all([...stale].map((id) => remove(waiting(account) + id + "/")));
    if (others + bytes + all.reduce((n, o) => n + o.bytes, 0) > maxBytes) throw new Invalid("Your storage is full. Delete files or chats to free space.");
  }
  async function meta(at: string): Promise<Attached | null> {
    const found = await get(at + "meta.json");
    return found && JSON.parse(found.toString("utf8"));
  }

  /** Takes one file in; its message comes later. */
  async function add(account: string, input: Record<string, unknown>): Promise<Attached> {
    const file: Attached = { id: newId("a_"), name: cleanName(input.name), kind: "picture" };
    const at = waiting(account) + file.id + "/";
    const parts: [string, Buffer, string][] = [];
    if (input.kind === "picture") {
      const { bytes, w, h } = picture(input.picture);
      Object.assign(file, { w, h });
      parts.push(["picture.jpg", bytes, "image/jpeg"]);
    } else if (input.kind === "text" || input.kind === "pdf") {
      const text = words(input.text);
      if (!text.trim()) throw new Invalid("The file is empty.");
      file.kind = input.kind;
      file.chars = text.length;
      if (input.kind === "pdf") {
        const pdf = Source.shape.pdf.unwrap().safeParse(input.pdf);
        if (!pdf.success || !/^[\w-]{1,100}$/.test(pdf.data.hash) || !isPage(pdf.data.pages) || (pdf.data.lost?.length ?? 0) > pdf.data.pages) throw new Invalid("The PDF couldn’t be read.");
        file.pdf = pdf.data;
      }
      parts.push(["text.txt", Buffer.from(text), "text/plain; charset=utf-8"], ["start.txt", Buffer.from(text.slice(0, START).toWellFormed()), "text/plain; charset=utf-8"]);
    } else throw new Invalid("This kind of file can’t be attached.");
    await room(account, parts.reduce((n, [, bytes]) => n + bytes.length, 0));
    await Promise.all(parts.map(([name, bytes, type]) => put(at + name, bytes, type)));
    await put(at + "meta.json", Buffer.from(JSON.stringify(file)), "application/json");
    return file;
  }
  /** Adds the picture of a page to a PDF that waits. */
  async function addPage(account: string, id: unknown, page: unknown, data: unknown) {
    if (!isFileId(id) || !isPage(page)) throw new Invalid("The page couldn’t be read.");
    const at = waiting(account) + id + "/";
    const file = await meta(at);
    if (!file?.pdf || page > file.pdf.pages) throw new Invalid("The page couldn’t be read.");
    const { bytes } = picture(data);
    if ((await list(at)).length >= LIMITS.scans + 3) throw new Invalid(`At most ${LIMITS.scans} pages of a PDF can be attached as pictures.`);
    await room(account, bytes.length);
    await put(at + `p${page}.jpg`, bytes, "image/jpeg");
  }

  /** Moves a file to the chat it was sent in. One that is there already stays, as when a message is sent again. */
  async function take(account: string, chatId: string, id: string): Promise<Attached> {
    const to = folder(account, chatId) + id + "/";
    const there = await meta(to);
    if (there) return there;
    const from = waiting(account) + id + "/";
    const [file, parts] = await Promise.all([meta(from), list(from)]);
    if (!file) throw new Invalid("An attached file is no longer here. Attach it again.");
    const scans = parts.flatMap(({ key }) => /\/p(\d+)\.jpg$/.exec(key)?.[1] ?? []).map(Number).sort((a, b) => a - b);
    if (scans.length) file.scans = scans;
    await Promise.all(
      parts.filter((p) => !p.key.endsWith("/meta.json")).map(async ({ key }) => {
        const bytes = await get(key);
        if (bytes) await put(to + key.slice(from.length), bytes, key.endsWith(".jpg") ? "image/jpeg" : "text/plain; charset=utf-8");
      }),
    );
    // Last, so that a file with this record is whole.
    await put(to + "meta.json", Buffer.from(JSON.stringify(file)), "application/json");
    await remove(from).catch((e) => console.error("attachment", e?.message));
    return file;
  }

  /** Part of a file, only through its account and its chat. */
  async function read(account: string, chatId: unknown, id: unknown, part: "meta" | "text" | "start" | "picture" | number): Promise<Buffer | null> {
    const at = chatFolder(account, chatId);
    if (!at || !isFileId(id)) return null;
    const name = part === "meta" ? "meta.json" : part === "picture" ? "picture.jpg" : isPage(part) ? `p${part}.jpg` : part === "text" || part === "start" ? part + ".txt" : null;
    return name ? get(at + id + "/" + name) : null;
  }
  return {
    add,
    addPage,
    take,
    read,
    async about(account: string, chatId: unknown, id: unknown): Promise<Attached | null> {
      const found = await read(account, chatId, id, "meta");
      return found && JSON.parse(found.toString("utf8"));
    },
    /** One that is taken off a message before it is sent. */
    drop: (account: string, id: unknown) => {
      if (!isFileId(id)) throw new Invalid("No such file.");
      return remove(waiting(account) + id + "/");
    },
    /** How much an account's drawings and attached files take. */
    bytes: async (account: string) => (await list(root(account))).reduce((n, o) => n + o.bytes, 0),
  };
}
export type Attachments = ReturnType<typeof createAttachments>;
