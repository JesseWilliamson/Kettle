// The site on one's own computer (`npm run local`, or `npm run dev:account` while
// working on it): the real server code over in-memory S3
// and S3 Vectors, saved to cloud/.dev-data/ between runs. No AWS, no sign-in.
// A second server needs its own PORT and LEARNBETTER_DEV_DATA folder. No other build
// has this file; see LOCAL_SITE in next.config.ts and own-computer.ts.
//
// With LOCAL_CLAUDE=1 (`npm run dev:claude`) the `claude` command answers, on the
// plan it is signed in with; see local-claude.ts. Use this for trials. Otherwise
// Claude is real when the Anthropic SDK finds credentials (ANTHROPIC_API_KEY or
// `ant auth login`), otherwise, or with FAKE_AI=1, a stand-in explains how to
// connect it. Interactive pages open from a second port on 127.0.0.1, another
// site to a browser than localhost: INTERACTIVE_PORT, or the one after PORT.
// Extraction runs in this process instead of a worker Lambda.
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { deserialize, serialize } from "node:v8";
import Anthropic from "@anthropic-ai/sdk";
import { fakeS3, fakeSign, fakeVectors, storageRequest } from "./fakes";
import { sha256, type Account } from "./auth";
import type { Clients, Storage } from "./clients";
import { mermaids, sketches } from "@/lib/sketch/examples";
import { EMBED_HTML, EMBED_PATH, embedHeaders } from "./interactive/embed";
import { only } from "./desktop/only";
import { LOADER_HTML, LOADER_PATH, loaderHeaders } from "./interactive/loader";
import { localClaude, signedInWithPlan } from "./local-claude";
import { useClients, type Services } from "./services";
import { hold, onlyHere } from "./own-computer";
import { localSounds } from "./sounds-local";
import { work } from "./worker";

type Bucket = ReturnType<typeof fakeS3>;
type Vectors = ReturnType<typeof fakeVectors>;
/** The data on this computer. `s3`: the same as `bucket`, for writing through. `who`: the account of the site that the desktop app is signed in to meanwhile. */
type Dev = { bucket: Bucket; vectors: Vectors; s3: Storage; save: (now?: boolean) => void; who?: Account };
// Survives hot reloads: the data is only read from disk once.
const held = globalThis as { learnbetterDev?: Dev };

function claude() {
  const local = process.env.LOCAL_CLAUDE === "1";
  let connected: Clients["ai"] | undefined;
  /** Looks for credentials until it finds some, so signing in needs no restart. */
  async function connect() {
    if (connected || process.env.FAKE_AI === "1") return;
    // Never falls through to billed credentials.
    if (local) {
      if (!(await signedInWithPlan())) return;
      connected = localClaude();
      console.log("Claude: connected through your local `claude` command (your plan's usage, no API billing).");
      return;
    }
    try {
      const client = new Anthropic();
      await client.models.list({ limit: 1 }, { maxRetries: 0, timeout: 5000 });
      connected = client as unknown as Clients["ai"];
      console.log("Claude: connected with your local Anthropic credentials (API usage is billed).");
    } catch {}
  }
  const offline = standIn();
  const messages = new Proxy({} as Anthropic["beta"]["messages"], {
    get: (_, name: "stream") => {
      const target = (connected || offline).beta.messages;
      // Each turn started offline looks again before the next one.
      if (!connected) void connect();
      return target[name].bind(target);
    },
  });
  return { ai: { beta: { messages } } as Clients["ai"], connect, isConnected: () => !!connected };
}

/** "Show me a sketch" gives one of a triangle; "steps", "lanes" and others in lib/sketch/examples.ts by their names. */
function sketch(content: string | any[]): { text: string } | { name: string; input: object } | undefined {
  const blocks = typeof content === "string" ? [{ type: "text", text: content }] : content || [];
  const result = blocks.find((b) => b.type === "tool_result")?.content;
  const place = typeof result === "string" && /"place":"(\[\[s_\w+\]\])"/.exec(result)?.[1];
  if (place) return { text: `Here is what we know.\n\n${place}\n\nWhat would you work out first?` };
  const said = blocks.map((b) => b.text ?? "").join("\n");
  if (!/\bsketch\b/i.test(said) || result) return;
  const mermaid = Object.keys(mermaids).find((name) => said.includes(name)) as keyof typeof mermaids | undefined;
  if (mermaid) return { name: "draw_mermaid", input: mermaids[mermaid] };
  const name = Object.keys(sketches).find((name) => said.includes(name)) as keyof typeof sketches | undefined;
  return { name: "draw_sketch", input: sketches[name ?? "triangle"] };
}

/** "Look up …" looks nothing up, but goes the whole way with a sample. */
function lookup({ messages, tools }: { messages: any[]; tools?: any[] }): Record<string, any>[] | undefined {
  const last = messages.at(-1)?.content;
  const blocks = typeof last === "string" ? [{ type: "text", text: last }] : last || [];
  if (tools?.some((t) => t.name === "submit_brief"))
    return [
      { type: "server_tool_use", id: "srvtoolu_dev", name: "web_search", input: { query: "largest known prime" } },
      { type: "web_search_tool_result", tool_use_id: "srvtoolu_dev", content: samplePages },
      { name: "submit_brief", input: { found: true, answer: "A sample, not looked up: 2^136,279,841 − 1.", sources: samplePages.map((p) => p.url) } },
    ];
  const result = blocks.find((b: any) => b.type === "tool_result")?.content;
  const ids = typeof result === "string" ? [...result.matchAll(/"id":"(w_\w+)"/g)].map((m) => `[[${m[1]}]]`) : [];
  if (ids.length) return [{ type: "text", text: `The largest prime anyone knows is $2^{136{,}279{,}841} - 1$ ${ids[0]}. It has 41,024,320 digits ${ids.slice(1).join(" ")}.` }];
  if (!result && blocks.some((b: any) => /\blook\b.*\bup\b/i.test(b.text ?? ""))) return [{ name: "look_up", input: { say: "Let me look that up.", question: "What is the largest known prime number in 2026?" } }];
}
const samplePages = [
  { type: "web_search_result", title: "Largest known prime number", url: "https://en.wikipedia.org/wiki/Largest_known_prime_number" },
  { type: "web_search_result", title: "The Largest Known Primes: A Summary", url: "https://t5k.org/largest.html" },
];

function standIn(): Clients["ai"] {
  const reply =
    "Claude isn't connected in local dev. Sign in with `ant auth login` and send your message again. Or set ANTHROPIC_API_KEY and restart `npm run dev:account`.";
  // A message containing "quiz" gets a sample question, so the question card
  // can be tried without Claude; an answer gets the text the model would see.
  const quiz = {
    message: "A sample question (Claude isn't connected in local dev).",
    question: "Which of these numbers is prime?",
    options: ["$4$", "$7$", "$9$"],
    correct: 1,
    explanation: "Local dev sample question.",
    confidence: true,
  };
  const usage = { input_tokens: 0, output_tokens: 0 };
  const say = (text: string) => ({ stop_reason: "end_turn", usage, content: [{ type: "text", text }] });
  const ask = () => ({ stop_reason: "tool_use", usage, content: [{ type: "tool_use", id: "toolu_dev" + Date.now(), name: "ask_multiple_choice", input: quiz }] });
  function respond(params: { messages: any[] }) {
    const { messages } = params;
    // A review. What the teacher is told with it would set off the others.
    if (messages.length === 1 && JSON.stringify(messages[0].content).includes("open the lesson")) return ask();
    const looked = lookup(params);
    if (looked)
      return { stop_reason: looked.some((b) => !b.type) ? "tool_use" : "end_turn", usage, content: looked.map((b) => (b.type ? b : { type: "tool_use", id: "toolu_dev" + randomBytes(6).toString("hex"), ...b })) };
    const last = messages.at(-1)?.content;
    const drawn = sketch(last);
    if (drawn) return "text" in drawn ? say(drawn.text) : { stop_reason: "tool_use", usage, content: [{ type: "tool_use", id: "toolu_dev" + randomBytes(6).toString("hex"), ...drawn }] };
    const blocks = typeof last === "string" ? [{ type: "text", text: last }] : last || [];
    const result = blocks[0]?.type === "tool_result" ? blocks[0] : null;
    const text = blocks.filter((b: any) => b.type === "text").at(-1)?.text || "";
    if (result && (blocks.length <= 2 || blocks.some((b: any) => b.type === "image"))) return say("Local dev received your answer:\n\n" + result.content);
    if (/quiz/i.test(text)) return ask();
    return say(reply);
  }
  const stream = (params: { messages: any[] }) => {
    const listeners: ((text: string) => void)[] = [];
    const watching: ((event: object) => void)[] = [];
    const message: any = respond(params);
    return {
      on(event: string, listener: (what: any) => void) {
        if (event === "text") listeners.push(listener);
        if (event === "streamEvent") watching.push(listener);
        return this;
      },
      async finalMessage() {
        // Long enough to see that it is being looked up.
        if (message.content.some((b: any) => b.name === "submit_brief")) await new Promise((r) => setTimeout(r, 4000));
        // What is read while it is being written comes in pieces, as from Claude.
        if (watching.length)
          for (const block of message.content.filter((b: any) => b.type === "tool_use")) {
            const tell = (event: object) => watching.forEach((l) => l(event));
            await new Promise((r) => setTimeout(r, 900));
            tell({ type: "content_block_start", content_block: { ...block, input: {} } });
            for (const partial_json of JSON.stringify(block.input).match(/[\s\S]{1,24}/g)!) {
              tell({ type: "content_block_delta", delta: { type: "input_json_delta", partial_json } });
              await new Promise((r) => setTimeout(r, 25));
            }
          }
        for (const b of message.content) if (b.type === "text") listeners.forEach((l) => l(b.text));
        return message;
      },
    };
  };
  return { beta: { messages: { stream } } } as unknown as Clients["ai"];
}

/** Serves the page interactive pages open in. Without its port there are none. */
async function interactivePages(app: string) {
  const port = Number(process.env.INTERACTIVE_PORT || Number(process.env.PORT || 3000) + 1);
  const server = createServer((request, response) => {
    if (request.url === EMBED_PATH) return response.writeHead(200, embedHeaders(app)).end(EMBED_HTML);
    if (request.url !== LOADER_PATH) return response.writeHead(404).end();
    response.writeHead(200, loaderHeaders(app)).end(LOADER_HTML);
  });
  try {
    await new Promise<void>((ready, fail) => server.once("error", fail).listen(port, "127.0.0.1", ready));
    server.unref();
    process.env.INTERACTIVE_URL = `http://127.0.0.1:${port}${LOADER_PATH}`;
  } catch (e: any) {
    delete process.env.INTERACTIVE_URL;
    console.log(`Interactive pages: off, port ${port} can't be used (${e.code}). Set INTERACTIVE_PORT to another.`);
  }
}
/** The verifier's browser is the one the tests use, unpacked when first needed.
    A computer busy with other work needs longer than the usual limit. */
const verifyPage: Clients["verify"] = async (html, checks, signal) => {
  const [{ verify }, { default: chromium }] = await Promise.all([import("./interactive/verify/verify"), import("@sparticuz/chromium")]);
  return verify(html, checks, { executablePath: await chromium.executablePath(), signal, timeoutMs: 100_000 });
};

/** Where local dev keeps everything. */
export const dataFolder = () => resolve(/*turbopackIgnore: true*/ process.env.LEARNBETTER_DEV_DATA || "cloud/.dev-data");

/** Everything here, for an export (desktop/archive.ts). */
export const everything = () => held.learnbetterDev!;
/** The account that the data on this computer belongs to. */
export const HERE = sha256("fillament-dev");

/** Services whose work in the background runs in this process, one job after
    another, as the worker function would take them. */
export function useClientsHere(clients: Omit<Partial<Clients>, "enqueue">, before: () => Promise<unknown> = async () => {}): Services {
  let jobs: Promise<unknown> = Promise.resolve();
  const its: Services = useClients({
    ...clients,
    enqueue: async (account, job, extra = {}) => {
      jobs = jobs
        .then(before)
        .then(() => work(its, { account, job, ...extra }))
        .catch((e) => console.error("worker", e));
    },
  });
  return its;
}
/** `desktop`: the app of its own (lib/server/desktop/start.ts) brings the models. */
export async function startDev(desktop?: Pick<Clients, "ai" | "chat" | "unpaid" | "searches" | "sounds">) {
  if (held.learnbetterDev) return;
  const folder = dataFolder();
  let release: () => void;
  try {
    onlyHere();
    release = hold(folder, process.env.NODE_ENV !== "development");
  } catch (e: any) {
    console.error(e.message);
    process.exit(1);
  }
  const origin = "http://localhost:" + (process.env.PORT || 3000);
  Object.assign(process.env, {
    VAULT_BUCKET: "kettle-dev",
    VECTOR_BUCKET: "kettle-test-vectors",
    AWS_REGION: "ap-southeast-2",
    AWS_ACCESS_KEY_ID: "dev",
    AWS_SECRET_ACCESS_KEY: "dev",
    AWS_EC2_METADATA_DISABLED: "true",
    AI_SECRET: randomBytes(32).toString("hex"),
    ALLOWED_ACCOUNTS: sha256("dev@localhost") + ":" + HERE,
    APP_ORIGIN: origin,
    CHAT_URL: origin + "/chat",
  });

  await interactivePages(origin);

  // A model of one's own for judging speech (cloud/SPEECH.md). The desktop app has what the site has.
  if (!desktop) process.env.SPEECH_FILES ||= join(folder, "speech");
  const file = join(folder, "state.bin");
  const bucket = fakeS3();
  const vectors = fakeVectors();
  if (existsSync(file)) {
    const saved = deserialize(readFileSync(file));
    for (const [key, value] of saved.objects) bucket.objects.set(key, value);
    for (const [key, value] of saved.indexes) vectors.indexes.set(key, value);
  }
  // Every write goes through send(), so that is where a save is due.
  let dirty = false;
  const watched = <T extends { send: (command: any) => Promise<any> }>(client: T): T => ({
    ...client,
    send: (command: any) => {
      if (!/^(Get|Head|Query|List)/.test(command.constructor.name)) dirty = true;
      return client.send(command);
    },
  });
  const save = (now = false) => {
    if (!dirty && !now) return;
    dirty = false;
    mkdirSync(folder, { recursive: true });
    const temp = join(folder, "state.tmp");
    writeFileSync(temp, serialize({ objects: bucket.objects, indexes: vectors.indexes }));
    renameSync(temp, file);
  };
  // The desktop app may be signed in to an account meanwhile, whose data never ends up here.
  const kept = <T extends { send: (command: any) => Promise<any> }>(client: T): T => (desktop ? only(watched(client), HERE) : watched(client));
  const s3 = kept(bucket) as unknown as Storage;
  held.learnbetterDev = { bucket, vectors, s3, save };
  setInterval(() => save(), 1000).unref();
  process.on("exit", () => {
    save();
    release();
  });

  const { ai, connect, isConnected } = desktop ? { ai: desktop.ai, connect: async () => {}, isConnected: () => true } : claude();
  const its = useClientsHere({ s3, vectors: kept(vectors) as any, sign: fakeSign(origin + "/s3"), ...(desktop ?? { ai, verify: verifyPage, sounds: localSounds }) }, connect);
  await connect();
  if (!isConnected())
    console.log(
      process.env.LOCAL_CLAUDE === "1"
        ? "Claude: not connected. Run `claude` and sign in to your plan with /login."
        : "Claude: not connected. Run `ant auth login`, or set ANTHROPIC_API_KEY and restart.",
    );
  return its;
}

/** Signed storage URLs point here in local dev. */
export async function devStorage(request: Request) {
  const url = new URL(request.url);
  url.pathname = url.pathname.slice("/s3".length);
  const r = storageRequest(
    held.learnbetterDev!.bucket,
    request.method,
    url,
    Object.fromEntries(request.headers),
    Buffer.from(await request.arrayBuffer()),
  );
  return new Response(r.body ? new Uint8Array(r.body) : null, { status: r.status });
}
