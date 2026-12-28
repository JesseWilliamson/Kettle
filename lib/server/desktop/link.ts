// The account that the desktop app is signed in to. Its data stays on AWS and is
// the only copy. Nothing of it is kept here, and what is on this computer stays
// here, apart from it, and is back after signing out.
//
// The page's requests go on to the site (pass.ts). A turn with a model connected
// here runs in this process, on the account's own storage (storage.ts), with
// credentials that the site gives for 15 minutes at a time.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { NO_KEYCHAIN, type Linked, type SigningIn } from "@/lib/schema/desktop";
import { connectPath, DesktopLink, STORAGE, TokenAnswer, TokenRequest } from "@/lib/schema/desktop-link";
import { sha256, type Account } from "../auth";
import { everything, HERE, useClientsHere } from "../dev";
import { Conflict, Invalid, LimitReached, Unavailable } from "../errors";
import { useServices, type Services } from "../services";
import type { SoundsAnswer, SoundsRequest } from "../sounds";
import { ask, isOffline, offline, reason } from "./ask";
import type { Desk } from "./desk";
import { host } from "./host";
import type { Keyring } from "./keys";
import { listen } from "./listener";
import { accessWith, accountClients, type Access } from "./storage";

/** Its name among the keys. Connections begin with "k_". */
const TOKEN = "account";
/** Credentials are renewed this long before they end, and used until shortly before. */
const [AHEAD_MS, LAST_MS] = [5 * 60_000, 20_000];
const OUTDATED = "Update Learnbetter to use models of your own with your account. The models of your account go on working.";
export const ENDED = "This computer isn’t signed in to your account any more. Sign in again to go on.";
const ended = () => new LimitReached(ENDED);

/** What stays on this computer about the account, beside its token: whose it is, and what its site had last. */
const Kept = z.object({ version: z.literal(1), account: z.string().regex(/^[a-f0-9]{64}$/), email: z.string(), name: z.string(), voice: z.boolean(), models: z.boolean() });
type Kept = z.infer<typeof Kept>;
type Session = {
  who: Account;
  /** What its site has: all of it, until the site says otherwise. */
  has: { voice: boolean; models: boolean };
  /** None: it has to be signed in to again. */
  token?: string;
  /** Signed out. What still runs may finish with the credentials it has. */
  over?: boolean;
  access?: Access;
  opening?: Promise<Access>;
};
type SignIn = { stop: () => void; address: string; store: unknown; verifier: string; answer?: TokenAnswer; error?: string };

export function createLink({ keys, desk, here }: { keys: Keyring; desk: Desk; here: Services }) {
  const at = host();
  const file = join(at.folder, "account.json");
  const local = Object.fromEntries(["AI_SECRET", "ALLOWED_ACCOUNTS"].map((name) => [name, process.env[name]!]));
  let session: Session | undefined;
  let signIn: SignIn | undefined;

  // ---- What is on its way, so that the app waits for it before it ends ----
  const under = new Set<Promise<unknown>>();
  function during<T>(work: Promise<T>): Promise<T> {
    under.add(work);
    const done = () => void under.delete(work);
    work.then(done, done);
    return work;
  }

  function remember({ who, has, token }: Session) {
    // Without a token that lasts, the next start is without the account, too.
    if (!token || keys.passes(TOKEN)) return rmSync(file, { force: true });
    writeFileSync(file + ".new", JSON.stringify({ version: 1, account: who.account, email: who.email, name: who.name ?? "", ...has } satisfies Kept), { mode: 0o600 });
    renameSync(file + ".new", file);
  }

  /** From here on everything is about this account, or about the data on this computer. */
  function use(next?: Session) {
    if (session) session.over = true;
    session = next;
    everything().who = next?.who;
    // What a page got for chats before counts no longer.
    process.env.AI_SECRET = randomBytes(32).toString("hex");
    process.env.ALLOWED_ACCOUNTS = next ? sha256(next.who.email.trim().toLowerCase()) + ":" + next.who.account : local.ALLOWED_ACCOUNTS;
    desk.signedIn(next?.has);
    if (!next) return void useServices(here);
    const models = { ai: desk.work, chat: desk.chat, unpaid: desk.unpaid, searches: desk.searches };
    useClientsHere({ ...accountClients(next.who.account, (not) => access(next, not), during), ...models, sounds: (phrase) => soundsOf(next, phrase), soundsKept: true }, async () => {
      // Work that waited its turn doesn't begin for somebody who left.
      if (next.over) throw Error("signed out");
    });
  }

  // ---- The credentials ----

  async function open(it: Session): Promise<Access> {
    const { token } = it;
    if (!token) throw ended();
    const response = await ask("/v2/desktop-link", { token, account: it.who.account, headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "open", storage: STORAGE }), signal: AbortSignal.timeout(20_000) }).catch((e) => {
      throw isOffline(e) ? e : offline();
    });
    if (response.status === 401 || response.status === 403) {
      left(it, token);
      throw ended();
    }
    if (!response.ok) {
      const { error, update } = await reason(response);
      if (update) throw new LimitReached(OUTDATED);
      if (error) throw new Unavailable(error);
      throw offline();
    }
    const answer = DesktopLink.safeParse(await response.json().catch(() => null));
    if (!answer.success) throw new LimitReached(OUTDATED);
    const { account, voice, models, name, credentials } = answer.data;
    if (account !== it.who.account) throw Error("The site answered for another account.");
    // This computer's clock can be wrong, so only what the site's says is left of them counts.
    const now = Date.parse(response.headers.get("date") ?? "") || Date.now();
    const has = { voice: !!voice, models };
    if (has.voice !== it.has.voice || has.models !== it.has.models || name !== it.who.name) {
      it.has = has;
      it.who.name = name;
      if (it === session) {
        desk.signedIn(has);
        remember(it);
      }
    }
    return (it.access = accessWith(answer.data, Date.now() + Math.max(0, Date.parse(credentials.expiration) - now)));
  }
  /** Storage with credentials that hold; `not`: other ones than these, which AWS didn't take. */
  async function access(it: Session, not?: Access): Promise<Access> {
    const have = it.access !== not ? it.access : undefined;
    const lasts = have ? have.until - Date.now() : 0;
    if (it.over && have && lasts > 0) return have;
    if (it.over || !it.token) throw ended();
    if (have && lasts > AHEAD_MS) return have;
    // Once for all who wait at this moment.
    const next = (it.opening ??= open(it).finally(() => (it.opening = undefined)));
    if (!have || lasts < LAST_MS) return next;
    next.catch(() => {});
    return have;
  }
  /** The sounds of a phrase that somebody is to say (cloud/SPEECH.md). The site works them out, and keeps them. */
  async function soundsOf(it: Session, { text, lang, accent }: SoundsRequest): Promise<SoundsAnswer> {
    const { token } = it;
    if (!token) throw ended();
    const headers = { "content-type": "application/json" };
    // It is told whose accent: "" stands for the southern one, where a language has two (orderOf in sounds.ts).
    const body = JSON.stringify({ text, lang, accent: accent || "south" });
    const response = await ask("/v2/speech/sounds", { token, account: it.who.account, headers, body, signal: AbortSignal.timeout(12_000) }).catch((e) => {
      throw isOffline(e) ? e : offline();
    });
    if (response.ok) return (await response.json()) as SoundsAnswer;
    if (response.status === 401) left(it, token);
    const { error } = await reason(response);
    // Only then is it about the phrase, and another one can do.
    if (response.status === 400 && error) throw new Invalid(error);
    throw error ? new Unavailable(error) : offline();
  }
  /** The site doesn't know the token any more: the computer was removed, or signed out. */
  function left(it: Session, token: string) {
    // By now there may be another one.
    if (it.token !== token) return;
    it.token = it.access = undefined;
  }

  const link = {
    /** The services of the data on this computer, also while others are in use. */
    here,
    /** For lib/server/site.ts, which can't load any of this. */
    get has() {
      return session?.has;
    },
    /** Who is signed in, with a token for the site unless it ended. */
    get session(): Readonly<Pick<Session, "who" | "token">> | undefined {
      return session;
    },
    during,
    /** The site refused this token. */
    refused(token: string) {
      if (session) left(session, token);
    },
    /** Whether a model of one's own can answer in the account now; otherwise it throws why. */
    async ready() {
      if (session) await access(session);
    },
    /** For a page that opens: how things are with the account, after asking its site. */
    async state(): Promise<Linked | undefined> {
      if (!session) return;
      const it = session;
      const state = await access(it).then(
        () => "in" as const,
        (e) => (isOffline(e) ? ("unreachable" as const) : ("in" as const)),
      );
      return { state: it.token ? state : "ended", name: it.who.name ?? "", email: it.who.email, site: at.site };
    },

    /** Goes on with the account of the last time. */
    begin() {
      let kept: Kept;
      try {
        kept = Kept.parse(JSON.parse(readFileSync(file, "utf8")));
      } catch (e: any) {
        if (e?.code !== "ENOENT") console.error("account", e?.name);
        return;
      }
      const { account, email, name, voice, models } = kept;
      // Without its token, as when the keychain is another one, it is asked for again, and what is on this computer isn't taken for the account's.
      use({ who: { account, email, name, cookies: [] }, has: { voice, models }, token: keys.get(TOKEN) });
    },

    /** The account's own settings, on the site: its other computers, for one. */
    manage() {
      at.open(at.site + "/settings/account");
    },

    // ---- Signing in ----

    /** Opens the browser and waits for it. `store`: how the token may be kept, as with a key. */
    async signIn(store: unknown): Promise<SigningIn> {
      if (keys.asks(store)) throw new Conflict(NO_KEYCHAIN);
      await link.cancel();
      const verifier = randomBytes(32).toString("base64url");
      const it = {} as SignIn;
      const failed = (error: string) => ((it.error = error), { title: "That didn’t work", text: "Go back to Learnbetter and try again there." });
      const { port, state, stop } = await listen(
        async (code) => {
          const request = TokenRequest.safeParse({ code, verifier });
          if (!request.success) return failed("The browser’s answer wasn’t complete. Try again.");
          try {
            const response = await ask("/auth/desktop/token", { headers: { "content-type": "application/json" }, body: JSON.stringify(request.data), signal: AbortSignal.timeout(20_000) });
            if (!response.ok) return failed((await reason(response)).error ?? "Learnbetter had a problem. Try again in a moment.");
            const answer = TokenAnswer.safeParse(await response.json().catch(() => null));
            if (!answer.success) return failed("Update Learnbetter to sign in.");
            // Given up meanwhile.
            if (signIn !== it) return disconnect(answer.data), failed("");
            it.answer = answer.data;
          } catch (e) {
            return failed(isOffline(e) ? (e as Error).message : "Learnbetter took too long to respond. Try again.");
          }
          at.front();
          return { title: "You’re signed in", text: "You can go back to Learnbetter and close this page." };
        },
        () => (it.error = "That took too long. Try again."),
      );
      const path = connectPath({ port, state, challenge: createHash("sha256").update(verifier).digest("base64url"), name: hostname().trim().slice(0, 64) || "This computer" });
      Object.assign(it, { stop, store, verifier, address: new URL(path, at.site).href });
      signIn = it;
      at.open(it.address);
      return { state: "waiting" };
    },
    /** Opens the same page once more, as when the browser was closed. */
    again() {
      if (signIn && !signIn.answer && !signIn.error) at.open(signIn.address);
      return link.signingIn();
    },
    signingIn(): SigningIn {
      if (!signIn) return { state: "none" };
      if (signIn.error) return { state: "failed", error: signIn.error };
      return { state: signIn.answer ? "connected" : "waiting" };
    },
    async cancel() {
      const gone = signIn;
      signIn = undefined;
      gone?.stop();
      if (gone?.answer) disconnect(gone.answer);
    },
    /** Takes the account into use. The page asks for it once it has saved what it had. `same`: it was this account already. */
    async enter(): Promise<{ same: boolean; account: string }> {
      const { answer, store } = signIn ?? {};
      if (!answer) throw new Invalid("Sign in again.");
      const { token, account, email, name } = answer;
      await keys.keep(TOKEN, token, store);
      signIn = undefined;
      const before = session;
      const same = before?.who.account === account;
      if (same) {
        if (before.token) disconnect({ token: before.token, account });
        before.token = token;
        before.access = undefined;
      } else use({ who: { account, email, name, cookies: [] }, has: { voice: true, models: true }, token });
      // What the site has shows at once, unless it takes long.
      await Promise.race([access(session!).catch(() => {}), new Promise((r) => setTimeout(r, 10_000))]);
      remember(session!);
      return { same, account };
    },
    /** `told`: the site knows. If it couldn't be reached, this computer stays in the account's list, without the token it can be used with. */
    async signOut(): Promise<{ told: boolean }> {
      const it = session;
      if (!it) return { told: true };
      const { token } = it;
      use(undefined);
      it.token = undefined;
      rmSync(file, { force: true });
      await keys.forget(TOKEN).catch((e) => console.error("keys", e?.name));
      return { told: !token || (await disconnect({ token, account: it.who.account })) };
    },
    /** Before the app ends: what is on its way arrives, if it doesn't take long. */
    async close() {
      signIn?.stop();
      while (under.size) await Promise.allSettled([...under]);
    },
  };
  const disconnect = ({ token, account }: { token: string; account: string }) =>
    during(
      ask("/auth/logout", { token, account, headers: { "content-type": "application/json" }, body: "{}", signal: AbortSignal.timeout(10_000) }).then(
        // One that isn't known there any more is just as well.
        (r) => r.ok || r.status === 401,
        () => false,
      ),
    );
  return link;
}
export type Link = ReturnType<typeof createLink>;
