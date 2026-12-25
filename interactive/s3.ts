// The store's files on S3. The SDK's commands are passed in, so this module
// has no dependency of its own.
import type { Files } from "./store.ts";

type Commands = Record<"GetObjectCommand" | "PutObjectCommand" | "DeleteObjectsCommand", new (input: any) => any>;
export function s3Files({ s3, bucket, commands }: { s3: { send(command: any): Promise<any> }; bucket: string; commands: Commands }): Files {
  const status = (e: any) => e?.$metadata?.httpStatusCode;
  return {
    async read(key) {
      try {
        return await (await s3.send(new commands.GetObjectCommand({ Bucket: bucket, Key: key }))).Body.transformToString();
      } catch (e: any) {
        if (e?.name === "NoSuchKey" || status(e) === 404) return null;
        throw e;
      }
    },
    async write(key, body, { fresh = false } = {}) {
      try {
        await s3.send(new commands.PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: "application/json", ...(fresh ? { IfNoneMatch: "*" } : {}) }));
        return true;
      } catch (e) {
        if (fresh && [409, 412].includes(status(e))) return false;
        throw e;
      }
    },
    async remove(keys) {
      for (let at = 0; at < keys.length; at += 1000)
        await s3.send(new commands.DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys.slice(at, at + 1000).map((Key) => ({ Key })), Quiet: true } }));
    },
  };
}
