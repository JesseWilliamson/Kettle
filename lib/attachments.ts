// Files on their way into a message. The browser reads them here: a picture is
// made smaller and written anew, which also leaves behind where it was taken
// and with what; of a PDF the text is taken out, with pictures of the pages that
// have none; anything else has to be text. What is left goes up at once, one
// file after another, and the message names it when it is sent
// (lib/server/attachments.ts).
import { api, failure, importLimit, type Attached } from "./api";
import { base64 } from "./base64";
import { ASK_FROM } from "./pdf/choose";
import { ensureGraph, getApp } from "./store";
import { toast } from "@/components/toaster";

/** Claude sees no more in a larger picture, and it would cost more. */
const SIDE = 1568;
const QUALITY = 0.85;
/** Pages of one PDF that can go along as pictures (LIMITS in lib/server/attachments.ts). */
const MOST_SCANS = 60;
const MOST_BYTES = 200 * 1024 * 1024;

/** A file for the message being written. It can be sent once it has its `file`. */
export type Going = {
  key: string;
  name: string;
  /** How far it is, such as "Page 3 of 20". */
  doing?: string;
  file?: Attached;
  control?: AbortController;
};
type Tell = (key: string, patch: Partial<Going> | null) => void;
type Part = "picture" | "text" | number;

/** One that no message can take, with why. */
class Refused extends Error {}
/** A question about it was closed without an answer. */
class Left extends Error {}

/** Pictures as addresses, and texts, of the files that were read or fetched on this page. */
const kept = new Map<string, Promise<string>>();
const keep = (id: string, part: Part, value: string | Blob) => kept.set(id + "/" + part, Promise.resolve(typeof value === "string" ? value : URL.createObjectURL(value)));
/** What is in a file: a picture's address, or the text. */
export function partOf(file: Attached, part: Part, chatId?: string): Promise<string> {
  const key = file.id + "/" + part;
  let found = kept.get(key);
  if (!found) {
    if (!chatId) return Promise.reject(Error("Not here."));
    found = api.attachment(chatId, file.id, part).then((blob) => (part === "text" ? blob.text() : URL.createObjectURL(blob)));
    found.catch(() => kept.delete(key));
    kept.set(key, found);
  }
  return found;
}

export const readyFiles = (files: Going[]) => files.flatMap((f) => f.file ?? []);
export const onTheirWay = (files: Going[]) => files.some((f) => !f.file);
/** A file of a message that is taken back, to be sent again. */
export const againGoing = (file: Attached): Going => ({ key: file.id, name: file.name, file });
/** Takes one off the message. What is up already is thrown away there. */
export function dropGoing({ control, file }: Going) {
  control?.abort();
  if (file) void api.dropAttached(file.id).catch(() => {});
}

let uids = 0;
/** One at a time: a long PDF may have to ask about its pages. */
let turn: Promise<unknown> = Promise.resolve();
/** Reads a file and sends it up. `tell` hears how far it is, and null when it can't go along. */
export function attachFile(file: File, tell: Tell): Going {
  const key = "file-" + ++uids;
  const control = new AbortController();
  const { signal } = control;
  // What is pasted is always called this.
  const name = file.name && file.name !== "image.png" ? file.name : "Picture.png";
  turn = turn.then(async () => {
    try {
      signal.throwIfAborted();
      const attached = await read(file, name, (doing) => tell(key, { doing }), signal);
      if (signal.aborted) return void api.dropAttached(attached.id).catch(() => {});
      tell(key, { file: attached, doing: undefined });
    } catch (e) {
      if (signal.aborted) return;
      tell(key, null);
      if (e instanceof Left) return;
      toast(e instanceof Refused ? e.message : `Couldn’t attach “${name}”. ${failure(e)}`, { tone: "error" });
    }
  });
  return { key, name, doing: "Reading", control };
}

const starts = (head: Uint8Array, text: string, at = 0) => [...text].every((c, i) => head[at + i] === c.charCodeAt(0));
/** What a file is, by its first bytes: names and stated types are often wrong. */
export function kindOf(head: Uint8Array): "picture" | "pdf" | "other" {
  if (starts(head, "\x89PNG") || starts(head, "\xff\xd8\xff") || starts(head, "GIF8") || (starts(head, "RIFF") && starts(head, "WEBP", 8))) return "picture";
  if (starts(head, "ftyp", 4) && /^(hei[cxms]|hev[cx]|mif1|msf1|avif)/.test(String.fromCharCode(...head.slice(8, 12)))) return "picture";
  // Some have a few stray bytes before it.
  if (new TextDecoder("latin1").decode(head).includes("%PDF-")) return "pdf";
  return "other";
}
/** The words of a text file, or null when it is something else. */
export function textIn(bytes: Uint8Array, name: string): string | null {
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : undefined;
  if (!wide && bytes.includes(0)) return null;
  try {
    return new TextDecoder(wide ?? "utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Older spreadsheets and editors write letters their own way.
    return /\.(txt|csv|tsv|md)$/i.test(name) ? new TextDecoder("windows-1252").decode(bytes) : null;
  }
}

async function read(file: File, name: string, say: (doing: string) => void, signal: AbortSignal): Promise<Attached> {
  const other = `“${name}” can’t be attached. Pictures, PDFs and text files can.`;
  const head = await file.slice(0, 1024).arrayBuffer().catch(() => null);
  // A folder, for one, has nothing to read.
  if (!head) throw new Refused(other);
  if (!file.size) throw new Refused(`“${name}” is empty.`);
  if (file.size > MOST_BYTES) throw new Refused(`“${name}” is too large to attach.`);
  const kind = kindOf(new Uint8Array(head));
  if (kind === "picture") return sendPicture(file, name, say, signal);
  if (kind === "pdf") return sendPdf(new Uint8Array(await file.arrayBuffer()), name, say, signal);
  // Whatever is longer isn't text that could go along.
  const text = file.size > 2 * importLimit + 2 ? null : (textIn(new Uint8Array(await file.arrayBuffer()), name)?.replace(/\r\n?/g, "\n") ?? null);
  if (text === null) throw new Refused(file.type.startsWith("text/") ? `“${name}” has more than 2 MB of text.` : other);
  if (!text.trim()) throw new Refused(`“${name}” is empty.`);
  if (new Blob([text]).size > importLimit) throw new Refused(`“${name}” has more than 2 MB of text.`);
  say("Uploading");
  const attached = await api.attach({ name, kind: "text", text }, signal);
  keep(attached.id, "text", text);
  return attached;
}

/** A picture as the model gets it. The browser turns it as its camera held it. */
export async function smaller(file: Blob): Promise<Blob> {
  const src = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = src;
    await image.decode();
    const scale = Math.min(1, SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const c = canvas.getContext("2d")!;
    c.imageSmoothingQuality = "high";
    // A JPEG can't be seen through.
    c.fillStyle = "#fff";
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(Error("No picture"))), "image/jpeg", QUALITY));
  } finally {
    URL.revokeObjectURL(src);
  }
}
async function sendPicture(file: File, name: string, say: (doing: string) => void, signal: AbortSignal) {
  const small = await smaller(file).catch(() => {
    throw new Refused(`This browser can’t open “${name}”. Save it as a JPEG or PNG and attach that.`);
  });
  say("Uploading");
  const attached = await api.attach({ name, kind: "picture", picture: await base64(small) }, signal);
  keep(attached.id, "picture", small);
  return attached;
}

/** The text of the chosen pages, and pictures of those that have none. */
async function sendPdf(bytes: Uint8Array, name: string, say: (doing: string) => void, signal: AbortSignal): Promise<Attached> {
  const [{ hashOf, lettersOf, unlock }, { textOf }, { ask }, { joinPages }] = await Promise.all([import("./pdf/import"), import("./pdf/text"), import("./pdf/status"), import("./pdf/pages")]);
  const hash = await hashOf(bytes);
  const open = await unlock(bytes, name, signal);
  if (!open) throw new Left();
  const { pdf } = open;
  try {
    const outline = await pdf.outline();
    let pages = Array.from({ length: pdf.pages }, (_, i) => i + 1);
    if (pages.length > ASK_FROM) {
      const chosen = await ask<number[]>((answer) => ({ kind: "pages", name, pages: pdf.pages, todo: pages, outline, answer }), signal);
      if (!chosen) throw new Left();
      pages = chosen;
    }
    const raw = [];
    for (const [i, page] of pages.entries()) {
      signal.throwIfAborted();
      say(`Page ${i + 1} of ${pages.length}`);
      raw.push(await lettersOf(pdf, page));
    }
    const found = textOf(raw, outline);
    // The letters of a scan are a machine's guess, so its picture goes instead.
    const scanned = (p: (typeof found)[number]) => p.why === "scan" || p.why === "unreadable";
    const scans = found.filter(scanned).map((p) => p.page);
    if (scans.length > MOST_SCANS) throw new Refused(`${scans.length} of the pages of “${name}” are pictures, and ${MOST_SCANS} can go along. Attach it again and choose fewer.`);
    if (!scans.length && !found.some((p) => p.text.trim())) throw new Refused(`There’s nothing to read in “${name}”.`);
    const text = joinPages(found.map((p) => (scanned(p) ? { ...p, text: "" } : p)));
    if (new Blob([text]).size > importLimit) throw new Refused(`“${name}” has more than 2 MB of text. Attach it again and choose fewer pages.`);
    const lost = found.filter((p) => p.why).map((p) => p.page);
    say("Uploading");
    const attached = await api.attach({ name, kind: "pdf", text, pdf: { hash, pages: pdf.pages, ...(lost.length ? { lost } : {}) } }, signal);
    keep(attached.id, "text", text);
    for (const [i, page] of scans.entries()) {
      say(`Picture ${i + 1} of ${scans.length}`);
      const picture = await pdf.picture(page, SIDE);
      await api.attachPage(attached.id, page, await base64(picture), signal);
      keep(attached.id, page, picture);
    }
    return scans.length ? { ...attached, scans } : attached;
  } finally {
    pdf.close();
  }
}

/** Whether this very file is in the Library. */
export const inLibrary = (file: Attached) =>
  !!getApp().graph?.sources.some((s) => (file.pdf ? s.pdf?.hash === file.pdf.hash : s.path === file.name && s.chars === file.chars));
/**
 * Makes the text of a file a note in the Library, where it is read for the graph
 * as anything imported is. False when a note of that file name is there already:
 * then the person says whether to `replace` it.
 */
export async function addToLibrary(file: Attached, chatId?: string, replace = false) {
  const { importText, wasEdited } = await import("./imports");
  if (!replace) {
    await ensureGraph();
    if (getApp().graph?.sources.some((s) => s.path === file.name)) return false;
  }
  const text = await partOf(file, "text", chatId);
  try {
    await importText(file.name, text, file.pdf, replace);
  } catch (e) {
    if (wasEdited(e)) return false;
    throw e;
  }
  return true;
}
