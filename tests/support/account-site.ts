// Learnbetter's site with two accounts, in a process of its own, for the tests of
// the desktop app: its real routes and stores, with stand-ins for sign-in, Claude
// and AWS, or the whole site as it was built. account-site.mjs starts it and
// passes on what a test asks.
import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { connectedUrl, ConnectRequest } from "../../lib/schema/desktop-link";
import { fakeS3, fakeVectors } from "../../lib/server/fakes";
import type { SoundsRequest } from "../../lib/server/sounds";
import { awsEnv, standInAws } from "./aws";
import { noServices, whenReady } from "./next-site";

const root = join(import.meta.dirname, "../..");
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const listen = async (server: http.Server, port = 0) => {
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  return (server.address() as AddressInfo).port;
};
const people = { ada: { id: "ada", email: "ada@example.com", name: "Ada" }, ben: { id: "ben", email: "ben@example.com", name: "Ben" } };
type Who = keyof typeof people;
const accountOf = (who: string) => sha256("kettle:" + who);
const cookie = (who: string) => "__Secure-neon-auth.session_token=" + who;

const s3 = fakeS3();
const vectors = fakeVectors();
const aws = standInAws(s3, vectors);
/** What came in, with the headers, so that tests can see what was sent and what wasn't. */
let log: { path: string; method: string; status: number; headers: Record<string, string> }[] = [];
/** Answers the next requests to a path with this instead. */
const instead = new Map<string, { status: number; headers?: Record<string, string>; body?: string }>();
let slow = 0;
/** Nobody gets through to it. */
let away = false;
const jobs: { account: string; kind: string; target: string }[] = [];

/** Claude, who says hello, a word at a time. */
const claude = {
  beta: {
    messages: {
      stream() {
        const heard: Record<string, ((x: any) => void)[]> = {};
        return {
          on(event: string, listener: (x: any) => void) {
            (heard[event] ??= []).push(listener);
            return this;
          },
          async finalMessage() {
            const words = ["Hello ", "from ", "the ", "site."];
            for (const word of words) {
              heard.text?.forEach((l) => l(word));
              await new Promise((r) => setTimeout(r, slow));
            }
            return { content: [{ type: "text", text: words.join("") }], stop_reason: "end_turn", usage: { input_tokens: 1000, output_tokens: 1000 } };
          },
        };
      },
    },
  },
};

/** The site in this process, with a Claude who says hello, and ways to make it go wrong. */
async function scripted(server: http.Server, site: string, env: Record<string, string>) {
  // Keys that nobody takes: the site only has to say that it has these services.
  Object.assign(process.env, env, { OPENROUTER_API_KEY: "stand-in", ELEVENLABS_API_KEY: "stand-in" });
  const { fetchApp, useClients } = await import("../server/lambda");
  // The sounds say whose accent they were asked for in, which cloud/sounds would put into them.
  const sounds = async ({ text, accent }: SoundsRequest) => ({ target: { words: text.split(" ").map((text) => ({ text })), warnings: [], accent } });
  useClients({ s3: s3 as any, vectors: vectors as any, ai: claude as any, enqueue: async (account, job) => void jobs.push({ account, kind: job.kind, target: job.target }), sounds });
  // Nothing here may reach anybody else.
  const outside = globalThis.fetch;
  globalThis.fetch = (async (input: any, init: any) => {
    const { hostname } = new URL(input instanceof Request ? input.url : String(input));
    if (hostname === "api.elevenlabs.io") return Response.json({ token: "stand-in", voices: [] });
    if (hostname !== "127.0.0.1") throw Error("The stand-in site may not ask " + hostname);
    return outside(input, init);
  }) as typeof fetch;
  server.on("request", async (incoming, out) => {
    if (away) return void incoming.socket.destroy();
    const headers = Object.fromEntries(Object.entries(incoming.headers).map(([k, v]) => [k, String(v)]));
    const path = incoming.url!.split("?")[0];
    const entry = { path, method: incoming.method!, status: 0, headers };
    log.push(entry);
    try {
      const parts: Buffer[] = [];
      for await (const part of incoming) parts.push(part as Buffer);
      const other = instead.get(path);
      instead.delete(path);
      const request = new Request(site + incoming.url, { method: incoming.method, headers, ...(parts.length ? { body: Buffer.concat(parts) } : {}) });
      const answer = other ? new Response(other.body ?? "", other) : await fetchApp(request);
      entry.status = answer.status;
      out.writeHead(answer.status, Object.fromEntries(answer.headers));
      if (answer.body) for await (const part of answer.body) out.write(part);
      out.end();
    } catch (e) {
      console.error("stand-in site", path, e);
      entry.status = 500;
      out.writeHead(500).end("{}");
    }
  });
}

/** `built`: the site as `npm run build` made it, in a process of its own. */
export async function start(built = false) {
  const at = new Date().toISOString();
  const neon = http.createServer((request, response) => {
    const person = Object.values(people).find(({ id }) => request.headers.cookie?.includes(cookie(id)));
    const session = person && { user: { ...person, emailVerified: true, createdAt: at, updatedAt: at }, session: { id: "s", userId: person.id, token: "t", createdAt: at, updatedAt: at, expiresAt: "2099-01-01T00:00:00.000Z" } };
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(request.url!.includes("get-session") ? (session ?? null) : {}));
  });
  const [auth, storage] = [await listen(neon), await listen(aws.server)];
  const server = http.createServer();
  const port = await listen(server);
  const site = "http://127.0.0.1:" + port;
  const env = {
    ...{ APP_ORIGIN: site, CHAT_URL: site + "/chat", NEON_AUTH_URL: `http://127.0.0.1:${auth}/neondb/auth`, AI_SECRET: randomBytes(32).toString("hex") },
    ALLOWED_ACCOUNTS: Object.values(people).map(({ id, email }) => sha256(email) + ":" + accountOf(id)).join(","),
    // What it is asked for goes to the stand-ins, and to nobody else.
    ...awsEnv("http://127.0.0.1:" + storage),
  };
  // What the person's shell has set is never used.
  for (const name of Object.keys(process.env)) if (/^(ANTHROPIC_|OPENAI_|OPENROUTER_|ELEVENLABS_|AWS_|NEON_|SITE_|LOCAL_|DESKTOP_|LEARNBETTER_|INTERACTIVE_|AI_|WORKER_|SOUNDS_|SPEECH_|CHAT_ONLY$)/.test(name)) delete process.env[name];
  if (built) {
    // The site as it is deployed, on this computer. Its Claude can't be played, and nothing here asks it.
    await new Promise((done) => server.close(done));
    const child = spawn(process.execPath, [join(root, ".next/standalone/server.js")], { env: { ...process.env, ...noServices, ...env, NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: String(port) }, stdio: ["ignore", "ignore", "inherit"] });
    process.once("exit", () => child.kill());
    await whenReady(site, child);
  } else await scripted(server, site, env);

  /** As the person's browser asks, signed in to the site itself. */
  async function browser(who: Who, path: string, body: unknown = {}) {
    const answer = await fetch(site + path, { method: "POST", headers: { origin: site, cookie: cookie(who), "content-type": "application/json", "x-slate-account": accountOf(who) }, body: JSON.stringify(body) });
    const text = await answer.text();
    return { status: answer.status, type: answer.headers.get("content-type"), text, json: (() => { try { return JSON.parse(text); } catch {} })() };
  }
  const asks = {
    where: () => ({ site, storage: "http://127.0.0.1:" + storage, accounts: { ada: accountOf("ada"), ben: accountOf("ben") } }),
    browser,
    /** A chat in the browser: a turn with one of the site's models. */
    async say(who: Who, turn: object) {
      const { json } = await browser(who, "/v2/ai");
      return (await fetch(json.url, { method: "POST", headers: { origin: site, authorization: "Bearer " + json.token }, body: JSON.stringify(turn) })).text();
    },
    /** The person signs in at the address the app opened and clicks Connect: where the browser goes then. */
    async approve(who: Who, address: string) {
      const asked = ConnectRequest.parse(Object.fromEntries(new URL(address).searchParams));
      const { status, json } = await browser(who, "/auth/desktop/connect", asked);
      if (status !== 200) throw Error("Connect answered " + status);
      return connectedUrl(asked, json.code);
    },
    objects: () => Object.fromEntries([...s3.objects].map(([key, { body }]) => [key, body.toString("utf8").slice(0, 100_000)])),
    indexes: () => Object.fromEntries([...vectors.indexes].map(([name, { vectors }]) => [name, vectors.size])),
    jobs: () => jobs,
    log: () => log,
    asked: () => aws.asked,
    forget: () => void ((log = []), (aws.asked.length = 0)),
    /** Everything as on the first day. */
    empty: () => (s3.objects.clear(), vectors.indexes.clear(), instead.clear(), (jobs.length = 0), aws.lasts(900), (slow = 0), (away = false), asks.role(true), void ((log = []), (aws.asked.length = 0))),
    /** How long credentials hold from now on (seconds). */
    lasts: (seconds: number) => aws.lasts(seconds),
    /** Those that are out hold no longer. */
    expire: () => aws.end(),
    slow: (ms: number) => void (slow = ms),
    away: (is: boolean) => void (away = is),
    /** Whether the site has the role that gives credentials, as it does once it is deployed. */
    role: (has: boolean) => void (has ? Object.assign(process.env, { DESKTOP_ROLE_ARN: env.DESKTOP_ROLE_ARN }) : delete process.env.DESKTOP_ROLE_ARN),
    instead: (path: string, answer: { status: number; headers?: Record<string, string>; body?: string }) => void instead.set(path, answer),
  };
  return asks as Record<string, (...given: any[]) => unknown>;
}
