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

export async function chatToken(account: string, ttl = 900) {
  const expires = Math.floor(Date.now() / 1000) + ttl;
  const payload = Buffer.from(JSON.stringify({ a: account, e: expires })).toString("base64url");
  return { token: payload + "." + (await sign(payload)), expires };
}
/** The account a token was issued for, or null. */
export async function verifyChatToken(token?: string): Promise<string | null> {
  const [payload, mac, extra] = String(token || "").split(".");
  if (!payload || !mac || extra !== undefined) return null;
  const expected = Buffer.from(await sign(payload));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const { a, e } = JSON.parse(Buffer.from(payload, "base64url").toString());
  if (!Number.isSafeInteger(e) || e < Date.now() / 1000 || !isMember(a)) return null;
  return a;
}
