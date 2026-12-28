// Short-lived AWS credentials for a computer that the desktop app connected, so
// that chats with its own models can use the account's storage. They come from a
// role that can reach what every account keeps (DesktopRole in cloud/stack.yaml),
// and the policy here narrows them down to one. AWS allows what both allow.
import { AssumeRoleCommand, STSClient } from "@aws-sdk/client-sts";
import type { DesktopLink } from "@/lib/schema/desktop-link";
import { Unavailable } from "./errors";

/** The shortest that AWS gives. A computer that is removed keeps what it has until then. */
export const CREDENTIAL_SECONDS = 15 * 60;
/** What an app may not see or change: what limits it, and who else has access. */
const CLOSED = ["usage/*", "agents.json", "desktops.json"];

type Place = { role: string; region: string; bucket: string; vectorBucket: string };

/** AWS refuses more than 2,048 characters. */
export function accountPolicy(account: string, { role, region, bucket, vectorBucket }: Place) {
  if (!/^[a-f0-9]{64}$/.test(account)) throw Error("Invalid account");
  const [, partition, , , owner] = role.split(":");
  const objects = `arn:${partition}:s3:::${bucket}`;
  const own = `v2/${account}/`;
  const index = `arn:${partition}:s3vectors:${region}:${owner}:bucket/${vectorBucket}/index/`;
  return {
    Version: "2012-10-17",
    Statement: [
      { Effect: "Allow", Action: ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], Resource: `${objects}/${own}*` },
      { Effect: "Deny", Action: "s3:*", Resource: CLOSED.map((path) => `${objects}/${own}${path}`) },
      { Effect: "Allow", Action: "s3:ListBucket", Resource: objects, Condition: { StringLike: { "s3:prefix": own + "*" } } },
      // As search.ts and graph.ts name them.
      { Effect: "Allow", Action: ["GetIndex", "CreateIndex", "PutVectors", "GetVectors", "DeleteVectors", "QueryVectors"].map((a) => "s3vectors:" + a), Resource: ["n-", "p-"].map((kind) => index + kind + account.slice(0, 60)) },
      // The role allows only the one key.
      { Effect: "Allow", Action: ["kms:Decrypt", "kms:GenerateDataKey"], Resource: "*", Condition: { StringEquals: { "kms:ViaService": ["s3", "s3vectors"].map((service) => `${service}.${region}.amazonaws.com`) } } },
    ],
  };
}

let client: STSClient | undefined;
/** What the app needs to use the account's storage. `computer`: its id, which AWS's log of who did what then shows. */
export async function accountAccess(account: string, computer: string): Promise<Pick<DesktopLink, "region" | "bucket" | "vectorBucket" | "credentials">> {
  const { DESKTOP_ROLE_ARN: role, AWS_REGION: region, VAULT_BUCKET: bucket, VECTOR_BUCKET: vectorBucket } = process.env;
  const unavailable = () => new Unavailable("Your account can’t be opened for models of your own right now. Try again in a moment.");
  if (!role || !region || !bucket || !vectorBucket) throw unavailable();
  client ??= new STSClient({});
  const given = await client
    .send(
      new AssumeRoleCommand({
        RoleArn: role,
        RoleSessionName: "desktop-" + computer,
        DurationSeconds: CREDENTIAL_SECONDS,
        Policy: JSON.stringify(accountPolicy(account, { role, region, bucket, vectorBucket })),
      }),
    )
    .catch((e) => {
      console.error("desktop credentials", e?.name, e?.message);
      throw unavailable();
    });
  const { AccessKeyId, SecretAccessKey, SessionToken, Expiration } = given.Credentials!;
  return { region, bucket, vectorBucket, credentials: { accessKeyId: AccessKeyId!, secretAccessKey: SecretAccessKey!, sessionToken: SessionToken!, expiration: Expiration!.toISOString() } };
}
