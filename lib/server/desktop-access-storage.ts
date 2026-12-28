// For the desktop app, which reaches the account's storage with credentials for
// that account alone (desktop-access-aws.ts). S3 says that an object doesn't exist
// only to those who may list the bucket, and answers 403 to others. These may list
// only under the account's own prefix, which a request for an object doesn't have,
// so 403 is to be expected (cloud/README.md). The stores have to tell the two
// apart: they begin a new document where there is none.
import { GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, NoSuchKey, NotFound } from "@aws-sdk/client-s3";
import type { Storage } from "./clients";

/** Whether S3 said, just now, that there is no such object. Not knowing is no. */
async function isMissing(s3: Storage, Bucket: string, Key: string) {
  try {
    // The key itself would come first: they are in order.
    const { Contents = [], IsTruncated } = await s3.send(new ListObjectsV2Command({ Bucket, Prefix: Key, MaxKeys: 1 }));
    return Contents.length ? Contents[0].Key !== Key : !IsTruncated;
  } catch {
    return false;
  }
}

/** S3 as the stores know it: a 403 becomes "doesn't exist" when a list shows that it doesn't, and only then. */
export function accountStorage<S extends Storage>(s3: S): S {
  async function send(command: any, ...rest: any[]) {
    try {
      return await (s3.send as any)(command, ...rest);
    } catch (e: any) {
      const what = command instanceof GetObjectCommand ? NoSuchKey : command instanceof HeadObjectCommand ? NotFound : undefined;
      if (!what || e?.$metadata?.httpStatusCode !== 403 || !(await isMissing(s3, command.input.Bucket, command.input.Key))) throw e;
      throw new what({ message: "There is no such object.", $metadata: { ...e.$metadata, httpStatusCode: 404 } });
    }
  }
  // Signed addresses are made from the client's own settings.
  return Object.assign(Object.create(s3), { send });
}
