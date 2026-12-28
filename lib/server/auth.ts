// Who is asking. Neon Auth holds the sessions; ALLOWED_ACCOUNTS decides who
// may use them. Neon's own Next.js wrapper isn't used because sign-in here has
// to pin the callback to the verified origin, force the cookies' attributes
// and hold cookies back until the account has passed the allow-list.
import { createHash, randomBytes } from "node:crypto";
import {
  createAuthServer,
  NEON_AUTH_SESSION_CHALLENGE_COOKIE_NAME,
  NEON_AUTH_SESSION_COOKIE_NAME,
  serializeSetCookie,
} from "@neon/auth/server";
import { DESKTOP_HEADER } from "@/lib/schema/desktop-link";
import { originFor } from "./site";

export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const cookieSecret = randomBytes(48).toString("hex");

// Each entry pins a verified mailbox to one existing Neon identity. No email
// addresses or provider ids are sent to the browser.
const digest = /^[a-f0-9]{64}$/;
let parsed: { from: string; members: Map<string, string> } | undefined;
export function members() {
  const from = process.env.ALLOWED_ACCOUNTS || "";
  if (parsed?.from === from) return parsed.members;
  const members = new Map<string, string>();
  for (const pair of from.split(",")) {
    const [mailbox, account, ...rest] = pair.split(":");
    // One bad entry closes the site instead of guessing.
    if (!digest.test(mailbox) || !digest.test(account) || rest.length || members.has(mailbox)) {
      members.clear();
      break;
    }
    members.set(mailbox, account);
  }
  parsed = { from, members };
  return members;
}
export const isMember = (account: string) => [...members().values()].includes(account);
export function normalizeEmail(value: unknown) {
  if (typeof value !== "string") return "";
  const email = value.trim();
  if (email.length > 254 || !/^[!-~]+$/.test(email) || !/^[^@]+@[^@]+[.][^@]+$/.test(email)) return "";
  return email.toLowerCase();
}
export const listed = (email: string) => (email ? members().get(sha256(email)) : undefined);
// This namespace is part of the S3 key layout, independent of branding.
const accountOf = (userId: string) => sha256("kettle:" + userId);
type User = { id?: unknown; email?: unknown; emailVerified?: unknown };
export function allowedUser(user?: User | null) {
  if (user?.emailVerified !== true || typeof user.id !== "string" || !user.id) return false;
  const email = normalizeEmail(user.email);
  return !!email && listed(email) === accountOf(user.id);
}

const cookiesOf = (headers: Headers) => (headers.get("cookie") || "").split(/;\s*/).filter(Boolean);
export const hasSession = (cookies: string[]) =>
  cookies.some(
    (cookie) =>
      cookie.startsWith(NEON_AUTH_SESSION_COOKIE_NAME + "=") &&
      cookie.length > NEON_AUTH_SESSION_COOKIE_NAME.length + 1,
  );
export const isChallenge = (cookie: string) =>
  cookie.startsWith(NEON_AUTH_SESSION_CHALLENGE_COOKIE_NAME + "=") ||
  cookie.startsWith("__Secure-neon-auth.session_challange="); // Neon legacy spelling

/** Neon Auth for one request. Cookies it sets are collected in `cookies`; the
    caller sends them only once it knows the person is allowed in. */
export function neon(headers: Headers, { only }: { only?: (cookie: string) => boolean } = {}) {
  const cookies: string[] = [];
  const auth = createAuthServer({
    baseUrl: process.env.NEON_AUTH_URL!,
    cookieSecret,
    context: async () => ({
      getCookies: () => cookiesOf(headers).filter((c) => !only || only(c)).join("; "),
      getHeader: (name: string) => headers.get(name),
      getOrigin: () => originFor(headers.get("host")) || "",
      getFramework: () => "learnbetter",
      setCookie: (name: string, value: string, options: object) =>
        void cookies.push(
          serializeSetCookie({
            ...options,
            name,
            value,
            domain: undefined,
            path: "/",
            secure: true,
            httpOnly: true,
            sameSite: "lax",
          }),
        ),
    }),
  });
  return { auth, cookies };
}

export type Account = {
  account: string;
  email: string;
  name?: string;
  cookies: string[];
  /** Asked by the desktop app on this computer of theirs (desktop-access.ts), and not by a browser. */
  desktop?: string;
};
/** On one's own computer there is no sign-in. LOCAL_SITE is fixed when building
    (next.config.ts), so what is deployed doesn't have this; and it counts only
    once dev.ts has seen that nobody else can reach the server. */
const devAccount = (): Account | undefined => {
  if (process.env.LOCAL_SITE === "1") {
    const { learnbetterDev: dev } = globalThis as { learnbetterDev?: { who?: Account } };
    // The desktop app can be signed in to an account on the site (desktop/link.ts).
    if (dev) return dev.who ?? { account: sha256("fillament-dev"), email: "dev@localhost", ...(process.env.DESKTOP_SITE === "1" ? { name: process.env.LEARNBETTER_PERSON } : {}), cookies: [] };
  }
};

/** Whether a mailbox is still on the list, and with the same account. */
export const mayUse = ({ account, email }: { account: string; email: string }) => listed(email.trim().toLowerCase()) === account;
/** The desktop app shows a token instead of a session. */
async function computer(token: string): Promise<Account | { refused: 401 | 403 }> {
  const { desktopAccess } = await import("./desktop-access");
  const found = await desktopAccess().whose(token);
  if (!found) return { refused: 401 };
  if (!mayUse(found)) return { refused: 403 };
  return { account: found.account, email: found.email, name: found.name, desktop: found.id, cookies: [] };
}

/** The signed-in account, or the status to refuse the request with. */
export async function authenticate(headers: Headers): Promise<Account | { refused: 401 | 403 | 503 }> {
  const token = headers.get(DESKTOP_HEADER);
  if (token !== null) return computer(token);
  const dev = devAccount();
  if (dev) return dev;
  if (!process.env.NEON_AUTH_URL || !members().size) return { refused: 503 };
  if (!hasSession(cookiesOf(headers))) return { refused: 401 };
  const { auth, cookies } = neon(headers);
  const session = await auth.getSession({ query: { disableCookieCache: "true" } });
  if (session.error && session.error.status !== 401) return { refused: 503 };
  const user = session.data?.user;
  if (!user?.id || user.emailVerified !== true) return { refused: 401 };
  if (!allowedUser(user)) return { refused: 403 };
  return { account: accountOf(user.id), email: user.email, name: user.name, cookies };
}
/** What to call the person: the name they signed up with, or their mailbox. */
export function displayName({ name, email }: { name?: string; email: string }) {
  const given = name?.trim();
  return (given && !given.includes("@") ? given : email.split("@")[0]).slice(0, 80);
}
export const requestCookies = cookiesOf;
