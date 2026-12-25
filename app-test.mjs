// End-to-end test of the account web app (ui/app) against a mock of every
// route in cloud/GRAPH.md, including the NDJSON chat stream.
//
//   npm run build && node app-test.mjs
//   SHOTS=/some/folder node app-test.mjs     also saves screenshots
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import http from "node:http";
import { join } from "node:path";
import chromiumBin from "@sparticuz/chromium";
import { chromium } from "playwright-core";

const account = "ab".repeat(32);
const shots = process.env.SHOTS || "";
if (shots) mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (t = Date.now()) => new Date(t).toISOString();
const sourceId = (path) => "src_" + createHash("sha256").update(path).digest("hex").slice(0, 16);

// The page, served like the account site serves it -----------------------------
let html = readFileSync(new URL("./dist/index.html", import.meta.url), "utf8");
if (!html.includes("fa-app")) throw Error("dist/index.html isn't the new app. Run npm run build first.");
html = html
  .replace(
    "<head>",
    `<head><meta name="slate-site" content="accounts"><meta name="fillament-ai" content="1"><meta name="slate-account" content="${account}">`,
  )
  .replace(/connect-src blob:[^;]*;/, "connect-src 'self' blob:;")
  .replace("worker-src blob:", "worker-src 'self' blob:");
const server = http.createServer((req, res) => {
  if (req.method === "GET" && new URL(req.url, "http://x").pathname === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(html);
  }
  res.writeHead(404, { "Content-Type": "application/json" }).end('{"error":"Not mocked."}');
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = "http://127.0.0.1:" + server.address().port;

// A mock account: chats, a small graph about primes, one source ---------------
function seed({ empty = false } = {}) {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const yesterday = iso(midnight.getTime() - 12 * 3600e3);
  const older = iso(Date.now() - 12 * 86400e3);
  const primes = sourceId("Maths/Primes.md");
  const S = { source: "src:" + primes };
  const C = { source: "chat:c_PrimeSeed001", messageId: "m_seed2" };
  const node = (id, name, statement, provenance, aliases = []) => ({ id, name, statement, aliases, createdAt: older, provenance });
  const chain = (id, premises, conclusion) => ({ id, premises, conclusion, createdAt: older, provenance: [S] });
  return {
    nodes: empty
      ? []
      : [
          node("n_InfPrimes001", "Infinitely many primes", "There are infinitely many prime numbers.", [S, C], ["Euclid’s theorem", "No largest prime"]),
          node("n_FiniteList01", "Finite list assumption", "Suppose the primes form a finite list p₁, …, pₙ.", [S]),
          node("n_ProductOne01", "Product plus one", "N = p₁ × … × pₙ + 1 leaves remainder 1 when divided by each listed prime.", [S]),
          node("n_PrimeFactor1", "Every number has a prime factor", "Every integer greater than 1 has at least one prime factor.", [S, C]),
          node("n_NewPrime0001", "An unlisted prime exists", "Some prime factor of N is missing from the list.", [S]),
          node("n_TwinPrimes01", "Twin primes", "Twin primes are pairs of primes that differ by 2, such as 11 and 13.", [C]),
        ],
    chains: empty
      ? []
      : [
          chain("arg_ProductOne01", ["n_FiniteList01"], "n_ProductOne01"),
          chain("arg_NewPrime0001", ["n_PrimeFactor1", "n_ProductOne01"], "n_NewPrime0001"),
          chain("arg_Infinite0001", ["n_FiniteList01", "n_NewPrime0001"], "n_InfPrimes001"),
        ],
    sources: empty
      ? []
      : [
          {
            id: primes,
            name: "Primes.md",
            path: "Maths/Primes.md",
            chars: 1840,
            importedAt: older,
            status: "done",
            stats: { propositions: 5, chains: 3, linked: 0 },
          },
        ],
    jobs: [],
    chats: empty
      ? []
      : [
          {
            id: "c_PrimeSeed001",
            title: "Prime numbers",
            createdAt: yesterday,
            updatedAt: yesterday,
            messages: [
              { id: "m_seed1", role: "user", text: "What makes a number prime?", at: yesterday },
              {
                id: "m_seed2",
                role: "assistant",
                text: "A prime has exactly two divisors: 1 and itself. [[n_PrimeFactor1]], and there is no largest prime: [[n_InfPrimes001]].",
                at: yesterday,
                steps: [{ tool: "search_graph", label: "Searched your graph", detail: "prime" }],
                usd: 0.004,
              },
            ],
          },
          {
            id: "c_GraphTheory1",
            title: "Graph theory basics",
            createdAt: older,
            updatedAt: older,
            messages: [
              { id: "m_old1", role: "user", text: "What is a graph?", at: older },
              { id: "m_old2", role: "assistant", text: "A set of vertices joined by edges.", at: older },
            ],
          },
        ],
    usd: 1.23,
    seq: 0,
    log: [],
    turns: [],
    imports: [],
    deletes: [],
    inflight: 0,
    maxInflight: 0,
    graphCalls: 0,
    failed: false,
    fail: {},
  };
}

const usage = (db) => ({
  month: iso().slice(0, 7),
  ai: {
    usd: db.usd,
    budgetUsd: 5,
    today: db.turns.length,
    dailyTurns: 200,
    turns: 30 + db.turns.length,
    tokens: { input: 120000, output: 30000, cacheRead: 0, cacheWrite: 0 },
  },
  mcp: { today: 0, daily: 1000, month: 4 },
  storage: { bytes: 2.5e6, limitBytes: 1e9, files: 3, fileLimit: 10000 },
  agents: { count: 0, limit: 5 },
});
const summary = (c) => ({ id: c.id, title: c.title, createdAt: c.createdAt, updatedAt: c.updatedAt, messages: c.messages.length });
const detail = (db, id) => {
  const node = db.nodes.find((n) => n.id === id);
  return node && {
    node,
    supports: db.chains.filter((c) => c.premises.includes(id)),
    supportedBy: db.chains.filter((c) => c.conclusion === id),
  };
};
// Extraction moves one step on each /v2/graph call: queued, running, done.
function advance(db) {
  for (const job of db.jobs) {
    if (job.state === "done" || job.state === "failed") continue;
    const source = db.sources.find((s) => s.id === job.target);
    job.updatedAt = iso();
    if (job.state === "queued") {
      job.state = "running";
      if (source) source.status = "extracting";
      continue;
    }
    job.state = "done";
    if (!source) continue;
    const text = db.imports.find((i) => sourceId(i.path) === source.id)?.text || "";
    const lines = text.split("\n").filter((l) => /^[-A-Za-z]/.test(l)).slice(0, 3);
    const ids = lines.map((_, i) => "n_" + (source.name.replace(/\W/g, "") + "Fact" + i).padEnd(12, "0").slice(0, 12));
    lines.forEach((line, i) =>
      db.nodes.push({
        id: ids[i],
        name: source.name.split(".")[0] + " fact " + (i + 1),
        statement: line.replace(/^-\s*/, ""),
        aliases: [],
        createdAt: iso(),
        provenance: [{ source: "src:" + source.id }],
      }),
    );
    const chains = ids.slice(1).map((id, i) => ({
      id: "arg_" + id.slice(2),
      premises: [ids[i]],
      conclusion: id,
      createdAt: iso(),
      provenance: [{ source: "src:" + source.id }],
    }));
    db.chains.push(...chains);
    source.status = "done";
    source.stats = { propositions: ids.length, chains: chains.length, linked: 0 };
  }
}
function removeSource(db, id) {
  const origin = "src:" + id;
  db.sources = db.sources.filter((s) => s.id !== id);
  for (const item of [...db.nodes, ...db.chains]) item.provenance = item.provenance.filter((p) => p.source !== origin);
  db.nodes = db.nodes.filter((n) => n.provenance.length);
  const kept = new Set(db.nodes.map((n) => n.id));
  db.chains = db.chains.filter((c) => c.provenance.length && kept.has(c.conclusion) && c.premises.every((p) => kept.has(p)));
}

const routes = {
  "/v2/chats": (db) => [200, { chats: db.chats.map(summary).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) }],
  "/v2/chats/get": (db, { id }) => {
    const chat = db.chats.find((c) => c.id === id);
    return chat ? [200, chat] : [404, { error: "No such chat." }];
  },
  "/v2/chats/rename": (db, { id, title }) => {
    const chat = db.chats.find((c) => c.id === id);
    if (!chat) return [404, { error: "No such chat." }];
    chat.title = title;
    return [200, { ok: true }];
  },
  "/v2/chats/delete": (db, { id }) => {
    if (!db.chats.some((c) => c.id === id)) return [404, { error: "No such chat." }];
    db.chats = db.chats.filter((c) => c.id !== id);
    return [200, { ok: true }];
  },
  "/v2/graph": (db) => {
    db.graphCalls++;
    advance(db);
    return [200, { nodes: db.nodes, chains: db.chains, sources: db.sources, jobs: db.jobs }];
  },
  "/v2/graph/node": (db, { id }) => {
    if (!/^n_[A-Za-z0-9]{12}$/.test(id)) return [400, { error: "id must be a proposition id." }];
    const d = detail(db, id);
    return d ? [200, d] : [404, { error: "No such proposition." }];
  },
  "/v2/graph/search": (db, { query, limit = 20 }) => {
    const q = String(query).toLowerCase();
    const nodes = db.nodes.filter((n) => [n.name, n.statement, ...n.aliases].some((t) => t.toLowerCase().includes(q)));
    return [200, { nodes: nodes.slice(0, limit) }];
  },
  "/v2/graph/import": async (db, { path, text }) => {
    db.inflight++;
    db.maxInflight = Math.max(db.maxInflight, db.inflight);
    await sleep(250);
    db.inflight--;
    db.imports.push({ path, text });
    const id = sourceId(path);
    db.sources = db.sources.filter((s) => s.id !== id);
    const source = { id, name: path.split("/").pop(), path, chars: text.length, importedAt: iso(), status: "queued" };
    db.sources.push(source);
    const job = { id: "job_" + ++db.seq, kind: "source", target: id, state: "queued", createdAt: iso(), updatedAt: iso() };
    db.jobs.push(job);
    return [200, { source, job }];
  },
  "/v2/graph/extract": (db, { chatId }) => {
    // Only answers can add to the graph.
    if (!db.chats.find((c) => c.id === chatId)?.messages.some((m) => m.answer)) return [200, { job: null }];
    const job = { id: "job_" + ++db.seq, kind: "chat", target: chatId, state: "queued", createdAt: iso(), updatedAt: iso() };
    db.jobs.push(job);
    return [200, { job }];
  },
  "/v2/graph/delete": (db, body) => {
    db.deletes.push(body);
    if (body.nodeId) {
      if (!db.nodes.some((n) => n.id === body.nodeId)) return [404, { error: "No such proposition." }];
      db.nodes = db.nodes.filter((n) => n.id !== body.nodeId);
      db.chains = db.chains.filter((c) => c.conclusion !== body.nodeId && !c.premises.includes(body.nodeId));
      return [200, { ok: true }];
    }
    if (!db.sources.some((s) => s.id === body.sourceId)) return [404, { error: "No such source." }];
    removeSource(db, body.sourceId);
    return [200, { ok: true }];
  },
  "/v2/usage": (db) => [200, usage(db)],
  "/v2/ai": () => [200, { url: origin + "/chat", token: "test-token", expires: Math.floor(Date.now() / 1000) + 3600 }],
  "/v2/agents": (db, { action, name, scope }) =>
    action === "create"
      ? [200, { agent: { id: "ag_1", name, scope, created: iso() }, token: "fa_test_token" }]
      : [200, { agents: [] }],
};

function reply(n) {
  return n === 1
    ? [
        "Euclid proved it by contradiction. Start from a [[n_FiniteList01]], multiply ",
        "the primes together and add one. That number has a prime factor that isn’t on the list, so [[n_InfPrimes001]].\n\n",
        "- The list can’t be complete\n- Repeating the argument never runs out\n\nIn symbols, $N = p_1 p_2 \\cdots p_n + 1$.",
      ]
    : [`Not directly. Reply ${n}: the new prime factors need not be the next prime after the list, but [[n_NewPrime0001]].`];
}
async function chatStream(route, db) {
  const req = route.request();
  const send = (status, events) =>
    route
      .fulfill({ status, contentType: "application/x-ndjson", body: events.map((e) => JSON.stringify(e)).join("\n") + "\n" })
      .catch(() => {});
  if (req.headers().authorization !== "Bearer test-token") return send(401, [{ type: "error", message: "Sign in again." }]);
  const input = req.postDataJSON();
  db.turns.push(input);
  if (input.answer) return answerStream(send, db, input);
  if (/slow/i.test(input.text)) await sleep(6000);
  let chat = input.chatId && db.chats.find((c) => c.id === input.chatId);
  if (input.chatId && !chat) return send(200, [{ type: "error", message: "This chat no longer exists. Start a new chat." }]);
  if (!chat) {
    const id = "c_" + ("Test" + ++db.seq).padEnd(12, "0");
    chat = { id, title: input.text.replace(/[?.!]+$/, "").slice(0, 60), createdAt: iso(), updatedAt: iso(), messages: [] };
    db.chats.push(chat);
  }
  chat.updatedAt = iso();
  chat.messages.push({ id: "m_u" + ++db.seq, role: "user", text: input.text, at: iso(), ...(input.attachments?.length ? { attachments: input.attachments } : {}) });
  const events = [{ type: "chat", id: chat.id, title: chat.title }];
  events.push({ type: "tool", name: "search_graph", label: "Searched your graph", detail: "primes" });
  if (/fail/i.test(input.text) && !db.failed) {
    db.failed = true;
    events.push({ type: "error", message: "Claude is busy right now. Try again in a moment." }, { type: "done", messageId: "m_a" + ++db.seq, usd: 0 });
    return send(200, events);
  }
  if (/quiz/i.test(input.text)) {
    const question = {
      id: "q_Prime" + String(++db.seq).padStart(7, "0"),
      kind: "choice",
      question: "Is $N = p_1 \\cdots p_n + 1$ always prime?",
      options: ["Yes, always", "No, but its prime factors are new", "Only when $n$ is even"],
      confidence: true,
    };
    const messageId = "m_a" + ++db.seq;
    chat.messages.push({ id: messageId, role: "assistant", text: "Quick check first.", at: iso(), usd: 0.01, question });
    return send(200, [events[0], { type: "text", text: "Quick check first." }, { type: "question", question }, { type: "done", messageId, usd: 0.01 }]);
  }
  const n = db.turns.filter((t) => !/slow|fail/i.test(t.text)).length + (db.failed ? 1 : 0);
  const parts = reply(n);
  for (const text of parts) events.push({ type: "text", text });
  const messageId = "m_a" + ++db.seq;
  events.push({ type: "done", messageId, usd: 0.02 });
  db.usd = Math.round((db.usd + 0.02) * 100) / 100;
  chat.messages.push({ id: messageId, role: "assistant", text: parts.join(""), at: iso(), usd: 0.02, steps: [{ tool: "search_graph", label: "Searched your graph", detail: "primes" }] });
  return send(200, events);
}

// An answer is stored before Claude replies, and only while its question is open.
function answerStream(send, db, { chatId, answer }) {
  const chat = db.chats.find((c) => c.id === chatId);
  if (chat?.messages.at(-1)?.question?.id !== answer.questionId)
    return send(400, [{ type: "error", message: "That question is no longer open." }]);
  const first = { type: "chat", id: chat.id, title: chat.title };
  const mode = db.answerMode;
  db.answerMode = undefined;
  if (mode === "limit")
    return send(200, [first, { type: "error", message: "The monthly AI budget is used up." }, { type: "done", messageId: null, usd: 0 }]);
  chat.messages.push({ id: "m_u" + ++db.seq, role: "user", text: "B · 80 % confident", at: iso(), answer });
  const messageId = "m_a" + ++db.seq;
  const error = mode === "fail" ? "Claude is busy right now. Try again in a moment." : undefined;
  const text = error ? "" : "Right, and your reason holds: N can be composite.";
  chat.messages.push({ id: messageId, role: "assistant", text, at: iso(), usd: 0.01, ...(error ? { error } : {}) });
  return send(200, [first, error ? { type: "error", message: error } : { type: "text", text }, { type: "done", messageId, usd: 0.01 }]);
}

async function mock(context, db) {
  await context.route(
    (url) => url.origin === origin && /^\/(v1|v2|auth|chat)\b/.test(url.pathname),
    async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      db.log.push(path);
      const json = (status, data) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) }).catch(() => {});
      if (path === "/chat") return chatStream(route, db);
      if (path === "/v1/session") return json(200, { account, email: "ada@example.com", signedIn: true });
      if (path === "/auth/logout") return json(200, { location: "https://example.com/" });
      if (req.headers()["x-slate-account"] !== account) return json(403, { error: "Wrong account." });
      if (db.fail[path]) return json(db.fail[path].status, { error: db.fail[path].error });
      const handler = routes[path];
      if (!handler) return json(404, { error: "No such route." });
      const [status, data] = await handler(db, req.postDataJSON() || {});
      return json(status, data);
    },
  );
}

// Harness ------------------------------------------------------------------
const browser = await chromium.launch({ executablePath: await chromiumBin.executablePath(), args: ["--no-sandbox"] });
const phoneSize = { width: 390, height: 844 };
const graphLink = /^Graph( [\d,]+ propositions?)?$/;
async function open({ phone = false, db = seed(), hash = "#/" } = {}) {
  const context = await browser.newContext(
    phone
      ? { viewport: phoneSize, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
      : { viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1 },
  );
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await mock(context, db);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(origin + "/" + hash);
  await page.locator(".fa-app").waitFor();
  return { page, db, errors, close: () => context.close() };
}
async function until(check, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    if (await check()) return;
    if (Date.now() > end) throw Error("Timed out waiting for " + check.toString().slice(0, 140));
    await sleep(60);
  }
}
const hashIs = (page, hash) => page.waitForFunction((h) => location.hash === h, hash);
async function shot(page, name) {
  if (!shots) return;
  await sleep(350);
  await page.screenshot({ path: join(shots, name + ".png") });
}
function clean(errors, allowed = []) {
  const real = errors.filter((e) => !allowed.some((a) => a.test(e)));
  assert.deepEqual(real, [], "errors in the page");
}
// The new app has no notes-era Memory, Study or command palette.
async function noLegacy(page) {
  const text = await page.evaluate(() =>
    [
      document.body.innerText,
      ...[...document.querySelectorAll("[aria-label],[title],[placeholder]")].flatMap((e) => [
        e.getAttribute("aria-label"),
        e.getAttribute("title"),
        e.getAttribute("placeholder"),
      ]),
    ].join("\n"),
  );
  const hit = /\b(memory|study|commands|command palette)\b/i.exec(text);
  assert.equal(hit, null, "found “" + hit?.[0] + "” on the page");
  for (const keys of ["Control+p", "Control+Shift+p", "Control+k", "Meta+p"]) await page.keyboard.press(keys);
  assert.equal(await page.locator('[role="dialog"],[role="alertdialog"]').count(), 0, "a shortcut opened a dialog");
}
async function noOverflow(page) {
  const wide = await page.evaluate(() => {
    const w = innerWidth;
    const out = [];
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (!r.width || r.right <= w + 1) continue;
      let clipped = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement)
        if (getComputedStyle(p).overflowX !== "visible" && p.getBoundingClientRect().right <= w + 1) {
          clipped = true;
          break;
        }
      if (!clipped) out.push(el.tagName.toLowerCase() + "." + [...el.classList].join(".") + " → " + Math.round(r.right));
    }
    return out.slice(0, 6);
  });
  assert.deepEqual(wide, [], "content wider than the screen");
}
/** A point on the canvas inside a drawn proposition. */
async function nodePoint(canvas) {
  return canvas.evaluate((c) => {
    const ctx = c.getContext("2d");
    const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
    const at = (x, y) => (y * width + x) * 4;
    const same = (i, j) => data[i] === data[j] && data[i + 1] === data[j + 1] && data[i + 2] === data[j + 2] && data[j + 3] === 255;
    const ratio = c.width / c.clientWidth;
    const step = Math.max(1, Math.round(ratio));
    for (let y = 4; y < height - 4; y += step)
      for (let x = 4; x < width - 4; x += step) {
        const i = at(x, y);
        // Proposition fills are saturated: blue-ish or orange-ish, fully opaque.
        if (data[i + 3] !== 255 || Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) < 60) continue;
        const d = Math.round(3 * ratio);
        if ([at(x - d, y), at(x + d, y), at(x, y - d), at(x, y + d)].every((j) => same(i, j)))
          return { x: x / ratio, y: y / ratio };
      }
    return null;
  });
}

const results = [];
async function test(name, fn) {
  const start = Date.now();
  try {
    await fn();
    results.push([true, name]);
    console.log("✓ " + name + " (" + ((Date.now() - start) / 1000).toFixed(1) + "s)");
  } catch (e) {
    results.push([false, name]);
    console.log("✗ " + name + "\n  " + (e.stack || e).toString().split("\n").slice(0, 6).join("\n  "));
  }
}

// Tests ----------------------------------------------------------------------
await test("start state is a blank composer under the character", async () => {
  const { page, errors, close } = await open();
  await page.getByRole("heading", { name: "What are you curious about?" }).waitFor();
  await page.getByText("Learn by answering questions. What you show you understand goes in your graph.").waitFor();
  const box = page.getByLabel("Message Claude");
  assert.equal(await box.inputValue(), "");
  assert.ok(await box.evaluate((el) => el === document.activeElement), "the composer has focus");
  assert.ok(await page.getByRole("button", { name: "Send message" }).isDisabled());
  assert.equal(await page.locator(".fa-start canvas.slate-bot").count(), 1);
  await page.getByText("Claude · $1.23 of $5.00 this month").waitFor();
  const nav = page.getByRole("navigation", { name: "Fillament" });
  await nav.getByRole("button", { name: "New chat" }).waitFor();
  for (const name of [graphLink, /^Sources/, /^Settings/]) await nav.getByRole("link", { name }).waitFor();
  await nav.getByRole("heading", { name: "Yesterday" }).waitFor();
  await nav.getByRole("link", { name: "Prime numbers" }).waitFor();
  await nav.getByRole("link", { name: "Graph theory basics" }).waitFor();
  await noLegacy(page);
  await shot(page, "desktop-start");
  clean(errors);
  await close();
});

await test("a message streams a reply whose citation chip opens the graph", async () => {
  const { page, db, errors, close } = await open();
  const box = page.getByLabel("Message Claude");
  await box.fill("Why are there infinitely many primes?");
  await box.press("Enter");
  const replies = page.locator("article.fa-msg-assistant");
  await replies.first().getByText("Euclid proved it by contradiction").waitFor();
  await page.waitForFunction(() => /^#\/c\/c_[A-Za-z0-9]{12}$/.test(location.hash));
  const chatId = (await page.evaluate(() => location.hash)).split("/")[2];
  assert.deepEqual(db.turns[0], { text: "Why are there infinitely many primes?", attachments: [] });
  const nav = page.getByRole("navigation", { name: "Fillament" });
  const item = nav.getByRole("link", { name: "Why are there infinitely many primes", exact: true });
  await item.waitFor();
  assert.equal(await item.getAttribute("aria-current"), "page");
  await nav.getByRole("heading", { name: "Today" }).waitFor();
  await page.getByRole("heading", { level: 1, name: "Why are there infinitely many primes" }).waitFor();
  const first = replies.first();
  await first.getByRole("button", { name: /Searched your graph/ }).waitFor();
  const chip = first.locator('button.fa-cite[data-node="n_InfPrimes001"]');
  assert.equal((await chip.textContent()).trim(), "Infinitely many primes");
  assert.ok((await first.locator(".katex").count()) > 0, "maths is typeset");
  assert.equal(await first.locator("li").count(), 2);
  await first.getByText("$0.02").waitFor();
  await page.getByText("Claude · $1.25 of $5.00 this month").waitFor();
  // Steps open to show each tool call.
  await first.getByRole("button", { name: /Searched your graph/ }).click();
  await first.locator(".fa-steps li", { hasText: "primes" }).waitFor();
  await shot(page, "desktop-chat");
  // A follow-up stays in the same chat.
  await box.fill("Does the argument give the next prime?");
  await box.press("Enter");
  await replies.nth(1).getByText("Not directly").waitFor();
  assert.equal(db.turns[1].chatId, chatId);
  await chip.click();
  await hashIs(page, "#/graph/n_InfPrimes001");
  const detail = page.getByRole("complementary", { name: "Infinitely many primes" });
  await detail.getByText("There are infinitely many prime numbers.").waitFor();
  await detail.getByText("Euclid’s theorem").waitFor();
  await detail.getByText("Together", { exact: true }).waitFor();
  await detail.getByRole("button", { name: "Finite list assumption" }).waitFor();
  await detail.getByRole("button", { name: "An unlisted prime exists" }).waitFor();
  await detail.getByRole("link", { name: "Maths/Primes.md" }).waitFor();
  await detail.getByRole("link", { name: "Prime numbers" }).waitFor();
  await shot(page, "desktop-graph-detail");
  // Premises open in the same panel.
  await detail.getByRole("button", { name: "Finite list assumption" }).click();
  await hashIs(page, "#/graph/n_FiniteList01");
  const premise = page.getByRole("complementary", { name: "Finite list assumption" });
  await premise.getByRole("heading", { name: /^Supports/ }).waitFor();
  assert.equal(await premise.locator(".fa-chains").last().locator(":scope > li").count(), 2);
  await premise.getByText("Together with").waitFor();
  // Back returns to the chat as it was.
  await page.evaluate(() => history.go(-2));
  await hashIs(page, "#/c/" + chatId);
  await replies.nth(1).waitFor();
  assert.equal(await replies.count(), 2);
  clean(errors);
  await close();
});

await test("propositions attach as context, and a chat without answers adds nothing to the graph", async () => {
  const { page, db, errors, close } = await open();
  await page.getByRole("button", { name: "Attach propositions" }).click();
  const search = page.getByRole("combobox", { name: "Search propositions to attach" });
  await search.waitFor();
  await page.getByText("Recently added").waitFor();
  await search.fill("twin");
  await page.getByRole("option", { name: /Twin primes/ }).click();
  const composer = page.locator("form.fa-composer");
  await composer.locator(".fa-attachment", { hasText: "Twin primes" }).waitFor();
  assert.ok(await page.getByLabel("Message Claude").evaluate((el) => el === document.activeElement), "focus returns to the composer");
  await page.getByLabel("Message Claude").fill("Tell me more about these");
  await page.getByRole("button", { name: "Send message" }).click();
  await page.locator("article.fa-msg-assistant").getByText("Euclid proved").waitFor();
  assert.deepEqual(db.turns[0].attachments, ["n_TwinPrimes01"]);
  await page.locator(".fa-msg-user .fa-cite", { hasText: "Twin primes" }).waitFor();
  await page.getByRole("button", { name: "Chat options" }).click();
  await page.getByRole("menuitem", { name: "Update graph from my answers" }).click();
  await page.getByText("Nothing new to add. Answer questions in this chat to show what you understand.").waitFor();
  assert.deepEqual(db.jobs, []);
  clean(errors);
  await close();
});

async function quiz(options) {
  const p = await open(options);
  await p.page.getByLabel("Message Claude").fill("Quiz me on primes");
  await p.page.getByRole("button", { name: "Send message" }).click();
  await p.page.getByRole("radio", { name: /its prime factors are new/ }).waitFor();
  return { ...p, submit: p.page.getByRole("button", { name: /^Submit/ }) };
}
await test("Claude asks a question, and the answer goes back with confidence and thinking", async () => {
  const { page, db, errors, submit, close } = await quiz();
  await shot(page, "desktop-question");
  await page.getByPlaceholder("Answer above or here").waitFor();
  await page.locator(".qc-option", { hasText: "its prime factors are new" }).click();
  await page.getByRole("slider").fill("80");
  await page.locator(".fa-thread textarea").fill("30031 is 59 times 509");
  // Refused before it was stored: the card reopens as it was.
  db.answerMode = "limit";
  await submit.click();
  await page.getByText("The monthly AI budget is used up.").waitFor();
  await submit.waitFor();
  assert.equal(await page.locator(".fa-thread textarea").inputValue(), "30031 is 59 times 509");
  await sleep(1100);
  await submit.click();
  await page.getByText("Right, and your reason holds").waitFor();
  const { questionId, ...answer } = db.turns.at(-1).answer;
  assert.match(questionId, /^q_/);
  assert.deepEqual(answer, { choice: 1, confidence: 80, thinking: "30031 is 59 times 509" });
  assert.equal(db.turns.at(-1).text, undefined);
  assert.equal(await submit.count(), 0, "the card collapsed");
  assert.equal(await page.locator(".fa-msg-user").count(), 1, "the answer has no bubble of its own");
  await shot(page, "desktop-answered");
  // Once the answer is assessed the graph is loaded again, to show its job.
  const loads = db.graphCalls;
  await until(() => db.graphCalls > loads);
  await page.getByRole("button", { name: "Chat options" }).click();
  await page.getByRole("menuitem", { name: "Update graph from my answers" }).click();
  await page.getByText("Checking your answers for what you’ve shown you understand. Follow along in Sources.").waitFor();
  const nav = page.getByRole("navigation", { name: "Fillament" });
  await nav.getByRole("link", { name: /^Sources/ }).click();
  await page.getByText(/(Checking|Waiting to check) your answers in/).waitFor();
  await page.getByText("what you show you understand by answering questions in chats").waitFor();
  // A proposition links to the question card, which is found and highlighted.
  const card = db.chats.find((c) => c.messages.some((m) => m.answer)).messages.find((m) => m.question);
  await page.evaluate((hash) => (location.hash = hash), "#/c/" + db.turns.at(-1).chatId + "/" + card.id);
  await page.locator("#m-" + card.id + "[data-highlight]").waitFor();
  await page.reload();
  await page.getByText("Right, and your reason holds").waitFor();
  assert.equal(await submit.count(), 0);
  assert.equal(await page.getByText("B · 80 % confident").count(), 0);
  clean(errors);
  await close();
});

await test("a question can be replied to in the chat, and a failed reply keeps the answer", async () => {
  const { page, db, errors, submit, close } = await quiz();
  await page.getByLabel("Message Claude").fill("Just tell me about Euclid");
  await page.getByLabel("Message Claude").press("Enter");
  await page.getByText("Replied in chat").first().waitFor();
  assert.equal(await page.getByText("Skipped").count(), 0);
  await page.getByText(/^Not directly|Euclid proved/).first().waitFor();
  await page.getByLabel("Message Claude").fill("Another quiz please");
  await page.getByLabel("Message Claude").press("Enter");
  await page.locator(".qc-option", { hasText: "its prime factors are new" }).click();
  db.answerMode = "fail";
  await submit.click();
  await page.getByText("Claude is busy right now").waitFor();
  assert.equal(await submit.count(), 0, "the stored answer stays");
  assert.equal(await page.getByRole("button", { name: "Edit message" }).count(), 0);
  await page.getByRole("button", { name: "Retry" }).click();
  await until(() => db.turns.at(-1).text === "Please continue.");
  await page.getByText(/^Not directly/).last().waitFor();
  assert.equal(await page.getByRole("button", { name: "Retry" }).count(), 0);
  clean(errors);
  await close();
});

await test("dictated words land in the composer and are sent, even mid-phrase", async () => {
  const { page, db, errors, close } = await open();
  await page.evaluate(() => {
    class Fake {
      start() { window.mic = this; }
      stop() { this.onend?.(); }
      abort() { this.onend?.(); }
      say(text, isFinal) {
        this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: text, confidence: 0.9 }], { isFinal })] });
      }
    }
    window.SpeechRecognition = window.webkitSpeechRecognition = Fake;
  });
  // The composer looks for speech support when it mounts.
  await page.getByRole("link", { name: /^Sources/ }).first().click();
  await page.getByRole("button", { name: "New chat" }).first().click();
  await page.getByRole("button", { name: "Dictate" }).click();
  await page.evaluate(() => window.mic.say("so um why are primes", true));
  assert.equal(await page.getByLabel("Message Claude").inputValue(), "so um why are primes");
  await page.evaluate(() => window.mic.say("infinite", false));
  await shot(page, "desktop-dictating");
  await page.getByRole("button", { name: "Send message" }).click();
  await page.locator("article.fa-msg-assistant").getByText("Euclid proved").waitFor();
  assert.equal(db.turns[0].text, "so um why are primes infinite");
  assert.equal(await page.getByLabel("Message Claude").inputValue(), "");
  clean(errors);
  await close();
});

await test("a reply can be stopped, edited and retried", async () => {
  const { page, errors, close } = await open();
  const box = page.getByLabel("Message Claude");
  await box.fill("A slow question");
  await box.press("Enter");
  await page.getByText("Thinking").waitFor();
  await page.getByRole("button", { name: "Stop reply" }).click();
  await page.getByText("You stopped this reply.").waitFor();
  await page.getByRole("button", { name: "Edit message" }).click();
  assert.equal(await box.inputValue(), "A slow question");
  await box.fill("Please fail once");
  await box.press("Enter");
  await page.getByRole("alert").filter({ hasText: "Claude is busy right now. Try again in a moment." }).waitFor();
  await page.getByRole("button", { name: "Retry" }).click();
  await page.locator("article.fa-msg-assistant").getByText("Euclid proved").waitFor();
  assert.equal(await page.getByText("Claude is busy right now").count(), 0);
  assert.equal(await page.locator(".fa-msg-user").count(), 1);
  clean(errors);
  await close();
});

await test("chats can be renamed and deleted from the history", async () => {
  const { page, db, errors, close } = await open();
  const nav = page.getByRole("navigation", { name: "Fillament" });
  await nav.getByRole("link", { name: "Prime numbers" }).click();
  await hashIs(page, "#/c/c_PrimeSeed001");
  await page.locator("article.fa-msg-assistant").getByText("A prime has exactly two divisors").waitFor();
  await page.locator('article button.fa-cite[data-node="n_PrimeFactor1"]', { hasText: "Every number has a prime factor" }).waitFor();
  await nav.getByRole("button", { name: "Options for Prime numbers" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const input = nav.getByRole("textbox", { name: "Chat name" });
  await input.fill("Euclid and primes");
  await input.press("Enter");
  await nav.getByRole("link", { name: "Euclid and primes" }).waitFor();
  await page.getByRole("heading", { level: 1, name: "Euclid and primes" }).waitFor();
  await until(() => db.chats.find((c) => c.id === "c_PrimeSeed001").title === "Euclid and primes");
  // The title in the header renames too.
  await page.locator(".fa-title-btn").click();
  const title = page.locator("header").getByRole("textbox", { name: "Chat name" });
  await title.fill("Primes");
  await title.press("Enter");
  await nav.getByRole("link", { name: "Primes", exact: true }).waitFor();
  await until(() => db.chats.find((c) => c.id === "c_PrimeSeed001").title === "Primes");
  // Delete, then undo.
  await nav.getByRole("button", { name: "Options for Primes" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await hashIs(page, "#/");
  assert.equal(await nav.getByRole("link", { name: "Primes", exact: true }).count(), 0);
  await page.getByText("Chat deleted. Its propositions stay in your graph.").waitFor();
  await shot(page, "desktop-chat-deleted");
  await page.getByRole("button", { name: "Undo" }).click();
  await nav.getByRole("link", { name: "Primes", exact: true }).waitFor();
  assert.ok(!db.log.includes("/v2/chats/delete"), "undo kept the chat");
  // Delete for good.
  await nav.getByRole("button", { name: "Options for Primes" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await until(() => db.log.includes("/v2/chats/delete"), 10000);
  assert.ok(!db.chats.some((c) => c.id === "c_PrimeSeed001"));
  assert.equal(await nav.getByRole("link", { name: "Primes", exact: true }).count(), 0);
  clean(errors);
  await close();
});

await test("the graph draws, searches, opens details and deletes a proposition", async () => {
  const { page, db, errors, close } = await open({ hash: "#/graph" });
  const canvas = page.locator("canvas.fa-graph-canvas");
  await canvas.waitFor();
  assert.equal(await canvas.getAttribute("data-nodes"), "6");
  assert.equal(await canvas.getAttribute("data-chains"), "3");
  await page.locator(".fa-graph-stats", { hasText: "6 propositions · 3 chains" }).waitFor();
  await until(async () => !(await page.locator(".fa-graph-stats").textContent()).includes("Arranging"), 10000);
  await page.locator(".fa-legend", { hasText: "Primes.md" }).waitFor();
  await shot(page, "desktop-graph");
  // Click a proposition on the canvas.
  const point = await nodePoint(canvas);
  assert.ok(point, "found a proposition on the canvas");
  await canvas.click({ position: point });
  await page.waitForFunction(() => /^#\/graph\/n_/.test(location.hash));
  await page.locator("aside.fa-detail h2").waitFor();
  await page.keyboard.press("Escape");
  await hashIs(page, "#/graph");
  // Search.
  const search = page.getByRole("combobox", { name: "Search propositions" });
  await search.fill("twin");
  await page.getByRole("option", { name: /Twin primes/ }).waitFor();
  await search.press("Enter");
  await hashIs(page, "#/graph/n_TwinPrimes01");
  const detail = page.getByRole("complementary", { name: "Twin primes" });
  await detail.getByText("Nothing in your graph supports this yet.").waitFor();
  await detail.getByRole("link", { name: "Prime numbers" }).waitFor();
  // Delete with a confirmation.
  await detail.getByRole("button", { name: "Delete" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Delete this proposition?" });
  await dialog.getByText("“Twin primes” will be removed from your graph. This can’t be undone.").waitFor();
  await shot(page, "desktop-graph-delete");
  await dialog.getByRole("button", { name: "Delete proposition" }).click();
  await page.getByText("Proposition deleted.").waitFor();
  await hashIs(page, "#/graph");
  assert.ok(!db.nodes.some((n) => n.id === "n_TwinPrimes01"));
  await until(async () => (await canvas.getAttribute("data-nodes")) === "5");
  // Tools and keys.
  const group = page.getByRole("button", { name: "Group by source" });
  assert.equal(await group.getAttribute("aria-pressed"), "true");
  await group.click();
  assert.equal(await group.getAttribute("aria-pressed"), "false");
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByRole("button", { name: "Fit graph to view" }).click();
  await canvas.focus();
  for (const key of ["+", "-", "ArrowLeft", "0"]) await page.keyboard.press(key);
  await noLegacy(page);
  clean(errors);
  await close();
});

await test("an empty graph explains what will appear", async () => {
  const { page, errors, close } = await open({ db: seed({ empty: true }), hash: "#/graph" });
  await page.getByRole("heading", { name: "Your graph is empty" }).waitFor();
  await page.getByText(/the ideas you show you understand appear here\. So do the key claims in files you import/).waitFor();
  await page.locator(".fa-empty").getByRole("link", { name: "Import sources" }).waitFor();
  await shot(page, "desktop-graph-empty");
  await page.locator(".fa-empty").getByRole("button", { name: "New chat" }).click();
  await hashIs(page, "#/");
  await page.getByText("Your chats will appear here.").waitFor();
  await page.getByRole("link", { name: "Import them as sources" }).waitFor();
  clean(errors);
  await close();
});

await test("a large graph lays out in a worker and stays interactive", async () => {
  // 1,500 propositions over 12 sources, chains mostly within a source.
  const db = seed();
  let s = 11;
  const rand = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const at = iso(Date.now() - 86400e3);
  db.sources = Array.from({ length: 12 }, (_, i) => ({
    id: sourceId(`Notes/Topic ${i + 1}.md`),
    name: `Topic ${i + 1}.md`,
    path: `Notes/Topic ${i + 1}.md`,
    chars: 9000,
    importedAt: at,
    status: "done",
    stats: { propositions: 0, chains: 0, linked: 0 },
  }));
  const words = "energy field proof cell market limit series vector theorem price gene ring".split(" ");
  db.nodes = Array.from({ length: 1500 }, (_, i) => {
    const source = db.sources[Math.floor(Math.pow(rand(), 1.5) * 12)];
    const name = [0, 1, 2].map(() => words[Math.floor(rand() * words.length)]).join(" ");
    return {
      id: "n_" + i.toString(36).padStart(12, "0"),
      name: name[0].toUpperCase() + name.slice(1),
      statement: name + ".",
      aliases: [],
      createdAt: at,
      provenance: [{ source: "src:" + source.id }],
    };
  });
  db.chains = [];
  db.nodes.forEach((n, i) => {
    const same = db.nodes.filter((m) => m.provenance[0].source === n.provenance[0].source);
    const pool = rand() < 0.92 ? same : db.nodes;
    const premises = [...new Set([0, 1, 2].slice(0, rand() < 0.3 ? 2 : 1).map(() => pool[Math.floor(rand() * pool.length)].id))]
      .filter((id) => id !== n.id)
      .sort();
    if (premises.length) db.chains.push({ id: "arg_big" + i, premises, conclusion: n.id, createdAt: at, provenance: n.provenance });
  });
  const { page, errors, close } = await open({ db, hash: "#/graph" });
  const canvas = page.locator("canvas.fa-graph-canvas");
  await canvas.waitFor();
  assert.equal(await canvas.getAttribute("data-nodes"), "1500");
  await until(async () => page.workers().length > 0, 5000);
  const settled = () => until(async () => !(await page.locator(".fa-graph-stats").textContent()).includes("Arranging"), 40000);
  await settled();
  await shot(page, "desktop-graph-large");
  // Dragging a proposition pins it in the worker's layout, then lets it go.
  const point = await nodePoint(canvas);
  assert.ok(point, "found a proposition on the canvas");
  const box = await canvas.boundingBox();
  await page.mouse.move(box.x + point.x, box.y + point.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + point.x + i * 6, box.y + point.y + i * 4);
  await page.mouse.up();
  assert.equal(await page.evaluate(() => location.hash), "#/graph", "a drag doesn’t open the proposition");
  await settled();
  // A click still selects, and regrouping lays the graph out again.
  const again = await nodePoint(canvas);
  await canvas.click({ position: again });
  await page.waitForFunction(() => /^#\/graph\/n_/.test(location.hash));
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Group by source" }).click();
  await settled();
  assert.equal(page.workers().length, 1, "one layout worker for the view");
  clean(errors);
  await close();
});

await test("sources import two files one at a time and follow extraction", async () => {
  const { page, db, errors, close } = await open({ hash: "#/sources" });
  await page.getByRole("heading", { level: 1, name: "Sources" }).waitFor();
  const list = page.locator(".fa-source-list");
  const primes = list.locator("li", { hasText: "Primes.md" });
  await primes.getByText("Added").waitFor();
  await primes.getByText("5 propositions · 3 chains").waitFor();
  await page.locator('input[type=file][aria-label="Choose files to import"]').setInputFiles([
    { name: "Alpha.md", mimeType: "text/markdown", buffer: Buffer.from("# Alpha\n\n- Alpha comes first.\n- Alpha implies beta.\n") },
    { name: "Beta.txt", mimeType: "text/plain", buffer: Buffer.from("Beta follows from alpha.\r\n") },
    { name: "Empty.md", mimeType: "text/markdown", buffer: Buffer.from("  \n") },
    { name: ".hidden.md", mimeType: "text/markdown", buffer: Buffer.from("secret") },
    { name: "photo.png", mimeType: "image/png", buffer: Buffer.from([137, 80, 78, 71]) },
  ]);
  await page.getByRole("heading", { name: "2 files imported" }).waitFor();
  assert.deepEqual(db.imports.map((i) => i.path), ["Alpha.md", "Beta.txt"]);
  assert.equal(db.maxInflight, 1, "one upload at a time");
  assert.equal(db.imports[1].text, "Beta follows from alpha.\n");
  const queue = page.locator(".fa-queue");
  assert.equal(await queue.locator("li", { hasText: "Added" }).count(), 2);
  await queue.getByText("Skipped 2 files").click();
  await queue.getByText("Empty", { exact: true }).waitFor();
  await queue.getByText("Not a Markdown or text file").waitFor();
  const alpha = list.locator("li", { hasText: "Alpha.md" });
  await alpha.getByText(/Waiting|Reading/).waitFor();
  await shot(page, "desktop-sources-importing");
  await alpha.getByText("Added").waitFor({ timeout: 20000 });
  await alpha.getByText("2 propositions · 1 chain").waitFor();
  await list.locator("li", { hasText: "Beta.txt" }).getByText("Added").waitFor({ timeout: 20000 });
  assert.ok(db.graphCalls >= 3, "polled while Claude was reading");
  await page.getByRole("button", { name: "Done" }).click();
  await shot(page, "desktop-sources");
  // Deleting explains what goes with it.
  await page.getByRole("button", { name: "Delete Alpha.md" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Delete “Alpha.md”?" });
  await dialog.getByText("2 propositions came only from this source and will be deleted").waitFor();
  await dialog.getByRole("button", { name: "Delete source" }).click();
  await page.getByText("Source deleted.").waitFor();
  assert.equal(await list.locator("li", { hasText: "Alpha.md" }).count(), 0);
  assert.deepEqual(db.deletes.at(-1), { sourceId: sourceId("Alpha.md") });
  assert.ok(!db.nodes.some((n) => n.provenance.some((p) => p.source === "src:" + sourceId("Alpha.md"))));
  clean(errors);
  await close();
});

await test("settings show account, usage, agents and appearance", async () => {
  const { page, errors, close } = await open({ hash: "#/settings" });
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  await page.getByRole("heading", { level: 2, name: "Account" }).waitFor();
  await page.getByText("ada@example.com").waitFor();
  await page.getByRole("button", { name: "Sign out" }).waitFor();
  await shot(page, "desktop-settings-account");
  await sections.getByRole("link", { name: "Usage & limits" }).click();
  await page.getByRole("heading", { level: 2, name: "Usage & limits" }).waitFor();
  await page.locator("meter").first().waitFor();
  await page.getByText("It includes reading your files and answers for your graph.").waitFor();
  await shot(page, "desktop-settings-usage");
  await sections.getByRole("link", { name: "Agent access" }).click();
  await page.getByText(/connect over MCP/).waitFor();
  await page.getByRole("button", { name: "Create token" }).waitFor();
  await shot(page, "desktop-settings-agents");
  await sections.getByRole("link", { name: "Appearance" }).click();
  await page.getByRole("radio", { name: "Mint" }).check();
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()), "#5fd4a8");
  await page.getByRole("radio", { name: "Light" }).check();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), "rgb(255, 255, 255)");
  await shot(page, "desktop-settings-appearance-light");
  await page.reload();
  await page.locator(".fa-app").waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "light", "the theme is remembered");
  await page.evaluate(() => (location.hash = "#/"));
  await shot(page, "desktop-start-light");
  await page.evaluate(() => (location.hash = "#/graph"));
  await page.locator("canvas.fa-graph-canvas").waitFor();
  await shot(page, "desktop-graph-light");
  await page.evaluate(() => (location.hash = "#/settings/appearance"));
  await page.getByRole("radio", { name: "Dark" }).check();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
  await noLegacy(page);
  clean(errors);
  await close();
});

await test("a missing chat and an ended session are explained", async () => {
  const db = seed();
  const { page, errors, close } = await open({ db, hash: "#/c/c_NotThere0000" });
  await page.getByRole("heading", { name: "This chat isn’t here" }).waitFor();
  db.fail["/v2/chats"] = { status: 401, error: "" };
  await page.reload();
  await page.locator(".fa-banner", { hasText: "Your session ended. Reload the page to sign in again." }).waitFor();
  await page.locator(".fa-banner").getByRole("button", { name: "Reload" }).waitFor();
  clean(errors, [/status of (401|404)/]);
  await close();
});

await test("a question card fits a phone", async () => {
  const { page, errors, close } = await quiz({ phone: true });
  await noOverflow(page);
  assert.ok(
    await page.evaluate(
      () => document.querySelector(".qc").getBoundingClientRect().top >= document.querySelector(".fa-scroll").getBoundingClientRect().top,
    ),
    "the question starts in view",
  );
  await shot(page, "phone-question");
  clean(errors);
  await close();
});

await test("on a phone the sidebar is a drawer and nothing scrolls sideways", async () => {
  const { page, errors, close } = await open({ phone: true });
  await page.getByRole("heading", { name: "What are you curious about?" }).waitFor();
  assert.equal(await page.locator(".fa-app > .fa-sidebar").count(), 0);
  await noOverflow(page);
  await shot(page, "phone-start");
  await page.getByRole("button", { name: "Open menu" }).click();
  const drawer = page.getByRole("dialog", { name: "Menu" });
  await drawer.getByRole("link", { name: "Prime numbers" }).waitFor();
  await shot(page, "phone-drawer");
  await drawer.getByRole("button", { name: "Close menu" }).click();
  await drawer.waitFor({ state: "hidden" });
  await page.getByLabel("Message Claude").fill("Why are there infinitely many primes?");
  await page.getByRole("button", { name: "Send message" }).tap();
  await page.locator("article.fa-msg-assistant").getByText("Euclid proved").waitFor();
  await noOverflow(page);
  await shot(page, "phone-chat");
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("dialog", { name: "Menu" }).getByRole("link", { name: graphLink }).click();
  await page.locator("canvas.fa-graph-canvas").waitFor();
  await page.getByRole("dialog", { name: "Menu" }).waitFor({ state: "hidden" });
  await until(async () => !(await page.locator(".fa-graph-stats").textContent()).includes("Arranging"), 10000);
  await noOverflow(page);
  await shot(page, "phone-graph");
  await page.evaluate(() => (location.hash = "#/graph/n_InfPrimes001"));
  const sheet = page.locator("aside.fa-detail");
  await sheet.getByRole("heading", { name: "Infinitely many primes" }).waitFor();
  await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const box = await sheet.boundingBox();
  assert.ok(Math.abs(box.y + box.height - phoneSize.height) < 2 && box.width >= phoneSize.width - 1, "details open as a bottom sheet");
  await shot(page, "phone-graph-detail");
  for (const [hash, name] of [
    ["#/sources", "phone-sources"],
    ["#/settings/account", "phone-settings"],
    ["#/settings/appearance", "phone-settings-appearance"],
  ]) {
    await page.evaluate((h) => (location.hash = h), hash);
    await page.locator(".fa-page-head h1").waitFor();
    await noOverflow(page);
    await shot(page, name);
  }
  await noLegacy(page);
  clean(errors);
  await close();
});

await browser.close();
server.close();
const failed = results.filter(([ok]) => !ok);
console.log("\n" + (results.length - failed.length) + " of " + results.length + " passed");
process.exit(failed.length ? 1 : 0);
