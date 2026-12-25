// Drawings sent with a chat turn: checked, then kept as private objects under
// the account's own prefix, beside the chats and never inside their JSON. The
// message holds a small record of the drawing; the pictures are read back only
// through the account and the chat they belong to.
import { randomInt } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import type { Drawing } from "@/lib/schema/chat";
import type { Storage } from "./clients";
import { Invalid } from "./errors";
import { readPng } from "./png";

export const LIMITS = Object.freeze({
  /** The finished drawing and at most four earlier states. */
  images: 5,
  side: 1600,
  imageBytes: 700 * 1024,
  /** All pictures of a message, so its request stays under the 6 MB a function URL takes. */
  totalBytes: 3 * 1024 * 1024,
  text: 4000,
  sceneBytes: 320 * 1024,
  sceneJson: 8 * 1024 * 1024,
  seconds: 7 * 24 * 3600,
});
/** The largest request body for a turn with a drawing. */
export const MAX_BODY = 5 * 1024 * 1024;

export type StoredImage = Drawing["images"][number];
export type CheckedDrawing = { images: (StoredImage & { bytes: Buffer })[]; text?: string; scene?: Buffer };

const ACCOUNT = /^[a-f0-9]{64}$/;
const CHAT = /^c_[0-9A-Za-z]{12}$/;
const DRAWING = /^d_[0-9A-Za-z]{12}$/;
const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export const isDrawingId = (id: unknown): id is string => typeof id === "string" && DRAWING.test(id);
const newId = () => "d_" + Array.from({ length: 12 }, () => BASE62[randomInt(62)]).join("");

function base64(value: unknown, max: number, what: string): Buffer {
  if (typeof value !== "string" || !value) throw new Invalid(what + " couldn’t be read.");
  if (value.length > Math.ceil(max / 3) * 4) throw new Invalid(what + " is too large to send.");
  if (value.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Invalid(what + " couldn’t be read.");
  return Buffer.from(value, "base64");
}

/** Checks the `drawing` field of a turn. The finished picture is its last. */
export function checkDrawing(input: unknown): CheckedDrawing | null {
  if (input === undefined || input === null) return null;
  if (typeof input !== "object" || Array.isArray(input)) throw new Invalid("The drawing couldn’t be read.");
  const { images, text, scene } = input as Record<string, unknown>;
  if (!Array.isArray(images) || !images.length) throw new Invalid("The drawing is empty.");
  if (images.length > LIMITS.images) throw new Invalid(`Send at most ${LIMITS.images} pictures of a drawing.`);
  let total = 0;
  let before = 0;
  const checked = images.map((image, i) => {
    const { data, at, change } = (image ?? {}) as Record<string, unknown>;
    const bytes = base64(data, LIMITS.imageBytes, "The drawing");
    total += bytes.length;
    if (total > LIMITS.totalBytes) throw new Invalid("The drawing is too large to send.");
    const png = readPng(bytes, LIMITS.side);
    if (!png) throw new Invalid("The drawing couldn’t be read.");
    if (typeof at !== "number" || !Number.isFinite(at) || at < before || at > LIMITS.seconds)
      throw new Invalid("The drawing’s pictures are out of order.");
    before = at;
    const last = i === images.length - 1;
    return { ...png, at: Math.round(at), ...(change === "erased" && !last ? { change: "erased" as const } : {}) };
  });
  if (text !== undefined && typeof text !== "string") throw new Invalid("The drawing’s text couldn’t be read.");
  const typed = (text ?? "")
    .toWellFormed()
    .replace(/(?![\n\t])\p{Cc}/gu, "")
    .trim()
    .slice(0, LIMITS.text);
  let packed: Buffer | undefined;
  if (scene !== undefined) {
    packed = base64(scene, LIMITS.sceneBytes, "The drawing");
    try {
      if (!Array.isArray(JSON.parse(gunzipSync(packed, { maxOutputLength: LIMITS.sceneJson }).toString("utf8"))))
        throw Error();
    } catch {
      throw new Invalid("The drawing couldn’t be read.");
    }
  }
  return { images: checked, ...(typed ? { text: typed } : {}), ...(packed ? { scene: packed } : {}) };
}

export function createDrawings({ s3, bucket }: { s3: Storage; bucket: string }) {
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
  const folder = (account: string, chatId: string) => {
    if (!ACCOUNT.test(account)) throw Error("Invalid account");
    if (!CHAT.test(chatId)) throw Error("Invalid chat");
    return `v2/${account}/drawings/${chatId}/`;
  };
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
  return {
    /**
     * Stores a drawing before the message that refers to it, so a message
     * never points at missing pictures. If that message is then refused, call
     * discard().
     */
    async save(account: string, chatId: string, drawing: CheckedDrawing): Promise<Drawing> {
      const id = newId();
      const at = folder(account, chatId) + id + "/";
      await Promise.all([
        ...drawing.images.map((image, i) => put(at + i + ".png", image.bytes, "image/png")),
        ...(drawing.scene ? [put(at + "scene.json.gz", drawing.scene, "application/gzip")] : []),
      ]);
      return {
        id,
        images: drawing.images.map(({ w, h, at, change }) => ({ w, h, at, ...(change ? { change } : {}) })),
        ...(drawing.text ? { text: drawing.text } : {}),
        ...(drawing.scene ? { scene: true } : {}),
      };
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
    /** Every drawing of a deleted chat, including any no message refers to. */
    removeChat: (account: string, chatId: string) => remove(folder(account, chatId)),
  };
}
export type Drawings = ReturnType<typeof createDrawings>;
