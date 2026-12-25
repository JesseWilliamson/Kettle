// The store's files on S3.
import { DeleteObjectsCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import type { Storage } from "../clients";
import type { Files } from "./store";

export function s3Files({ s3, bucket }: { s3: Storage; bucket: string }): Files {
  const status = (e: any) => e?.$metadata?.httpStatusCode;
  return {
    async read(key) {
      try {
        return await (await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }))).Body!.transformToString();
      } catch (e: any) {
        if (e?.name === "NoSuchKey" || status(e) === 404) return null;
        throw e;
      }
    },
    async write(key, body, { fresh = false } = {}) {
      try {
        await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: "application/json", ...(fresh ? { IfNoneMatch: "*" } : {}) }));
        return true;
      } catch (e) {
        if (fresh && [409, 412].includes(status(e))) return false;
        throw e;
      }
    },
    async remove(keys) {
      for (let at = 0; at < keys.length; at += 1000)
        await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys.slice(at, at + 1000).map((Key) => ({ Key })), Quiet: true } }));
    },
  };
}
