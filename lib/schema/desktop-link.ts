// How the desktop app (desktop/) comes to work on somebody's account on the
// site: it opens CONNECT_PATH in the system's browser, the person agrees there,
// and the browser brings a code back to the app, which exchanges it for a token.
// Both the site and the app use this file. cloud/README.md describes the whole.
import { z } from "zod";

/** The header of the app's requests. Not Authorization, which staging's password uses. */
export const DESKTOP_HEADER = "x-learnbetter-desktop";
/** A token as the app keeps it. The site stores only its SHA-256. */
export const DesktopToken = z.string().regex(/^lbd_[A-Za-z0-9_-]{43}$/);
/**
 * The storage format this code reads and writes. An app on somebody's computer
 * can be older than the site and writes to the same documents, so raise this
 * with every change that an older app would damage or misread: it is then told
 * to update, and leaves the storage alone.
 *
 * 2: chats hold things to say and to write in a language. Before, their answers
 * were read as answers to open questions, and so as what somebody understands.
 */
export const STORAGE = 2;

const base64url = (length: string) => z.string().regex(new RegExp(`^[A-Za-z0-9_-]${length}$`));
/** What another computer calls itself: on one line, without characters that turn
    or hide the text around them. It stays untrusted. */
const ComputerName = z.preprocess(
  (name) =>
    String(name ?? "")
      .toWellFormed()
      .replace(/[\p{Cc}\p{Cf}\p{Co}\s]+/gu, " ")
      .trim()
      .slice(0, 64)
      .toWellFormed()
      .trim(),
  z.string(),
).transform((name) => name || "Unnamed computer");

/** What the app opens CONNECT_PATH with. */
export const ConnectRequest = z.object({
  /** Where it listens on 127.0.0.1. */
  port: z.coerce.number().int().min(1024).max(65535),
  /** Comes back as it is, so that the app knows its own request. */
  state: base64url("{16,128}"),
  /** SHA-256 of the verifier, in base64url (S256 of RFC 7636). */
  challenge: base64url("{43}"),
  name: ComputerName,
});
export type ConnectRequest = z.infer<typeof ConnectRequest>;

export const CONNECT_PATH = "/auth/desktop";
export const connectPath = ({ port, state, challenge, name }: ConnectRequest) => `${CONNECT_PATH}?${new URLSearchParams({ port: String(port), state, challenge, name })}`;
/** The one place a code is ever taken to. */
export const connectedUrl = ({ port, state }: ConnectRequest, code: string) => `http://127.0.0.1:${port}/connected?${new URLSearchParams({ code, state })}`;

/** `POST /auth/desktop/token`, from the app itself and not its window. */
export const TokenRequest = z.object({ code: base64url("{43}"), verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/) });
/** `name`: what to call the person. */
export const TokenAnswer = z.object({ token: DesktopToken, account: z.string(), email: z.string(), name: z.string() });
export type TokenAnswer = z.infer<typeof TokenAnswer>;

/** `POST /v2/desktop-link {action: "open", storage}`: what the app needs to work
    on the account's storage itself. Never for a page. */
export const DesktopLink = z.object({
  account: z.string(),
  email: z.string(),
  name: z.string(),
  /** As in the site's own page: where sound goes or "", whether other models than Claude are connected, where interactive pages open or "". */
  voice: z.string(),
  models: z.boolean(),
  interactive: z.string(),
  region: z.string(),
  bucket: z.string(),
  vectorBucket: z.string(),
  credentials: z.object({
    accessKeyId: z.string(),
    secretAccessKey: z.string(),
    sessionToken: z.string(),
    /** ISO 8601. */
    expiration: z.string(),
  }),
});
export type DesktopLink = z.infer<typeof DesktopLink>;
/** With status 409: the storage has a format that this app doesn't know. */
export type OutOfDate = { error: string; update: true };

/** `{action: "list"}` answers with `{computers}`, `{action: "remove", id}` with `{removed}`. */
export type Computer = {
  id: string;
  name: string;
  /** ISO 8601. */
  created: string;
  /** The one that asks. */
  current?: true;
};
