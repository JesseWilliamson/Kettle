// Computers that the desktop app connected to an account: codes that a browser
// carries to the app, and the tokens the app exchanges them for. As with agents
// (agents.ts), only SHA-256 digests are stored, and a token counts only while its
// computer is in the account's list, so removing one takes effect at once.
import { createHash, randomBytes } from "node:crypto";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { DesktopToken, type Computer, type TokenAnswer, TokenRequest } from "@/lib/schema/desktop-link";
import type { Storage } from "./clients";
import { createDocument } from "./document";
import { Invalid } from "./errors";
import { services } from "./services";

const MAX_COMPUTERS = 20;
const CODE_MS = 2 * 60_000;
const TOO_MANY = "This account has as many computers as it can have. Remove one in Settings, under Account.";
const EXPIRED = "This sign-in is no longer valid. Start again in the app.";

type Person = { account: string; email: string; name: string };
type StoredComputer = Omit<Computer, "current"> & { hash: string; email: string; person: string };
type Offered = Person & { computer: string; challenge: string; expires: number };
type Code = Offered | { used: true };

const digest = (secret: string) => createHash("sha256").update(secret).digest("hex");
const status = (e: any) => e?.$metadata?.httpStatusCode;

export function createDesktopAccess({ s3, bucket, now = Date.now }: { s3: Storage; bucket: string; now?: () => number }) {
  const computers = createDocument<{ computers: StoredComputer[] }>({ s3, bucket, path: "desktops.json", shape: (doc) => ({ computers: doc?.computers ?? [] }) });
  // Beside the accounts' folders, where no computer's own credentials reach (desktop-access-aws.ts).
  const codeKey = (code: string) => "v2/desktop-codes/" + digest(code);
  const tokenKey = (hash: string) => "v2/desktop-tokens/" + hash;

  async function get<T>(Key: string): Promise<{ doc: T; etag?: string } | null> {
    try {
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key }));
      return { doc: JSON.parse(await r.Body!.transformToString()), etag: r.ETag };
    } catch (e: any) {
      if (e?.name === "NoSuchKey" || status(e) === 404) return null;
      throw e;
    }
  }
  const put = (Key: string, doc: object, condition: { IfMatch?: string; IfNoneMatch?: "*" }) =>
    s3.send(new PutObjectCommand({ Bucket: bucket, Key, Body: JSON.stringify(doc), ContentType: "application/json", ...condition }));
  const drop = (Key: string) => s3.send(new DeleteObjectCommand({ Bucket: bucket, Key }));

  /** A code for the computer that knows the secret behind `challenge`. */
  async function offer({ account, email, name }: Person, { challenge, name: computer }: { challenge: string; name: string }) {
    if ((await computers.read(account)).computers.length >= MAX_COMPUTERS) throw new Invalid(TOO_MANY);
    const code = randomBytes(32).toString("base64url");
    await put(codeKey(code), { account, email, name, computer, challenge, expires: now() + CODE_MS } satisfies Offered, { IfNoneMatch: "*" });
    return code;
  }
  /** Takes a code out of use, whatever becomes of it. Of several who try at once, one gets it. */
  async function take(code: string): Promise<Offered | null> {
    const found = await get<Code>(codeKey(code));
    if (!found || "used" in found.doc) return null;
    try {
      await put(codeKey(code), { used: true } satisfies Code, { IfMatch: found.etag });
    } catch (e) {
      if ([404, 409, 412].includes(status(e))) return null;
      throw e;
    }
    // What is left behind goes by itself after a day (cloud/stack.yaml).
    await drop(codeKey(code)).catch((e: any) => console.error("desktop code", e?.name));
    return found.doc;
  }
  /** `allowed`: whether the account may still use the site. */
  async function exchange(input: unknown, allowed: (person: Person) => boolean): Promise<TokenAnswer> {
    const request = TokenRequest.safeParse(input);
    if (!request.success) throw new Invalid(EXPIRED);
    const offered = await take(request.data.code);
    const challenge = createHash("sha256").update(request.data.verifier).digest("base64url");
    if (!offered || offered.expires < now() || offered.challenge !== challenge || !allowed(offered)) throw new Invalid(EXPIRED);
    const { account, email, name, computer } = offered;
    const token = "lbd_" + randomBytes(32).toString("base64url");
    const added: StoredComputer = { id: randomBytes(9).toString("base64url"), name: computer, created: new Date(now()).toISOString(), hash: digest(token), email, person: name };
    await put(tokenKey(added.hash), { account, id: added.id }, { IfNoneMatch: "*" });
    try {
      await computers.update(account, (doc) => {
        if (doc.computers.length >= MAX_COMPUTERS) throw new Invalid(TOO_MANY);
        return { computers: [...doc.computers, added] };
      });
    } catch (e) {
      await drop(tokenKey(added.hash));
      throw e;
    }
    return { token, account, email, name };
  }
  /** Whose computer a token belongs to, and which of theirs it is. */
  async function whose(token: string): Promise<(Person & { id: string }) | null> {
    if (!DesktopToken.safeParse(token).success) return null;
    const hash = digest(token);
    const found = await get<{ account: string; id: string }>(tokenKey(hash));
    if (!found) return null;
    const { account, id } = found.doc;
    const own = (await computers.read(account)).computers.find((c) => c.id === id && c.hash === hash);
    return own ? { account, id, email: own.email, name: own.person } : null;
  }
  async function list(account: string, current?: string): Promise<Computer[]> {
    return (await computers.read(account)).computers.map(({ id, name, created }) => ({ id, name, created, ...(id === current && { current: true as const }) }));
  }
  async function remove(account: string, id: unknown) {
    let gone: StoredComputer | undefined;
    await computers.update(account, (doc) => {
      gone = doc.computers.find((c) => c.id === id);
      return gone ? { computers: doc.computers.filter((c) => c !== gone) } : doc;
    });
    if (gone) await drop(tokenKey(gone.hash));
    return !!gone;
  }
  return { offer, exchange, whose, list, remove };
}

export const desktopAccess = () => createDesktopAccess({ s3: services().s3, bucket: process.env.VAULT_BUCKET! });
