// Drawings and plots sent with a chat turn: checked, then kept as private objects
// under the account's own prefix, beside the chats and never inside their JSON.
// The message holds a small record of the drawing; the pictures are read back
// only through the account and the chat they belong to. A plot is kept just as a
// drawing is, and may come beside one.
import { randomInt } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import { MAX_CUSTOM, type Drawing } from "@/lib/schema/chat";
import type { Storage } from "./clients";
import { Invalid } from "./errors";
import { readPng } from "./png";

export const LIMITS = Object.freeze({
  /** One picture. A page from before that may send earlier versions first. */
  images: 5,
  side: 1600,
  imageBytes: 700 * 1024,
  text: 4000,
  sceneBytes: 320 * 1024,
  sceneJson: 8 * 1024 * 1024,
});
/** The largest request body for a turn with a drawing. */
export const MAX_BODY = 5 * 1024 * 1024;

export type StoredImage = Drawing["images"][number];
type Checked = { kind?: "plot"; images: (StoredImage & { bytes: Buffer })[]; text?: string; scene?: Buffer; accent?: string; custom?: string[]; photo?: true };
export type CheckedDrawing = Checked & { plot?: Checked };

const ACCOUNT = /^[a-f0-9]{64}$/;
const CHAT = /^c_[0-9A-Za-z]{12}$/;
const DRAWING = /^d_[0-9A-Za-z]{12}$/;
const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export const isDrawingId = (id: unknown): id is string => typeof id === "string" && DRAWING.test(id);
const newId = () => "d_" + Array.from({ length: 12 }, () => BASE62[randomInt(62)]).join("");

export function base64(value: unknown, max: number, what: string): Buffer {
  if (typeof value !== "string" || !value) throw new Invalid(what + " couldn’t be read.");
  if (value.length > Math.ceil(max / 3) * 4) throw new Invalid(what + " is too large to send.");
  if (value.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Invalid(what + " couldn’t be read.");
  return Buffer.from(value, "base64");
}

/** Checks the `drawing` field of a turn, with the plot beside it. */
export function checkDrawing(input: unknown): CheckedDrawing | null {
  if (input === undefined || input === null) return null;
  const drawing = checkOne(input);
  const { plot } = input as Record<string, unknown>;
  if (plot === undefined) return drawing;
  if (drawing.kind) throw new Invalid("Send one plot at a time.");
  const beside = checkOne(plot, "plot");
  if ((plot as Record<string, unknown>).plot !== undefined) throw new Invalid("Send one plot at a time.");
  return { ...drawing, plot: beside };
}
/** Only the last picture counts. */
function checkOne(input: unknown, as?: "plot"): Checked {
  const given = typeof input === "object" && input !== null && !Array.isArray(input) ? (input as Record<string, unknown>) : undefined;
  const kind = as ?? given?.kind;
  const what = kind === "plot" ? "The plot" : "The drawing";
  const unreadable = () => new Invalid(what + " couldn’t be read.");
  if (!given || (kind !== undefined && kind !== "plot")) throw unreadable();
  const { images, text, scene, accent, custom, photo } = given;
  if (!Array.isArray(images) || !images.length) throw new Invalid(what + " is empty.");
  if (images.length > LIMITS.images) throw new Invalid(`Send at most ${LIMITS.images} pictures of a ${kind ?? "drawing"}.`);
  const { data } = (images.at(-1) ?? {}) as Record<string, unknown>;
  const picture = readPng(base64(data, LIMITS.imageBytes, what), LIMITS.side);
  if (!picture) throw unreadable();
  if (accent !== undefined && !(typeof accent === "string" && /^#[0-9a-f]{6}$/i.test(accent))) throw unreadable();
  if (custom !== undefined && !(Array.isArray(custom) && custom.length <= MAX_CUSTOM && custom.every((c) => typeof c === "string" && /^\$#[0-9a-f]{6}$/.test(c))))
    throw unreadable();
  if (text !== undefined && typeof text !== "string") throw new Invalid(what + "’s text couldn’t be read.");
  const typed = (text ?? "")
    .toWellFormed()
    .replace(/(?![\n\t])\p{Cc}/gu, "")
    .trim()
    .slice(0, LIMITS.text);
  let packed: Buffer | undefined;
  if (scene !== undefined) {
    packed = base64(scene, LIMITS.sceneBytes, what);
    try {
      if (!Array.isArray(JSON.parse(gunzipSync(packed, { maxOutputLength: LIMITS.sceneJson }).toString("utf8"))))
        throw Error();
    } catch {
      throw unreadable();
    }
  }
  return { ...(kind ? { kind } : {}), images: [picture], ...(typed ? { text: typed } : {}), ...(packed ? { scene: packed } : {}), ...(accent ? { accent } : {}), ...(custom?.length ? { custom } : {}), ...(photo === true ? { photo } : {}) };
}

/** Where a chat's drawings and attached files are kept, by account and chat. */
export function createShelf({ s3, bucket }: { s3: Storage; bucket: string }) {
  const put = (Key: string, Body: Buffer, ContentType: string) =>
    s3.send(new PutObjectCommand({ Bucket: bucket, Key, Body, ContentType }));
  async function get(Key: string) {
    try {
      const { Body } = await s3.send(new GetObjectCommand({ Bucket: bucket, Key }));
      return Buffer.from(await Body!.transformToByteArray());
    } catch (e: any) {
      if (e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404) return null;
      throw e;
    }
  }
  const root = (account: string) => {
    if (!ACCOUNT.test(account)) throw Error("Invalid account");
    return `v2/${account}/drawings/`;
  };
  const folder = (account: string, chatId: string) => {
    const at = root(account);
    if (!CHAT.test(chatId)) throw Error("Invalid chat");
    return at + chatId + "/";
  };
  async function list(Prefix: string) {
    const all: { key: string; bytes: number; at: number }[] = [];
    for (let ContinuationToken: string | undefined; ; ) {
      const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix, ContinuationToken }));
      for (const { Key, Size = 0, LastModified } of page.Contents ?? []) all.push({ key: Key!, bytes: Size, at: LastModified?.getTime() ?? 0 });
      if (!page.IsTruncated) return all;
      ContinuationToken = page.NextContinuationToken;
    }
  }
  async function remove(Prefix: string) {
    for (;;) {
      const { Contents = [], IsTruncated } = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix }));
      if (!Contents.length) return;
      const { Errors } = await s3.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Quiet: true, Objects: Contents.map(({ Key }) => ({ Key: Key! })) },
        }),
      );
      if (Errors?.length) throw Error("Some drawings could not be deleted.");
      if (!IsTruncated) return;
    }
  }
  return { put, get, root, folder, list, remove };
}

export function createDrawings(clients: { s3: Storage; bucket: string }) {
  const { put, get, folder, remove } = createShelf(clients);
  async function saveOne(account: string, chatId: string, drawing: Checked): Promise<Drawing> {
    const id = newId();
    const at = folder(account, chatId) + id + "/";
    await Promise.all([
      ...drawing.images.map((image, i) => put(at + i + ".png", image.bytes, "image/png")),
      ...(drawing.scene ? [put(at + "scene.json.gz", drawing.scene, "application/gzip")] : []),
    ]);
    return {
      id,
      ...(drawing.kind ? { kind: drawing.kind } : {}),
      images: drawing.images.map(({ w, h }) => ({ w, h })),
      ...(drawing.text ? { text: drawing.text } : {}),
      ...(drawing.scene ? { scene: true } : {}),
      ...(drawing.accent ? { accent: drawing.accent } : {}),
      ...(drawing.custom ? { custom: drawing.custom } : {}),
      ...(drawing.photo ? { photo: true } : {}),
    };
  }
  return {
    /**
     * Stores a drawing and the plot beside it before the message that refers to
     * them, so a message never points at missing pictures. If that message is
     * then refused, call discard().
     */
    async save(account: string, chatId: string, { plot, ...drawing }: CheckedDrawing): Promise<Drawing> {
      const [saved, beside] = await Promise.all([saveOne(account, chatId, drawing), plot && saveOne(account, chatId, plot)]);
      return beside ? { ...saved, plot: beside } : saved;
    },
    /** One picture by position, or the editable drawing. Null when it isn't this account's or isn't there. */
    async read(account: string, chatId: unknown, id: unknown, part: unknown): Promise<Buffer | null> {
      if (typeof chatId !== "string" || !CHAT.test(chatId) || !isDrawingId(id)) return null;
      const name =
        part === "scene"
          ? "scene.json.gz"
          : Number.isInteger(part) && (part as number) >= 0 && (part as number) < LIMITS.images
            ? part + ".png"
            : null;
      return name ? get(folder(account, chatId) + id + "/" + name) : null;
    },
    discard: (account: string, chatId: string, id: string) => {
      if (!isDrawingId(id)) throw Error("Invalid drawing");
      return remove(folder(account, chatId) + id + "/");
    },
    /** Every drawing and attached file of a deleted chat, including any no message refers to. */
    removeChat: (account: string, chatId: string) => remove(folder(account, chatId)),
  };
}
export type Drawings = ReturnType<typeof createDrawings>;
