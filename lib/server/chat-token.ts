// The chat endpoint is a Lambda function URL on another origin, so it can't
// see the session cookie. The signed-in API issues a short-lived token instead.
import { createHmac, timingSafeEqual } from "node:crypto";
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { isMember } from "./auth";

let secret: Promise<string> | undefined;
function chatSecret() {
  if (process.env.AI_SECRET) return process.env.AI_SECRET;
  secret ??= new SecretsManagerClient({})
    .send(new GetSecretValueCommand({ SecretId: process.env.AI_SECRET_ARN }))
    .then((r) => r.SecretString!);
  secret.catch(() => (secret = undefined));
  return secret;
}
const sign = async (payload: string) =>
  createHmac("sha256", await chatSecret()).update(payload).digest("base64url");

/** Who is chatting, so that their name and address can be kept out of what is
    looked up on the web (lookup-question.ts). The model isn't told. */
export type Person = { name?: string; email?: string };

export async function chatToken(account: string, ttl = 900, { name, email }: Person = {}) {
  const expires = Math.floor(Date.now() / 1000) + ttl;
  const payload = Buffer.from(JSON.stringify({ a: account, e: expires, n: name?.slice(0, 200), m: email?.slice(0, 320) })).toString("base64url");
  return { token: payload + "." + (await sign(payload)), expires };
}
const read = (payload: string) => JSON.parse(Buffer.from(payload, "base64url").toString());
/** The account a token was issued for, or null. */
export async function verifyChatToken(token?: string): Promise<string | null> {
  const [payload, mac, extra] = String(token || "").split(".");
  if (!payload || !mac || extra !== undefined) return null;
  const expected = Buffer.from(await sign(payload));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const { a, e } = read(payload);
  if (!Number.isSafeInteger(e) || e < Date.now() / 1000 || !isMember(a)) return null;
  return a;
}
/** Who it was issued to. Only for a token that was verified. */
export function personOf(token: string): Person {
  const { n, m } = read(token.split(".")[0]);
  return { name: n, email: m };
}
