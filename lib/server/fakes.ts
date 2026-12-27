// In-memory S3 and S3 Vectors for tests. No AWS credentials or network.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";

type Command = { constructor: { name: string }; input: any };
type Stored = { at?: Date; body: Buffer; etag: string; checksum: string; metadata: Record<string, string> };
type Index = { config: any; vectors: Map<string, any> };
export const hashOf = (text: string) => createHash("sha256").update(text, "utf8").digest("base64url");
const precondition = () => Object.assign(Error("PreconditionFailed"), { $metadata: { httpStatusCode: 412 } });
const notFound = () => Object.assign(Error("NoSuchKey"), { name: "NoSuchKey", $metadata: { httpStatusCode: 404 } });

export function fakeS3() {
  const objects = new Map<string, Stored>();
  const tag = () => '"' + randomBytes(6).toString("hex") + '"';
  return {
    objects,
    // Simulates a direct browser upload through a signed URL.
    upload(key: string, text: string) {
      const body = Buffer.from(text, "utf8");
      objects.set(key, { body, etag: tag(), checksum: createHash("sha256").update(body).digest("base64"), metadata: {} });
    },
    async send(cmd: Command): Promise<any> {
      const name = cmd.constructor.name;
      const i = cmd.input;
      const stored = objects.get(i.Key);
      if (name === "GetObjectCommand") {
        if (!stored) throw notFound();
        return { ETag: stored.etag, Body: { transformToString: async () => stored.body.toString("utf8"), transformToByteArray: async () => new Uint8Array(stored.body) } };
      }
      if (name === "HeadObjectCommand") {
        if (!stored) throw Object.assign(Error("NotFound"), { name: "NotFound", $metadata: { httpStatusCode: 404 } });
        return {
          ETag: stored.etag,
          ContentLength: stored.body.length,
          Metadata: stored.metadata,
          ...(i.ChecksumMode ? { ChecksumSHA256: stored.checksum } : {}),
        };
      }
      if (name === "PutObjectCommand") {
        if (i.IfNoneMatch === "*" && stored) throw precondition();
        if (i.IfMatch && stored?.etag !== i.IfMatch) throw precondition();
        const body = Buffer.isBuffer(i.Body) ? i.Body : Buffer.from(i.Body, "utf8");
        const checksum = createHash("sha256").update(body).digest("base64");
        if (i.ChecksumSHA256 && i.ChecksumSHA256 !== checksum) throw Error("BadDigest");
        objects.set(i.Key, { at: new Date(), body, etag: tag(), checksum, metadata: i.Metadata || {} });
        return { ETag: objects.get(i.Key)!.etag };
      }
      if (name === "ListObjectsV2Command") {
        const keys = [...objects.keys()].filter((key) => key.startsWith(i.Prefix)).sort();
        return { Contents: keys.map((Key) => ({ Key, Size: objects.get(Key)!.body.length, LastModified: objects.get(Key)!.at })), IsTruncated: false };
      }
      if (name === "DeleteObjectCommand") {
        objects.delete(i.Key);
        return {};
      }
      if (name === "DeleteObjectsCommand") {
        for (const { Key } of i.Delete.Objects) objects.delete(Key);
        return {};
      }
      throw Error("Unexpected S3 command " + name);
    },
  };
}
export function fakeVectors() {
  const indexes = new Map<string, Index>();
  const cosine = (a: number[], b: number[]) => a.reduce((s, x, k) => s + x * b[k], 0);
  return {
    indexes,
    async send(cmd: Command): Promise<any> {
      const name = cmd.constructor.name;
      const i = cmd.input;
      assert.equal(i.vectorBucketName, "kettle-test-vectors");
      const index = indexes.get(i.indexName);
      if (name === "GetIndexCommand") {
        if (!index) throw Object.assign(Error("missing"), { name: "NotFoundException" });
        return { index: index.config };
      }
      if (name === "CreateIndexCommand") {
        assert.match(i.indexName, /^[a-z0-9-]{3,63}$/);
        if (index) throw Object.assign(Error("exists"), { name: "ConflictException" });
        indexes.set(i.indexName, { config: i, vectors: new Map() });
        return {};
      }
      if (!index) throw Object.assign(Error("missing"), { name: "NotFoundException" });
      if (name === "PutVectorsCommand") {
        assert(i.vectors.length <= 500);
        for (const v of i.vectors) {
          assert.equal(v.data.float32.length, index.config.dimension);
          index.vectors.set(v.key, v);
        }
        return {};
      }
      if (name === "DeleteVectorsCommand") {
        for (const k of i.keys) index.vectors.delete(k);
        return {};
      }
      if (name === "QueryVectorsCommand") {
        const words = i.queryTexts[0].text.toLowerCase().split(/\s+/);
        const scored = [...index.vectors.values()].map((v) => {
          const text = v.metadata.text.toLowerCase();
          const lexical = words.filter((w: string) => text.includes(w)).length;
          const semantic = i.queryVector ? cosine(i.queryVector.float32, v.data.float32) : 0;
          return { v, score: lexical + semantic };
        });
        scored.sort((a, b) => b.score - a.score);
        return {
          vectors: scored.slice(0, i.topK).map(({ v }) => ({ key: v.key, metadata: v.metadata, distance: 0 })),
        };
      }
      throw Error("Unexpected vectors command " + name);
    },
  };
}
// Signed URLs point at a storage origin served by storageRequest below.
export const fakeSign = (base: string) => async (_client: unknown, cmd: Command, options?: { signableHeaders?: Set<string> }) => {
  const method = cmd.constructor.name.startsWith("Put") ? "PUT" : "GET";
  const query = new URLSearchParams({
    m: method,
    "X-Amz-SignedHeaders": ["host", ...(options?.signableHeaders || [])].join(";"),
    ...(cmd.input.ChecksumSHA256 ? { "x-amz-checksum-sha256": cmd.input.ChecksumSHA256 } : {}),
    ...(cmd.input.ContentLength !== undefined ? { length: String(cmd.input.ContentLength) } : {}),
  });
  return base + "/" + cmd.input.Key + "?" + query;
};
// Emulates S3 for a signed URL: conditions, signed length and checksum.
export function storageRequest(
  s3: { objects: Map<string, Stored> },
  method: string | undefined,
  url: URL,
  headers: Record<string, string | string[] | undefined>,
  body: Buffer,
): { status: number; body?: Buffer } {
  const key = decodeURIComponent(url.pathname.slice(1));
  const q = url.searchParams;
  if (q.get("m") !== method) return { status: 403 };
  const stored = s3.objects.get(key);
  if (method === "GET") {
    if (!stored) return { status: 404 };
    if (headers["if-match"] && headers["if-match"] !== stored.etag) return { status: 412 };
    return { status: 200, body: stored.body };
  }
  if (q.get("X-Amz-SignedHeaders")!.includes("if-none-match") && headers["if-none-match"] !== "*")
    return { status: 403 };
  if (headers["if-none-match"] === "*" && stored) return { status: 412 };
  if (q.has("length") && Number(q.get("length")) !== body.length) return { status: 403 };
  const checksum = createHash("sha256").update(body).digest("base64");
  if (q.has("x-amz-checksum-sha256") && q.get("x-amz-checksum-sha256") !== checksum) return { status: 400 };
  s3.objects.set(key, { body, etag: '"' + randomBytes(6).toString("hex") + '"', checksum, metadata: {} });
  return { status: 200 };
}

/** What a model that isn’t there says next, one after the other. */
export type Script = { content: any[]; stop_reason?: string };
/** Answers with these, and keeps what it was sent. */
export function claude(replies: Script[]) {
  const sent: any[] = [];
  const stream = (params: any) => {
    sent.push(structuredClone(params));
    const { content } = replies.shift()!;
    const heard: Record<string, ((x: any) => void)[]> = {};
    return {
      on(event: string, listener: (x: any) => void) {
        (heard[event] ??= []).push(listener);
        return this;
      },
      async finalMessage() {
        for (const block of content) {
          heard.streamEvent?.forEach((l) => l({ type: "content_block_start", content_block: block }));
          if (block.type === "text") heard.text?.forEach((l) => l(block.text));
        }
        return { content, stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn", usage: { input_tokens: 10, output_tokens: 10 } };
      },
    };
  };
  return { sent, client: { beta: { messages: { stream } } } as any };
}
