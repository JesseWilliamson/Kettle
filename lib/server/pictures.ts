// Pictures and drawings in notes (cloud/NOTES.md): private objects under the
// account's own prefix. The page chooses the id, and what is stored under one
// never changes: a drawing that is changed is a new one. They go when no note
// has them any more.
import { gunzipSync } from "node:zlib";
import { DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import type { Storage } from "./clients";
import { Invalid } from "./errors";

export const LIMITS = Object.freeze({
  /** One picture. The page makes larger ones smaller first. */
  bytes: 3.5 * 1024 * 1024,
  scene: 320 * 1024,
  sceneJson: 8 * 1024 * 1024,
  /** All of an account's. */
  total: 2 * 1024 * 1024 * 1024,
});
/** The largest request with a picture in base64 and a drawing's scene. */
export const MAX_BODY = 5.5 * 1024 * 1024;
const PICTURE = /^pic_[0-9A-Za-z]{12}\.(png|jpg|webp|gif)$/;
const DRAWING = /^draw_[0-9A-Za-z]{12}$/;
const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

/** What a file is by its first bytes, whatever it is called. No SVG: that can hold scripts. */
export function kindOf(bytes: Uint8Array): string | undefined {
  const at = (from: number, text: string) => [...text].every((c, i) => bytes[from + i] === c.charCodeAt(0));
  if (at(0, "\x89PNG\r\n\x1a\n")) return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (at(0, "GIF87a") || at(0, "GIF89a")) return "gif";
  if (at(0, "RIFF") && at(8, "WEBP")) return "webp";
}
function base64(value: unknown, max: number): Buffer {
  if (typeof value !== "string" || !value || value.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Invalid("This picture couldn’t be read.");
  if (value.length > Math.ceil(max / 3) * 4) throw new Invalid("This picture is too large. It can have 3.5 MB.");
  return Buffer.from(value, "base64");
}
/** What the whiteboard needs to go on with a drawing, checked. */
function sceneOf(input: unknown) {
  const { scene, accent, custom, text } = (input ?? {}) as Record<string, unknown>;
  try {
    const packed = base64(scene, LIMITS.scene);
    if (!Array.isArray(JSON.parse(gunzipSync(packed, { maxOutputLength: LIMITS.sceneJson }).toString("utf8")))) throw Error();
    if (accent !== undefined && !(typeof accent === "string" && /^#[0-9a-f]{6}$/i.test(accent))) throw Error();
    if (custom !== undefined && !(Array.isArray(custom) && custom.length <= 100 && custom.every((c) => typeof c === "string" && /^\$#[0-9a-f]{6}$/.test(c)))) throw Error();
    return { scene, ...(accent ? { accent } : {}), ...(custom?.length ? { custom } : {}), ...(typeof text === "string" && text.trim() ? { text: text.toWellFormed().trim().slice(0, 4000) } : {}) };
  } catch {
    throw new Invalid("This drawing couldn’t be read.");
  }
}

export function createPictures({ s3, bucket }: { s3: Storage; bucket: string }) {
  const folder = (account: string) => {
    if (!/^[a-f0-9]{64}$/.test(account)) throw Error("Invalid account");
    return `v2/${account}/pictures/`;
  };
  const list = async (Prefix: string) => {
    const all: { Key: string; Size: number }[] = [];
    for (let ContinuationToken: string | undefined; ; ) {
      const r = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix, ContinuationToken }));
      all.push(...(r.Contents ?? []).map((c) => ({ Key: c.Key!, Size: c.Size ?? 0 })));
      if (!r.IsTruncated) return all;
      ContinuationToken = r.NextContinuationToken;
    }
  };
  /** The files of a picture or drawing, by the names they are stored under. */
  const names = (id: string) => (PICTURE.test(id) ? [id] : DRAWING.test(id) ? [id + ".png", id + ".json"] : []);
  return {
    /** Stores a picture, or a drawing as its picture and its scene. The same again does no harm. */
    async save(account: string, { id, data, drawing }: { id?: unknown; data?: unknown; drawing?: unknown }) {
      const files = typeof id === "string" ? names(id) : [];
      if (!files.length) throw new Invalid("Send a picture’s id and its data.");
      const bytes = base64(data, LIMITS.bytes);
      if (kindOf(bytes) !== files[0].split(".")[1]) throw new Invalid("Only PNG, JPEG, WebP and GIF pictures can be used.");
      const scene = files[1] ? JSON.stringify(sceneOf(drawing)) : "";
      const at = folder(account);
      if ((await list(at)).reduce((n, { Size }) => n + Size, bytes.length) > LIMITS.total) throw new Invalid("Your notes have 2 GB of pictures. Delete some notes with pictures to add more.");
      const put = async (name: string, Body: Buffer | string, ContentType: string) => {
        try {
          await s3.send(new PutObjectCommand({ Bucket: bucket, Key: at + name, Body, ContentType, IfNoneMatch: "*" }));
        } catch (e: any) {
          if (e?.$metadata?.httpStatusCode !== 412) throw e;
        }
      };
      await put(files[0], bytes, TYPES[files[0].split(".")[1]]);
      if (scene) await put(files[1], scene, "application/json");
      return { ok: true };
    },
    /** A picture, that of a drawing, or with `scene` what the whiteboard goes on with. */
    async read(account: string, id: unknown, scene = false): Promise<{ bytes: Uint8Array; type: string } | null> {
      const name = typeof id === "string" ? names(id)[scene ? 1 : 0] : undefined;
      if (!name) return null;
      try {
        const { Body } = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: folder(account) + name }));
        return { bytes: await Body!.transformToByteArray(), type: scene ? "application/json" : TYPES[name.split(".")[1]] };
      } catch (e: any) {
        if (e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404) return null;
        throw e;
      }
    },
    async remove(account: string, ids: string[]) {
      const Objects = ids.flatMap(names).map((name) => ({ Key: folder(account) + name }));
      for (let i = 0; i < Objects.length; i += 1000) await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Quiet: true, Objects: Objects.slice(i, i + 1000) } }));
    },
  };
}
export type Pictures = ReturnType<typeof createPictures>;
