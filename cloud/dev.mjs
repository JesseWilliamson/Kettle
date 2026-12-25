// Local dev server for the account site: the real server code over in-memory
// S3 and S3 Vectors, saved to .dev-data/ between runs. No AWS, no sign-in. A
// second server needs its own PORT and FILLAMENT_DEV_DATA folder.
//
//   npm run dev:account        then open http://localhost:8787
//
// The web app rebuilds on save (vite build --watch, lazy/build.mjs --watch); reload the page to see it.
// Server code reloads automatically (node --watch). Claude is real when the
// Anthropic SDK finds credentials (ANTHROPIC_API_KEY or `ant auth login`),
// otherwise a stand-in explains how to connect it. Extraction of imported
// sources and chats runs in this process instead of a worker Lambda.
import { createServer } from "node:http";
import { once } from "node:events";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from "node:fs";
import { serialize, deserialize } from "node:v8";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { allowLibraries, lazyFiles } from "./lazy.mjs";
import { fakeS3, fakeVectors, fakeSign, storageRequest } from "./fakes.mjs";

// Parent: rebuild the web app on save and run the server under node --watch,
// which restarts it when server code changes.
if (!process.env.FILLAMENT_DEV_CHILD) {
  const root = new URL("..", import.meta.url);
  const kids = [
    spawn("npx", ["vite", "build", "--watch", "--logLevel", "warn"], { cwd: root, stdio: "inherit" }),
    spawn(process.execPath, ["lazy/build.mjs", "--watch"], { cwd: root, stdio: "inherit" }),
    spawn(process.execPath, ["--watch", "dev.mjs"], {
      cwd: new URL(".", import.meta.url),
      stdio: "inherit",
      env: { ...process.env, FILLAMENT_DEV_CHILD: "1" },
    }),
  ];
  const stop = () => {
    kids.forEach((k) => k.kill());
    process.exit();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  await new Promise(() => {});
}

const port = Number(process.env.PORT || 8787);
const origin = "http://localhost:" + port;
const sha = (s) => createHash("sha256").update(s).digest("hex");
const account = sha("fillament-dev");
Object.assign(process.env, {
  VAULT_BUCKET: "kettle-dev",
  VECTOR_BUCKET: "kettle-test-vectors",
  AWS_REGION: "ap-southeast-2",
  AWS_ACCESS_KEY_ID: "dev",
  AWS_SECRET_ACCESS_KEY: "dev",
  AWS_EC2_METADATA_DISABLED: "true",
  AI_SECRET: randomBytes(32).toString("hex"),
  ALLOWED_ACCOUNTS: sha("dev@localhost") + ":" + account,
  APP_ORIGIN: origin,
  CHAT_URL: origin + "/chat",
});

// Data survives restarts in state.bin, in .dev-data/ or FILLAMENT_DEV_DATA.
const dataDir = process.env.FILLAMENT_DEV_DATA
  ? pathToFileURL(resolve(process.env.FILLAMENT_DEV_DATA) + "/")
  : new URL("./.dev-data/", import.meta.url);
const stateFile = new URL("state.bin", dataDir);
const bucket = fakeS3();
const vectors = fakeVectors();
if (existsSync(stateFile)) {
  const saved = deserialize(readFileSync(stateFile));
  for (const [k, v] of saved.objects) bucket.objects.set(k, v);
  for (const [k, v] of saved.indexes) vectors.indexes.set(k, v);
}
let dirty = false;
setInterval(() => {
  if (!dirty) return;
  dirty = false;
  mkdirSync(dataDir, { recursive: true });
  const temp = new URL("state.tmp", dataDir);
  writeFileSync(temp, serialize({ objects: bucket.objects, indexes: vectors.indexes }));
  renameSync(temp, stateFile);
}, 1000).unref();

// Claude: the SDK's own credential lookup, or a stand-in. Until it connects,
// each chat turn and job looks again, so signing in needs no restart.
let connected = null;
async function connect() {
  if (connected || process.env.FAKE_AI === "1") return;
  try {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const client = new Anthropic();
    await client.models.list({ limit: 1 }, { maxRetries: 0, timeout: 5000 });
    connected = client;
    console.log("Claude: connected with your local Anthropic credentials (API usage is billed).");
  } catch {}
}
function standIn() {
  const reply =
    "Claude isn't connected in local dev. Sign in with `ant auth login` and send your message again. Or set ANTHROPIC_API_KEY and restart `npm run dev:account`.";
  // A message containing "quiz" gets a sample question, so the question card
  // can be tried without Claude; an answer gets the text the model would see.
  const demo = {
    message: "A sample question (Claude isn't connected in local dev).",
    question: "Which of these numbers is prime?",
    options: ["$4$", "$7$", "$9$"],
    correct: 1,
    explanation: "Local dev sample question.",
    confidence: true,
  };
  const usage = { input_tokens: 0, output_tokens: 0 };
  function respond(messages) {
    const last = messages.at(-1)?.content;
    const blocks = typeof last === "string" ? [{ type: "text", text: last }] : last || [];
    const result = blocks[0]?.type === "tool_result" ? blocks[0] : null;
    const text = blocks.filter((b) => b.type === "text").at(-1)?.text || "";
    if (result && blocks.length <= 2)
      return { stop_reason: "end_turn", usage, content: [{ type: "text", text: "Local dev received your answer:\n\n" + result.content }] };
    if (/quiz/i.test(text))
      return {
        stop_reason: "tool_use",
        usage,
        content: [
          { type: "tool_use", id: "toolu_dev" + Date.now(), name: "ask_multiple_choice", input: demo },
        ],
      };
    return { stop_reason: "end_turn", usage, content: [{ type: "text", text: reply }] };
  }
  return {
    beta: {
      messages: {
        stream(params) {
          const listeners = [];
          const message = respond(params.messages);
          return {
            on(event, fn) {
              if (event === "text") listeners.push(fn);
              return this;
            },
            async finalMessage() {
              for (const b of message.content) if (b.type === "text") listeners.forEach((fn) => fn(b.text));
              return message;
            },
          };
        },
      },
    },
  };
}

// The handler reads its page files from the working directory at startup,
// as in Lambda. Dev serves the page itself, so placeholders are enough.
const www = new URL("www/", dataDir);
mkdirSync(www, { recursive: true });
for (const f of ["client.html", "login.html"]) writeFileSync(new URL(f, www), "<!doctype html><html><head></head><body></body></html>");
writeFileSync(new URL("notes-sw.js", www), readFileSync(new URL("notes-sw.js", import.meta.url)));
const here = process.cwd();
process.chdir(fileURLToPath(www));
const { useClients, notesRequest, chatStream, worker } = await import(new URL("handler.mjs", import.meta.url).href);
process.chdir(here);
// Extraction jobs run in this process, one after another, instead of in the
// worker Lambda.
let jobs = Promise.resolve();
const enqueue = async (account, job, extra = {}) => {
  jobs = jobs
    .then(connect)
    .then(() => worker({ account, job, ...extra }))
    .catch((e) => console.error("worker", e))
    .finally(() => (dirty = true));
};
await connect();
if (!connected) console.log("Claude: not connected. Run `ant auth login`, or set ANTHROPIC_API_KEY and restart.");
const offline = standIn();
const ai = {
  get beta() {
    return (connected || offline).beta;
  },
};
useClients({ s3: bucket, vectors, sign: fakeSign(origin + "/s3"), ai, enqueue });

const page = () =>
  allowLibraries(readFileSync(new URL("../dist/index.html", import.meta.url), "utf8"), origin)
    .replace(/connect-src blob:[^;]*;/, "connect-src 'self' blob:;")
    .replace("worker-src blob:", "worker-src 'self' blob:")
    .replace(
      "<head>",
      '<head><meta name="slate-site" content="accounts"><meta name="fillament-ai" content="1">' +
        '<meta name="slate-account" content="' + account + '"><meta name="kettle-s3" content="' + origin + '">',
    );

const libraries = lazyFiles(fileURLToPath(new URL("../dist-lazy", import.meta.url)));
const keys = new Map();
const server = createServer(async (req, res) => {
  const url = new URL(req.url, origin);
  const path = url.pathname;
  const json = (status, body) => {
    res.writeHead(status, { "content-type": "application/json", "x-slate-sync": "1", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };
  const body = async () => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    return Buffer.concat(chunks);
  };
  try {
    if (req.method !== "GET" && req.method !== "HEAD") dirty = true;
    if (path === "/notes-sw.js") {
      res.setHeader("content-type", "text/javascript");
      return res.end(readFileSync(new URL("notes-sw.js", import.meta.url)));
    }
    if (path.startsWith("/lazy/")) {
      const file = libraries(path, req.headers);
      if (!file) return json(404, {});
      res.writeHead(200, file.headers);
      return res.end(file.body);
    }
    if (path.startsWith("/s3/")) {
      const target = new URL(url);
      target.pathname = path.slice(3);
      const r = storageRequest(bucket, req.method, target, req.headers, await body());
      res.writeHead(r.status, { "access-control-allow-origin": "*" });
      return res.end(r.body);
    }
    if (path === "/chat") {
      await connect();
      await chatStream(
        { requestContext: { http: { method: req.method } }, headers: req.headers, body: (await body()).toString() },
        null,
        (_out, meta) => {
          res.writeHead(meta.statusCode, meta.headers);
          return { write: (chunk) => res.write(chunk), end: () => res.end() };
        },
      );
      // The turn saved the chat while streaming.
      dirty = true;
      return;
    }
    if (path === "/") {
      res.writeHead(200, { "content-type": "text/html", "x-kettle-account": account, "cache-control": "no-store" });
      return res.end(page());
    }
    if (path === "/health") return json(200, { ok: true });
    if (path === "/v1/session") return json(200, { account, email: "dev@localhost", signedIn: true });
    if (req.headers.origin !== origin) return json(403, { error: "Open " + origin });
    if (path === "/v1/notes-key") {
      if (!keys.has(account)) keys.set(account, randomBytes(32).toString("base64url"));
      return json(200, { account, secret: keys.get(account) });
    }
    if (path === "/auth/logout") return json(200, { location: origin + "/" });
    // The app checks for a pre-v2 vault to migrate. Dev never has one.
    if (path === "/v1/vault") {
      const input = JSON.parse((await body()).toString() || "{}");
      return input.action === "check" ? json(200, { revision: 0 }) : json(404, {});
    }
    if (path.startsWith("/v2/")) {
      const r = await notesRequest(path, account, JSON.parse((await body()).toString() || "{}"));
      dirty = true;
      res.writeHead(r.statusCode, r.headers);
      return res.end(r.body);
    }
    return json(404, {});
  } catch (error) {
    console.error(error);
    if (!res.headersSent) json(500, { error: "Dev server error. See the terminal." });
    else res.end();
  }
});
server.listen(port, "127.0.0.1");
await once(server, "listening");

console.log("Fillament dev: " + origin);
