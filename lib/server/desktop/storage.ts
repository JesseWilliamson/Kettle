// The storage of the account that the desktop app is signed in to, as the stores
// know storage (clients.ts). It is the account's own, on AWS, and the only copy:
// what one computer writes, the others and the browser see.
import { S3Client } from "@aws-sdk/client-s3";
import { S3VectorsClient } from "@aws-sdk/client-s3vectors";
import type { DesktopLink } from "@/lib/schema/desktop-link";
import type { Clients, Storage } from "../clients";
import { accountStorage } from "../desktop-access-storage";
import { everything, HERE } from "../dev";
import { host } from "./host";
import { only } from "./only";

/** With credentials that hold until `until`, by this computer's clock. */
export type Access = { s3: Storage; vectors: Clients["vectors"]; bucket: string; vectorBucket: string; until: number };

/** A document that somebody else writes for the first time at this very moment
    can be missing when it is read, and there when accountStorage looks whether
    it is, so it counts as refused. The second time it is read. */
const lookingTwice = (s3: Storage): Storage => ({
  send: async (command: any) => {
    const read = () => (s3.send as (command: unknown) => Promise<any>)(command);
    return read().catch((e) => {
      if (e?.$metadata?.httpStatusCode !== 403 || !/^(Get|Head)Object/.test(command.constructor.name)) throw e;
      return read();
    });
  },
}) as Storage;

/** The one place where the account's clients are made. */
export function accessWith({ region, bucket, vectorBucket, credentials }: Pick<DesktopLink, "region" | "bucket" | "vectorBucket" | "credentials">, until: number): Access {
  const { accessKeyId, secretAccessKey, sessionToken } = credentials;
  const { storage: endpoint } = host();
  const settings = { region, credentials: { accessKeyId, secretAccessKey, sessionToken }, ...(endpoint ? { endpoint } : {}) };
  return {
    s3: lookingTwice(accountStorage(new S3Client({ ...settings, forcePathStyle: !!endpoint, requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED" }))),
    vectors: new S3VectorsClient(settings),
    bucket,
    vectorBucket,
    until,
  };
}

const ENDED = /^(ExpiredToken|ExpiredTokenException|TokenRefreshRequired|RequestExpired|InvalidAccessKeyId|UnrecognizedClientException)$/;

/**
 * The account's storage and search, which ask `access` for credentials each time.
 * `access` gives what it has, or with `not` something newer than that.
 */
export function accountClients(account: string, access: (not?: Access) => Promise<Access>, during: <T>(work: Promise<T>) => Promise<T>): Pick<Clients, "s3" | "vectors" | "sign"> {
  const through = (which: "s3" | "vectors") => ({
    send: (command: any) =>
      during(
        (async () => {
          let it = await access();
          for (let again = false; ; again = true) {
            // The stores were made before anybody knew what the buckets are called.
            const input = { ...command.input, ...(which === "s3" ? { Bucket: it.bucket } : { vectorBucketName: it.vectorBucket }) };
            try {
              return await (it[which].send as (command: unknown) => Promise<unknown>)(new command.constructor(input));
            } catch (e: any) {
              if (again || !ENDED.test(e?.name)) throw e;
              it = await access(it);
            }
          }
        })(),
      ),
  });
  const s3 = through("s3");
  const usage = `v2/${account}/usage/`;
  /** What the models connected here cost is counted here, beside what they cost without an account. The site counts its own. */
  const counted = {
    send: (command: any) =>
      command.input.Key?.startsWith(usage)
        ? everything().s3.send(new command.constructor({ ...command.input, Key: `v2/${HERE}/usage/` + command.input.Key.slice(usage.length) }))
        : s3.send(command),
  };
  return {
    s3: only(counted, account) as unknown as Storage,
    vectors: only(through("vectors"), account) as unknown as Clients["vectors"],
    sign: async () => {
      throw Error("Files of an account are only signed for on its site.");
    },
  };
}
