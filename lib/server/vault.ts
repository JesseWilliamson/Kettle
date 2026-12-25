// The first notes app's storage: one encrypted snapshot per vault, moved
// directly between the browser and S3 with short-lived signed URLs. It holds
// people's old notes until they have exported them.
import { randomBytes } from "node:crypto";
import {
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  type HeadObjectCommandOutput,
} from "@aws-sdk/client-s3";
import { sha256 } from "./auth";
import type { Clients, Storage } from "./clients";
import { json, type Input } from "./http";
import { services } from "./services";

const validId = (s: unknown): s is string => typeof s === "string" && /^[a-zA-Z0-9_-]{43}$/.test(s);
// Account keys live outside the signed transfer namespace. A concurrent
// first sign-in must always read the winner of the conditional write.
export async function accountKey(account: string, client: Storage = services().s3) {
  if (!/^[a-f0-9]{64}$/.test(account)) throw Error("Invalid account");
  const params = { Bucket: process.env.VAULT_BUCKET, Key: "v1/account-keys/" + account };
  async function read() {
    const { Body } = await client.send(new GetObjectCommand(params));
    const key = await Body!.transformToString();
    if (!validId(key) || Buffer.from(key, "base64url").toString("base64url") !== key)
      throw Error("Invalid account key");
    return key;
  }
  try {
    return await read();
  } catch (e: any) {
    if (e.name !== "NoSuchKey") throw e;
  }
  const key = randomBytes(32).toString("base64url");
  try {
    await client.send(new PutObjectCommand({
      ...params, Body: key, IfNoneMatch: "*", ServerSideEncryption: "AES256",
    }));
    return key;
  } catch (e: any) {
    if (![409, 412].includes(e.$metadata?.httpStatusCode)) throw e;
    return read();
  }
}

export async function vault(
  token: string | null,
  account: string,
  input: Input,
  client: Storage = services().s3,
  sign: Clients["sign"] = services().sign,
) {
  if (!validId(token) || !validId(input.id)) return json(403);
  const Bucket = process.env.VAULT_BUCKET;
  const proof = sha256(token),
    Prefix = "v1/" + account + "/",
    Key = Prefix + input.id;
  const params = { Bucket, Key };
  let head: HeadObjectCommandOutput | undefined;
  try {
    head = await client.send(new HeadObjectCommand(params));
  } catch (e: any) {
    if (e.$metadata?.httpStatusCode !== 404) throw e;
  }
  if (head && head.Metadata?.proof !== proof) return json(403);
  const revision = Number(head?.Metadata?.revision || 0);
  if (input.action === "check") return json(200, { revision });
  if (input.action === "read") {
    if (!head) return json(404);
    const url = await sign(
      client,
      new GetObjectCommand({ ...params, IfMatch: head.ETag }),
      { expiresIn: 90, signableHeaders: new Set(["if-match"]) },
    );
    return json(200, { url, revision, condition: { "If-Match": head.ETag } });
  }
  if (
    input.action !== "write" ||
    !Number.isSafeInteger(input.revision) ||
    input.revision < 0 ||
    !Number.isSafeInteger(input.size) ||
    input.size < 60 ||
    input.size > 17 * 1024 * 1024 ||
    !/^([a-zA-Z0-9+/]{43})=$/.test(input.checksum)
  )
    return json(400);
  if (input.revision !== revision) return json(409);
  if (!head) {
    const list = await client.send(
      new ListObjectsV2Command({ Bucket, Prefix, MaxKeys: 8 }),
    );
    if (list.KeyCount! >= 8) return json(429);
  }
  const cmd = new PutObjectCommand({
    ...params,
    ...(head ? { IfMatch: head.ETag } : { IfNoneMatch: "*" }),
    ContentLength: input.size,
    ChecksumSHA256: input.checksum,
    Metadata: { proof, revision: String(revision + 1) },
  });
  const url = await sign(client, cmd, {
    expiresIn: 90,
    signableHeaders: new Set(["content-length", "if-match", "if-none-match"]),
  });
  const signed = new URL(url).searchParams
    .get("X-Amz-SignedHeaders")!
    .split(";");
  if (
    !signed.includes("content-length") ||
    !signed.includes(head ? "if-match" : "if-none-match")
  )
    throw Error("Incomplete signature");
  return json(head ? 200 : 201, {
    url,
    revision: revision + 1,
    condition: head ? { "If-Match": head.ETag } : { "If-None-Match": "*" },
  });
}
