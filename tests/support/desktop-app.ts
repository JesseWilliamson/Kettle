// The server of the desktop app in the test's own process, asked as its window
// asks it. What a test sets up with setup() is gone after it.
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Host } from "../../lib/server/desktop/host";

export const LOCAL = createHash("sha256").update("fillament-dev").digest("hex");
const origin = "http://localhost:4000";
const SECRET = "the-window";

export async function startApp({ site, storage }: { site: string; storage: string }) {
  const folder = mkdtempSync(join(tmpdir(), "learnbetter-account-"));
  const opened: string[] = [];
  let kept: Record<string, string> = {};
  const host: Host = {
    folder,
    version: "1",
    keychain: { secure: true, name: "Test" },
    keys: {},
    keep: async (keys) => void (kept = { ...keys }),
    site,
    storage,
    open: (url) => void opened.push(url),
    front: () => {},
  };
  // dev.ts starts only where something listens on this computer alone.
  const listening = createServer();
  await new Promise<void>((r) => listening.listen(0, "127.0.0.1", r));
  const before = { ...process.env };
  const held = globalThis as Record<string, unknown>;
  const { fetchApp } = await import("../server/lambda");
  const { setHost } = await import("../../lib/server/desktop/host");
  const start = await import("../../lib/server/desktop/start");
  const close = async () => {
    await (held.learnbetterClose as () => Promise<void>)();
    for (const name of ["learnbetterDesk", "learnbetterLink", "learnbetterDev", "learnbetterServices", "learnbetterClose"]) delete held[name];
  };
  const open = async () => {
    Object.assign(process.env, { DESKTOP_SITE: "1", LOCAL_SITE: "1", PORT: "4000", LEARNBETTER_DEV_DATA: folder, LEARNBETTER_WINDOW: SECRET, LEARNBETTER_PERSON: "me", INTERACTIVE_URL: "", SITE_DOMAIN: "", NEON_AUTH_URL: "" });
    host.keys = { ...kept };
    setHost(host);
    await start.startDesktop();
  };
  await open();

  /** A request of the page. `account`: the one that the page was opened for. */
  const ask = (path: string, body: unknown = {}, { account = current(), method = "POST", headers = {} as Record<string, string> } = {}) =>
    fetchApp(
      new Request(origin + path, {
        method,
        headers: { host: "localhost:4000", origin, "x-learnbetter-window": SECRET, cookie: "learnbetter=window", "x-slate-account": account, "content-type": "application/json", ...headers },
        ...(method === "GET" ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
      }),
    );
  const json = async (path: string, body?: unknown, more?: Parameters<typeof ask>[2]) => {
    const answer = await ask(path, body, more);
    return { status: answer.status, json: await answer.json().catch(() => undefined) };
  };
  const current = () => start.link().session?.who.account ?? LOCAL;
  /** A turn of a chat, as lib/chat-stream.ts asks for it: the stream, and all its events. */
  async function chat(turn: object) {
    const { json: grant } = await json("/v2/ai");
    return ask(new URL(grant.url).pathname, turn, { headers: { authorization: "Bearer " + grant.token } });
  }
  const events = async (answer: Response) => (await answer.text()).split("\n").filter(Boolean).map((line) => JSON.parse(line));
  return {
    folder,
    host,
    opened,
    /** What the keychain has. */
    get kept() {
      return kept;
    },
    ask,
    json,
    chat,
    say: async (turn: object) => events(await chat(turn)),
    link: start.link,
    desk: start.desk,
    /** The person signs in: `approve` does the browser's part, and gives the address it is sent back to. */
    async signIn(approve: (address: string) => Promise<string>, store?: string) {
      const asked = await json("/v2/desktop/sign-in", { store });
      if (asked.status !== 200) return asked;
      await fetch(await approve(opened.at(-1)!));
      return json("/v2/desktop/enter");
    },
    /** Every file in the app's folder, as text. */
    files: () => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => readFileSync(join(f.parentPath, f.name), "latin1")).join("\n"),
    /** Ends the app, and opens it again with what it stored. */
    async restart() {
      await close();
      await open();
    },
    async stop() {
      await close();
      listening.close();
      rmSync(folder, { recursive: true, force: true });
      for (const name of Object.keys(process.env)) if (!(name in before)) delete process.env[name];
      Object.assign(process.env, before);
    },
  };
}
export type App = Awaited<ReturnType<typeof startApp>>;
export const id = (kind: string, length = 12) => kind + "_" + randomBytes(30).toString("hex").slice(0, length);
