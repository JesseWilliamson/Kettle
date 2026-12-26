// One JSON document per account, replaced with compare-and-swap: read, change,
// write only if it is still the version read, otherwise start over from the
// newer one. An unchanged document isn't written.
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import type { Storage } from "./clients";

const ATTEMPTS = 8;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const status = (e: any) => e?.$metadata?.httpStatusCode;

export function createDocument<Doc>({
  s3,
  bucket,
  path,
  shape,
}: {
  s3: Storage;
  bucket: string;
  /** Within the account's folder, e.g. "graph/memory.json". */
  path: string;
  /** Fills in what an older document, or none (undefined), leaves out. */
  shape: (doc: any) => Doc;
}) {
  const key = (account: string) => {
    if (!/^[a-f0-9]{64}$/.test(account)) throw Error("Invalid account");
    return "v2/" + account + "/" + path;
  };
  async function load(account: string): Promise<{ doc: Doc; raw?: string; etag?: string }> {
    try {
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key(account) }));
      const raw = await r.Body!.transformToString();
      return { doc: shape(JSON.parse(raw)), raw, etag: r.ETag };
    } catch (e: any) {
      if (e?.name !== "NoSuchKey" && status(e) !== 404) throw e;
      return { doc: shape(undefined) };
    }
  }
  /** change() may run more than once, so it must not have effects of its own. */
  async function update(account: string, change: (doc: Doc) => Doc): Promise<Doc> {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      if (attempt) await sleep(Math.random() * 25 * attempt);
      const { doc, raw, etag } = await load(account);
      const next = change(doc);
      if (next === doc) return doc;
      const body = JSON.stringify(next);
      if (body === raw) return next;
      try {
        await s3.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: key(account),
            Body: body,
            ContentType: "application/json",
            ...(etag ? { IfMatch: etag } : { IfNoneMatch: "*" }),
          }),
        );
        return next;
      } catch (e) {
        if (![409, 412].includes(status(e))) throw e;
      }
    }
    throw Error("This is busy. Retry shortly.");
  }
  return { read: async (account: string) => (await load(account)).doc, update };
}
