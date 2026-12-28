// The desktop app signed in to an account. The site is the real one in a process
// of its own, with stand-ins for AWS, sign-in and Claude (account-site.ts); the
// app is this process. Nothing leaves the computer.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { STORAGE } from "../../lib/schema/desktop-link";
import { startSite } from "../support/account-site.mjs";
import { id, LOCAL, startApp, type App } from "../support/desktop-app";

const root = join(import.meta.dirname, "../..");
const scripted = { kind: "agent", agent: "custom", name: "Scripted", command: `"${process.execPath}" "${join(root, "tests/support/acp-agent.mjs")}"` };
let site: Awaited<ReturnType<typeof startSite>>;
let app: App;
let ada: string;
const logged: string[] = [];
beforeAll(async () => {
  process.setMaxListeners(0);
  site = await startSite();
  ada = site.accounts.ada;
}, 30_000);
afterAll(() => site?.stop());
beforeEach(async () => {
  for (const how of ["log", "error", "warn"] as const) vi.spyOn(console, how).mockImplementation((...said) => void logged.push(said.map((s) => (s instanceof Error ? s.stack : typeof s === "string" ? s : JSON.stringify(s))).join(" ")));
  logged.length = 0;
  await site.empty();
  app = await startApp(site);
});
afterEach(async () => {
  await app.stop();
  vi.restoreAllMocks();
});
const signIn = (who = "ada", store?: string) => app.signIn((address) => site.approve(who, address), store);
const connectAgent = async () => (await app.json("/v2/desktop/connect", scripted)).json.own.find((m: { name: string }) => m.name === "Small").id as string;
const textOf = (events: any[]) => events.filter((e) => e.type === "text").map((e) => e.text).join("");
const errorOf = (events: any[]) => events.find((e) => e.type === "error")?.message;
const note = (title: string) => ({ id: "note_" + id("n").slice(2), title, text: "Text of " + title, rev: 0 });

describe("signing in", () => {
  test("happens in the browser, for one right answer, and keeps nothing readable", async () => {
    expect((await app.json("/v2/desktop/signing-in")).json).toEqual({ state: "none" });
    expect((await app.json("/v2/desktop/sign-in")).json).toEqual({ state: "waiting" });
    const address = new URL(app.opened[0]);
    expect(address.origin + address.pathname).toBe(site.site + "/auth/desktop");
    const at = `http://127.0.0.1:${address.searchParams.get("port")}/connected`;
    // Another page, or another program, guesses.
    expect((await fetch(at + "?code=x&state=guess")).status).toBe(400);
    expect((await fetch(at.replace("/connected", "/") + "?state=" + address.searchParams.get("state"))).status).toBe(404);
    expect((await app.json("/v2/desktop/signing-in")).json).toEqual({ state: "waiting" });
    expect((await app.json("/v2/desktop/enter")).status).toBe(400);

    const back = await site.approve("ada", app.opened[0]);
    const page = await fetch(back);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("You can go back to Learnbetter");
    expect(page.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect((await app.json("/v2/desktop/signing-in")).json).toEqual({ state: "connected" });
    // It listens no more.
    await expect(fetch(back)).rejects.toThrow();
    // Until the page says so, it is still the app of this computer.
    expect(app.link().session).toBeUndefined();
    expect((await app.json("/v2/desktop/enter")).json).toMatchObject({ same: false });
    expect(app.link().session!.who).toMatchObject({ account: ada, email: "ada@example.com", name: "Ada" });
    expect(app.kept).toEqual({ account: expect.stringMatching(/^lbd_/) });
    expect(app.files()).toContain("ada@example.com");
    expect(app.files() + logged.join("\n")).not.toContain(app.kept.account);
  });
  test("asks first how the token may be kept, without a keychain", async () => {
    app.host.keychain = { secure: false, name: "none" };
    await app.restart();
    expect(await app.json("/v2/desktop/sign-in")).toMatchObject({ status: 409, json: { error: "no-keychain" } });
    expect(app.opened).toEqual([]);
    await signIn("ada", "session");
    expect(app.kept).toEqual({});
    expect(app.link().session!.who.account).toBe(ada);
    // Kept only until the app ends, so the next time it is without the account.
    await app.restart();
    expect(app.link().session).toBeUndefined();
  });
  test("can be given up, and says what went wrong", async () => {
    await app.json("/v2/desktop/sign-in");
    const first = await site.approve("ada", app.opened[0]);
    expect((await app.json("/v2/desktop/cancel")).json).toEqual({ state: "none" });
    await expect(fetch(first)).rejects.toThrow();
    await app.json("/v2/desktop/sign-in");
    const second = new URL(await site.approve("ada", app.opened[1]));
    second.searchParams.set("code", "x".repeat(43));
    expect(await (await fetch(second)).text()).toContain("didn’t work");
    expect((await app.json("/v2/desktop/signing-in")).json).toEqual({ state: "failed", error: "This sign-in is no longer valid. Start again in the app." });
    expect(app.kept).toEqual({});
  });
  test("lasts, and ends without a trace of the account", async () => {
    await signIn();
    await app.json("/v2/notes/save", note("Kept on the site"));
    await app.restart();
    expect((await app.json("/v2/notes")).json.notes.map((n: { name: string }) => n.name)).toContain("Kept on the site");
    expect((await site.browser("ada", "/v2/desktop-link", { action: "list" })).json.computers).toHaveLength(1);
    const token = app.kept.account;
    expect((await app.json("/v2/desktop/sign-out")).json).toEqual({ told: true });
    expect((await site.browser("ada", "/v2/desktop-link", { action: "list" })).json.computers).toEqual([]);
    expect(app.kept).toEqual({});
    expect(app.files()).not.toContain("ada@example.com");
    expect(app.files()).not.toContain(token);
    expect((await app.json("/v2/notes")).json.notes).toEqual([]);
  });
  test("ends here also when the site can't be reached", async () => {
    await signIn();
    await site.instead("/auth/logout", { status: 503 });
    expect((await app.json("/v2/desktop/sign-out")).json).toEqual({ told: false });
    expect(app.link().session).toBeUndefined();
    expect(app.kept).toEqual({});
    // There it can be removed by hand.
    expect((await site.browser("ada", "/v2/desktop-link", { action: "list" })).json.computers).toHaveLength(1);
  });
});

describe("what is on this computer and what is in the account", () => {
  test("stay apart, each with its own", async () => {
    await app.json("/v2/notes/save", note("On this computer"));
    const before = await site.objects();
    await signIn();
    const titles = async () => (await app.json("/v2/notes")).json.notes.map((n: { name: string }) => n.name);
    expect(await titles()).not.toContain("On this computer");
    // Nothing was uploaded.
    expect(Object.keys(await site.objects()).filter((k) => !(k in before) && !/^v2\/desktop-tokens\/|\/desktops\.json$/.test(k))).toEqual([]);
    await app.json("/v2/notes/save", note("In the account"));
    expect(await titles()).toContain("In the account");
    // A page that was opened before writes nothing into the other.
    const late = note("Too late");
    expect((await app.ask("/v2/notes/save", late, { account: LOCAL })).status).toBe(403);
    await app.json("/v2/desktop/sign-out");
    expect(await titles()).toEqual(["On this computer"]);
    expect((await app.ask("/v2/notes/save", late, { account: ada })).status).toBe(403);
    expect(JSON.stringify(await site.objects())).not.toMatch(/On this computer|Too late/);
    expect(app.files()).not.toContain("In the account");
  });
  test("aren't mixed up by a turn that goes on meanwhile", async () => {
    const small = await connectAgent();
    // Begun here, ended in the account.
    const local = await app.chat({ text: "LOOK SLOWLY", model: small });
    const reading = local.text();
    await signIn();
    await reading;
    expect(JSON.stringify(await site.objects())).not.toContain("LOOK SLOWLY");
    // Begun in the account, ended here.
    const answer = await app.chat({ text: "LOOK AGAIN", model: small });
    const rest = answer.text();
    await app.json("/v2/desktop/sign-out");
    await rest;
    const [chat] = Object.entries(await site.objects()).filter(([key, text]) => /chats\/c_/.test(key) && (text as string).includes("LOOK AGAIN"));
    expect(chat[1]).toContain("Found:");
    const here = (await app.json("/v2/chats")).json.chats.map((c: { title: string }) => c.title);
    expect(here).toEqual(["LOOK SLOWLY"]);
  });
  test("the storage of each refuses the other's", async () => {
    const { only } = await import("../../lib/server/desktop/only");
    const { GetObjectCommand, DeleteObjectsCommand, ListObjectsV2Command, PutObjectCommand } = await import("@aws-sdk/client-s3");
    const send = vi.fn(async () => ({}));
    const it = only({ send }, ada);
    const Bucket = "b";
    await it.send(new GetObjectCommand({ Bucket, Key: `v2/${ada}/notes/a` }));
    await it.send(new ListObjectsV2Command({ Bucket, Prefix: `v2/${ada}/notes/` }));
    expect(send).toHaveBeenCalledTimes(2);
    for (const command of [new PutObjectCommand({ Bucket, Key: `v2/${LOCAL}/notes/a` }), new ListObjectsV2Command({ Bucket }), new ListObjectsV2Command({ Bucket, Prefix: "v2/" }), new DeleteObjectsCommand({ Bucket, Delete: { Objects: [{ Key: `v2/${ada}/a` }, { Key: `v2/${LOCAL}/a` }] } })]) await expect(it.send(command)).rejects.toThrow("isn't in the account's storage");
    await expect(it.send({ constructor: { name: "QueryVectorsCommand" }, input: { indexName: "p-" + LOCAL.slice(0, 60) } })).rejects.toThrow();
    expect(send).toHaveBeenCalledTimes(2);
  });
  test("an export or import is of this computer, so not while signed in", async () => {
    await signIn();
    expect(await app.json("/v2/desktop/export")).toMatchObject({ status: 400, json: { error: expect.stringContaining("Log out first") } });
    expect((await app.ask("/v2/desktop/import", "zip", { method: "PUT" })).status).toBe(400);
  });
});

// ---- Every route the page calls ----

/** Those the app answers itself, signed in or not. */
const HERE = {
  "/v2/ai": "the ticket for its own /chat, which decides who answers",
  "/v2/desktop-link": "goes on, but only to list and to remove computers (its own test)",
};
/** The rest goes on to the site. What each is asked with here, in an order in which they make sense. */
const page = "/9j/4AAQSkZJRg==";
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const today = { day: new Date().toISOString().slice(0, 10), since: Date.parse(new Date().toISOString().slice(0, 10)) };
type Known = Record<string, string>;
const noteId = "note_abcdefabcdef";
const STEPS: [path: string, input: (known: Known) => unknown, learn?: (answer: any, known: Known) => void][] = [
  ["/v2/notes/settings", () => ({ facts: false })],
  ["/v2/notes/save", () => ({ id: noteId, title: "Primes", text: "Every prime is a #number.", rev: 0 })],
  ["/v2/notes/save", () => ({ id: noteId, title: "Primes", text: "Another text #number", rev: 1, keep: true })],
  ["/v2/notes/save", () => ({ id: noteId, title: "Primes", text: "Conflict", rev: 1 })],
  ["/v2/notes", () => ({})],
  ["/v2/notes/get", () => ({ id: noteId })],
  ["/v2/notes/version", () => ({ id: noteId, rev: 1 })],
  ["/v2/notes/tag", () => ({ from: "number", to: "numbers" })],
  ["/v2/notes/picture", () => ({ id: "pic_abcdefabcdef.png", data: png })],
  ["/v2/notes/picture", () => ({ id: "pic_abcdefabcdef.png" })],
  ["/v2/notes/read", () => ({ id: noteId })],
  ["/v2/notes/checks", () => ({ id: noteId })],
  ["/v2/notes/dismiss", () => ({ id: noteId, claim: "k", dismissed: true })],
  ["/v2/databases/change", () => ({ database: "db_abcdefabcdef", id: "abcdefabcdef", at: "2026-12-29T00:00:00Z", rev: 0, changes: [{ do: "create", name: "Books", label: "Title", properties: [], views: [{ id: "v_abcdefab", name: "All", layout: "table", filters: [], sorts: [], shown: [] }], rows: [{ id: "note_bcdefabcdefa", title: "Euclid", values: {} }] }] })],
  ["/v2/databases", () => ({})],
  ["/v2/databases/get", () => ({ id: "db_abcdefabcdef" })],
  ["/v2/graph/import", () => ({ path: "Maths/Primes.md", text: "# Primes\n\n2 is prime." }), ({ source }, known) => void (known.source = source.id)],
  ["/v2/graph/source", ({ source }) => ({ id: source })],
  ["/v2/graph", () => today],
  ["/v2/graph/jobs", () => ({})],
  ["/v2/graph/node", () => ({ id: "n_abcdefabcdef" })],
  ["/v2/graph/groups", () => ({ save: { id: "g_abcdefabcdef", name: "Numbers", color: "#e07b77" } })],
  ["/v2/graph/search", () => ({ query: "prime" })],
  ["/v2/graph/delete", () => ({ nodeId: "n_abcdefabcdef" })],
  ["/v2/chats/attach", () => ({ kind: "text", name: "a.md", text: "# A" }), (file, known) => void (known.file = file.id)],
  ["/v2/chats/attach", () => ({ kind: "text", name: "b.md", text: "# B" }), (file, known) => void (known.dropped = file.id)],
  ["/v2/chats/attach", ({ dropped }) => ({ drop: dropped })],
  // A chat with the file, in the app and in a browser.
  ["chat", ({ file }) => ({ text: "What is in it?", files: [{ id: file, name: "a.md" }], model: "claude-sonnet-5-6" }), (events, known) => void (known.chat = events[0].id)],
  ["/v2/review/start", () => today],
  ["/v2/chats", () => ({})],
  ["/v2/chats/get", ({ chat }) => ({ id: chat })],
  ["/v2/chats/rename", ({ chat }) => ({ id: chat, title: "Another" })],
  ["/v2/chats/drawing", ({ chat }) => ({ id: chat, drawing: "d", part: 0 })],
  ["/v2/chats/attachment", ({ chat, file }) => ({ id: chat, file, part: "text" })],
  ["/v2/graph/extract", ({ chat }) => ({ chatId: chat })],
  ["/v2/pathway/mark", ({ chat }) => ({ chatId: chat, piece: "a", mark: "known" })],
  ["/v2/interactives/get", () => ({ id: "i_abcdefabcdef", version: 1 })],
  ["/v2/interactives/state", () => ({ id: "i_abcdefabcdef", version: 1, state: {} })],
  ["/v2/interactives/feedback", () => ({ id: "i_abcdefabcdef", version: 1, vote: 1 })],
  ["/v2/chats/delete", ({ chat }) => ({ id: chat })],
  ["/v2/pdf/page", () => ({ picture: page })],
  ["/v2/review", () => today],
  ["/v2/usage", () => ({})],
  ["/v2/voice", () => ({ use: "hear", used: [] })],
  ["/v2/voice/used", () => ({ used: [] })],
  ["/v2/voice/settings", () => ({})],
  ["/v2/voice/remove", () => ({ voice: "v" })],
  ["/v2/voice/library", () => ({ search: "" })],
  ["/v2/voice/sample", () => ({ voice: "v" })],
  ["/v2/voice/maths", () => ({ text: "x^2" })],
  // A language that is learnt, its phrases, and how they are said.
  ["/v2/voice/learning", () => ({ change: { set: { lang: "vi", accent: "Hanoi" } } })],
  ["/v2/voice/learning", () => ({})],
  ["/v2/voice/say", () => ({ lang: "vi", text: "xin chào" })],
  ["/v2/voice/say", ({ chat }) => ({ chatId: chat, questionId: "q_abcdefabcdef" })],
  ["/v2/speech/files", () => ({ lang: "vi" })],
  ["/v2/speech/sounds", () => ({ lang: "vi", text: "tạm biệt", accent: "Hanoi" })],
  ["/v2/words", () => ({ lang: "vi", change: { add: [{ word: "xin chào", meaning: "hello" }] } })],
  ["/v2/words", () => ({ lang: "vi" })],
  ["/v2/moments", () => ({ level: "few" })],
  ["/v2/moments", () => ({})],
  ["/v2/handwriting/settings", () => ({ on: true })],
  ["/v2/handwriting", () => ({ after: png, changes: png })],
  ["/v2/agents", () => ({ action: "create", name: "Mine", scope: "read" }), ({ agent }, known) => void (known.agent = agent.id)],
  ["/v2/agents", () => ({ action: "list" })],
  ["/v2/agents", ({ agent }) => ({ action: "revoke", id: agent })],
  ["/v2/notes/delete", () => ({ id: noteId })],
];
/** What differs between two accounts that did the same. */
const alike = (text: string) =>
  text
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<time>")
    .replace(/\b(c|m|j|g|t|a|at|f|src|ag|agt|job)_[0-9A-Za-z_-]{8,}/g, "$1_<id>")
    .replace(/\b[a-f0-9]{64}\b/g, "<account>")
    .replace(/"(id|token|hash|job|rev|etag)":"[^"]*"/g, '"$1":"<some>"')
    .replace(/\b1[78]\d{11}\b/g, "<ms>");

describe("signed in, the app answers as the site does", () => {
  test("every route that the page calls was decided about", () => {
    const called = new Set(readFileSync(join(root, "lib/api.ts"), "utf8").replace(/^\s*(\/\*\*|\*|\/\/).*$/gm, "").match(/(?<=")\/v[12]\/[a-z/-]+(?=")/g));
    expect(called.size).toBeGreaterThan(40);
    expect([...called].filter((path) => !(path in HERE) && !STEPS.some(([p]) => p === path))).toEqual([]);
  });
  test("each with the same answer as in a browser", async () => {
    // Two accounts do the same: one in the app, the other in a browser.
    await signIn("ben");
    const [here, there]: Known[] = [{}, {}];
    const answered: Record<string, number> = {};
    for (const [path, input, learn] of STEPS) {
      if (path === "chat") {
        const [mine, browser] = [await app.say(input(here) as object), (await site.say("ada", input(there))).trim().split("\n").map((l: string) => JSON.parse(l))];
        expect(alike(JSON.stringify(mine))).toBe(alike(JSON.stringify(browser)));
        (learn!(mine, here), learn!(browser, there));
        continue;
      }
      const mine = await app.ask(path, input(here));
      const type = mine.headers.get("content-type");
      const text = await mine.text();
      const browser = await site.browser("ada", path, input(there));
      expect({ path, status: mine.status, type, text: alike(text) }).toEqual({ path, status: browser.status, type: browser.type, text: alike(browser.text) });
      answered[path] = Math.max(answered[path] ?? 0, mine.status < 300 ? 200 : 0);
      if (learn && mine.ok) [[text, here] as const, [browser.text, there] as const].forEach(([t, known]) => learn(JSON.parse(t), known));
    }
    // Not only refusals that look the same.
    expect(Object.values(answered).filter((status) => status === 200).length).toBeGreaterThan(35);
    expect(await app.json("/v1/session", undefined, { method: "GET" })).toMatchObject({ status: 200, json: { account: site.accounts.ben } });
  });
  test("a page's meta and policy are those of the account", async () => {
    await signIn();
    const { otherModels, voiceHost } = await import("../../lib/server/site");
    expect([otherModels(), voiceHost()]).toEqual([true, "wss://api.elevenlabs.io"]);
    expect((await app.ask("/v2/notes")).headers.get("content-security-policy")).toContain("sandbox");
    await app.json("/v2/desktop/sign-out");
    expect([otherModels(), voiceHost()]).toEqual([false, ""]);
  });
});

describe("what goes on to the site", () => {
  test("is what is named, without the window's secret and cookies", async () => {
    await signIn();
    await site.forget();
    await app.ask("/v2/chats", {}, { headers: { authorization: "Bearer window", "x-forwarded-for": "1.2.3.4", referer: "http://localhost:4000/" } });
    const [{ headers }] = (await site.log()).filter((r: { path: string }) => r.path === "/v2/chats");
    expect(headers).toMatchObject({ origin: site.site, "x-learnbetter-desktop": app.kept.account, "x-slate-account": ada });
    for (const name of ["cookie", "authorization", "x-learnbetter-window", "x-forwarded-for", "referer", "x-nonce"]) expect(headers[name], name).toBeUndefined();
  });
  test("brings back no cookies, no pages, and doesn't follow anybody", async () => {
    await signIn();
    const seen: string[] = [];
    const other = createServer((request, response) => (seen.push(request.url!), response.end("{}")));
    await new Promise<void>((r) => other.listen(0, "127.0.0.1", r));
    const elsewhere = `http://127.0.0.1:${(other.address() as AddressInfo).port}/`;
    for (const status of [302, 307, 308]) {
      await site.instead("/v2/notes", { status, headers: { location: elsewhere } });
      expect(await app.json("/v2/notes")).toMatchObject({ status: 503, json: { error: "Couldn’t reach Learnbetter. Check your connection." } });
    }
    expect(seen).toEqual([]);
    other.close();
    await site.instead("/v2/notes", { status: 200, headers: { "content-type": "text/html", "set-cookie": "a=b", "access-control-allow-origin": "*", "clear-site-data": "*" }, body: "<script>alert(1)</script>" });
    const page = await app.ask("/v2/notes");
    expect(page.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    for (const name of ["set-cookie", "access-control-allow-origin", "clear-site-data"]) expect(page.headers.get(name), name).toBeNull();
    // Only the app's own kinds of address go on.
    for (const path of ["/v2/desktop/site/auth/logout", "/v2/desktop/site/v2/..%2fauth", "/v2/desktop/site//evil.example/v2/x", "/v2/a%2Fb"]) expect((await app.ask(path)).status, path).toBe(404);
  });
  test("is never asked for credentials by the page", async () => {
    await signIn();
    await site.forget();
    for (const body of [{ action: "open", storage: STORAGE }, { action: "OPEN" }, {}, '{"action":"list","action":"open"}', "[]", "null"]) {
      for (const path of ["/v2/desktop-link", "/v2/desktop/site/v2/desktop-link"]) {
        const answer = await app.ask(path, body);
        expect(answer.status, JSON.stringify(body)).toBe(403);
        expect(await answer.text()).not.toMatch(/secret|credentials/i);
      }
    }
    expect((await app.ask("/v2/desktop-link", "nonsense")).status).toBe(400);
    expect((await app.ask("/v2/desktop%2Dlink", { action: "open", storage: STORAGE })).status).not.toBe(200);
    expect(await site.log()).toEqual([]);
    const list = await app.json("/v2/desktop-link", { action: "list" });
    expect(list.json.computers).toEqual([expect.objectContaining({ current: true })]);
  });
});

describe("a chat", () => {
  test("with one of the site's models is answered there, word by word, under the account's limits", async () => {
    await signIn();
    await site.slow(60);
    const answer = await app.chat({ text: "Hi", model: "claude-sonnet-5-6" });
    const parts: number[] = [];
    let text = "";
    const reader = answer.body!.pipeThrough(new TextDecoderStream()).getReader();
    for (let next; !(next = await reader.read()).done; ) (parts.push(Date.now()), (text += next.value));
    expect(textOf(text.trim().split("\n").map((l) => JSON.parse(l)))).toBe("Hello from the site.");
    expect(parts.at(-1)! - parts[0]).toBeGreaterThan(100);
    expect((await app.json("/v2/usage")).json.ai).toMatchObject({ turns: 1, usd: 0.012 });
    // The chat's own address gets its own ticket, and never the token.
    const [{ headers }] = (await site.log()).filter((r: { path: string }) => r.path === "/chat");
    expect(headers["x-learnbetter-desktop"]).toBeUndefined();
    expect(JSON.stringify(headers)).not.toContain(app.kept.account);
  });
  test("with an agent of one's own is answered here, and is in the account for every browser", async () => {
    const small = await connectAgent();
    await signIn();
    const before = (await app.json("/v2/usage")).json.ai.turns;
    const events = await app.say({ text: "LOOK at this", model: small });
    expect(errorOf(events)).toBeUndefined();
    expect(textOf(events)).toMatch(/^Let me look\..*Found: /s);
    const chatId = events.find((e) => e.type === "chat").id;
    const { json: chat } = await site.browser("ada", "/v2/chats/get", { id: chatId });
    expect(chat.messages).toMatchObject([{ role: "user", text: "LOOK at this" }, { role: "assistant", text: textOf(events), model: small }]);
    // The site goes on with it, and then the agent again.
    expect(await site.say("ada", { chatId, text: "And you?", model: "claude-sonnet-5-6" })).toContain("site.");
    expect(errorOf(await app.say({ chatId, text: "LOOK once more", model: small }))).toBeUndefined();
    expect((await site.browser("ada", "/v2/chats/get", { id: chatId })).json.messages).toHaveLength(6);
    // It counts on this computer and not in the account.
    expect((await app.json("/v2/usage")).json.ai.turns).toBe(before + 1);
    expect((await site.asked()).filter((r: { key: string }) => /usage|agents\.json|desktops\.json/.test(r.key))).toEqual([]);
    // No document was refused for real, and none begun over a full one.
    expect(logged.join("\n")).not.toMatch(/AccessDenied|403/);
  });
  test("offers the account's models and one's own in one menu", async () => {
    const small = await connectAgent();
    const alone = (await app.json("/v2/desktop/state")).json;
    expect(alone.offered.every((m: string) => m.startsWith("own:"))).toBe(true);
    await signIn();
    const { json: state } = await app.json("/v2/desktop/state");
    expect(state.offered.slice(0, 2).every((m: string) => !m.startsWith("own:"))).toBe(true);
    expect(state.offered).toEqual(expect.arrayContaining(["claude-opus-5-6", "openai/gpt-6.1-terra", small]));
    expect(state.here).toEqual(alone.offered);
    await app.json("/v2/desktop/sign-out");
    expect((await app.json("/v2/desktop/state")).json.offered).toEqual(alone.offered);
  });
});

describe("something to say aloud", () => {
  const sounds = async () => Object.entries(await site.objects()).filter(([key]) => key.startsWith("v2/sounds/")).map(([, text]) => JSON.parse(text as string));
  const asked = async () => (await site.log()).filter((r: { path: string }) => r.path === "/v2/speech/sounds");
  test("isn't asked for without an account, where nothing can judge it", async () => {
    const small = await connectAgent();
    const { tools, prompt, session } = JSON.parse(textOf(await app.say({ text: "WHO ARE YOU", model: small })));
    expect(tools).toEqual(expect.arrayContaining(["ask_to_write", "ask_open"]));
    expect(tools).not.toContain("ask_to_say");
    expect(JSON.stringify([prompt, session])).toContain("Nothing here can judge how something is said");
    expect(await app.json("/v2/speech/sounds", { lang: "vi", text: "xin chào" })).toMatchObject({ status: 503, json: { error: expect.stringContaining("isn’t set up here") } });
    // Reading aloud, too, is the computer's own then, and nobody is asked.
    expect((await app.ask("/v2/voice/say", { lang: "vi", text: "xin chào" })).status).toBe(404);
    expect(await site.log()).toEqual([]);
  });
  test("is asked for by an agent of one's own in an account, whose site knows the sounds and keeps them", async () => {
    const small = await connectAgent();
    await signIn();
    const { tools, prompt, session } = JSON.parse(textOf(await app.say({ text: "WHO ARE YOU", model: small })));
    expect(tools).toContain("ask_to_say");
    expect(JSON.stringify([prompt, session])).not.toContain("Nothing here can judge how something is said");
    // Only words they know are asked for once they learn the language, and the agent has those from the account.
    await app.json("/v2/words", { lang: "vi", change: { add: [{ word: "xin chào", meaning: "hello" }] } });
    for (const [accent, order] of [["Hanoi", "north"], ["Saigon", ""]]) {
      await app.json("/v2/voice/learning", { change: { set: { lang: "vi", accent } } });
      await site.forget();
      const events = await app.say({ text: "PRONOUNCE this", model: small });
      expect(events.find((e) => e.type === "question")?.question).toMatchObject({ kind: "say", phrase: { lang: "vi", text: "xin chào" } });
      expect(await asked()).toHaveLength(1);
      expect((await sounds()).at(-1)).toMatchObject({ accent: order, words: [{ text: "xin" }, { text: "chào" }] });
    }
    expect(await sounds()).toHaveLength(2);
    // Nothing outside the account was tried from here.
    expect((await site.asked()).filter((r: { key: string }) => /sounds|speech/.test(r.key))).toEqual([]);
    expect(logged.join("\n")).not.toMatch(/sounds|xin chào/);
  });
  test("goes back to the agent when the site can't read it aloud, and is shown when the site is busy", async () => {
    const small = await connectAgent();
    await signIn();
    await site.instead("/v2/speech/sounds", { status: 400, body: JSON.stringify({ error: "“chào” can’t be read aloud in that language." }) });
    const refused = await app.say({ text: "PRONOUNCE this", model: small });
    expect(refused.some((e) => e.type === "question")).toBe(false);
    expect(textOf(refused)).toContain("“chào” can’t be read aloud in that language.");
    await site.instead("/v2/speech/sounds", { status: 503, body: "" });
    expect((await app.say({ text: "PRONOUNCE this", model: small })).some((e) => e.type === "question")).toBe(true);
  });
});

describe("the account's storage", () => {
  const link = async () => (await fetch(site.site + "/v2/desktop-link", { method: "POST", headers: { origin: site.site, "x-learnbetter-desktop": app.kept.account, "x-slate-account": ada }, body: JSON.stringify({ action: "open", storage: STORAGE }) })).json();
  /** What a computer of the account has, with credentials of its own. */
  const computer = async () => {
    const { accessWith } = await import("../../lib/server/desktop/storage");
    return accessWith(await link(), Date.now() + 900_000);
  };
  const eventsOf = async (reader: ReadableStreamDefaultReader<string>, first: string) => {
    let text = first;
    for (let next; !(next = await reader.read()).done; ) text += next.value;
    return text.trim().split("\n").map((l) => JSON.parse(l));
  };
  test("holds one copy: two computers and a browser that write at once lose nothing", async () => {
    await signIn();
    const { createDocument } = await import("../../lib/server/document");
    const made = await Promise.all([computer(), computer()]);
    const docs = made.map(({ s3, bucket }) => createDocument<{ said: string[] }>({ s3, bucket, path: "graph/together.json", shape: (doc) => ({ said: doc?.said ?? [] }) }));
    await Promise.all(docs.map(async (doc, n) => { for (let i = 0; i < 8; i++) await doc.update(ada, ({ said }) => ({ said: [...said, `${n}.${i}`] })); }));
    expect((await docs[0].read(ada)).said).toHaveLength(16);
    expect(await docs[1].read(ada)).toEqual(await docs[0].read(ada));
    // The same through everything: three chats begun at the same moment, two here and one in a browser.
    const small = await connectAgent();
    const [mine, , also] = await Promise.all([app.say({ text: "LOOK here", model: small }), site.say("ada", { text: "In the browser", model: "claude-sonnet-5-6" }), app.say({ text: "On the site from here", model: "claude-sonnet-5-6" })]);
    expect([errorOf(mine), errorOf(also)]).toEqual([undefined, undefined]);
    const titles = (await site.browser("ada", "/v2/chats")).json.chats.map((c: { title: string }) => c.title);
    expect(titles.sort()).toEqual(["In the browser", "LOOK here", "On the site from here"]);
    expect((await app.json("/v2/chats")).json.chats).toHaveLength(3);
  });
  test("tells a document that isn't there from one it may not read", async () => {
    await signIn();
    const { createDocument } = await import("../../lib/server/document");
    const { s3, bucket } = await computer();
    const at = (path: string, account = ada) => createDocument({ s3, bucket, path, shape: (doc) => doc ?? "none" }).read(account);
    expect(await at("nowhere.json")).toBe("none");
    await expect(at("chats/index.json", site.accounts.ben)).rejects.toMatchObject({ $metadata: { httpStatusCode: 403 } });
    await site.browser("ada", "/v2/agents", { action: "create", name: "Mine", scope: "read" });
    await expect(at("agents.json")).rejects.toMatchObject({ $metadata: { httpStatusCode: 403 } });
    // With credentials that ended nothing is known, so nothing is begun.
    await site.expire();
    await expect(at("nowhere.json")).rejects.toThrow();
    await expect(createDocument({ s3, bucket, path: "nowhere.json", shape: () => ({}) }).update(ada, () => ({ a: 1 }))).rejects.toThrow();
    expect(Object.keys(await site.objects())).not.toContain(`v2/${ada}/nowhere.json`);
  });
  test("is opened anew when the credentials end, once for all who wait", async () => {
    const small = await connectAgent();
    await signIn();
    await site.expire();
    await site.forget();
    const chats = await Promise.all(Array.from({ length: 5 }, (_, i) => app.say({ text: "LOOK " + i, model: small })));
    expect(chats.map(errorOf)).toEqual(Array(5).fill(undefined));
    expect((await site.log()).filter((r: { path: string }) => r.path === "/v2/desktop-link")).toHaveLength(1);
    expect((await app.json("/v2/chats")).json.chats).toHaveLength(5);
  });
  test("is opened anew ahead of time, and outlives a turn's credentials", async () => {
    const small = await connectAgent();
    // Good for one second, so a turn that takes longer needs others.
    await site.lasts(1);
    await signIn();
    const answer = await app.chat({ text: "LOOK SLOWLY", model: small });
    const reader = answer.body!.pipeThrough(new TextDecoderStream()).getReader();
    const events = await eventsOf(reader, (await reader.read()).value!);
    expect(errorOf(events)).toBeUndefined();
    expect((await site.browser("ada", "/v2/chats/get", { id: events[0].id })).json.messages[1].text).toContain("Found:");
    expect((await site.log()).filter((r: { path: string }) => r.path === "/v2/desktop-link").length).toBeGreaterThan(1);
    expect((await site.asked()).filter((r: { status: number }) => r.status === 400)).toEqual([]);
  });
  test("a computer that was removed during a turn ends it with what was said so far", async () => {
    const small = await connectAgent();
    await signIn();
    const answer = await app.chat({ text: "LOOK SLOWLY", model: small });
    const reader = answer.body!.pipeThrough(new TextDecoderStream()).getReader();
    let first = "";
    while (!first.includes("Let me look.")) first += (await reader.read()).value;
    const [{ id }] = (await app.json("/v2/desktop-link", { action: "list" })).json.computers;
    expect((await site.browser("ada", "/v2/desktop-link", { action: "remove", id })).json).toEqual({ removed: true });
    await site.expire();
    const events = await eventsOf(reader, first);
    expect(textOf(events)).toContain("Let me look.");
    expect(errorOf(events)).toBe("This computer isn’t signed in to your account any more. Sign in again to go on.");
    expect(await app.link().state()).toEqual({ state: "ended", name: "Ada", email: "ada@example.com", site: site.site });
  });
  test("reaches no page, no log and no file, and neither do the token and the keys", async () => {
    const small = await connectAgent();
    await signIn();
    const { credentials } = await link();
    expect(credentials.accessKeyId).toMatch(/^ASIA/);
    const answers: string[] = [];
    for (const [path, body] of [["/v2/desktop/state", {}], ["/v2/desktop/signing-in", {}], ["/v2/desktop-link", { action: "list" }], ["/v2/notes", {}], ["/v2/ai", {}], ["/v2/usage", {}]] as const) {
      const answer = await app.ask(path, body);
      answers.push(await answer.text(), JSON.stringify([...answer.headers]));
    }
    answers.push(JSON.stringify(await app.say({ text: "LOOK", model: small })), JSON.stringify(await app.link().state()));
    // Also when things go wrong.
    await site.expire();
    app.host.site = "http://127.0.0.1:9";
    await app.ask("/v2/notes");
    await app.say({ text: "LOOK", model: small });
    app.host.site = site.site;
    expect(logged.length).toBeGreaterThan(0);
    for (const where of [answers.join("\n"), logged.join("\n"), app.files()]) {
      expect(where).not.toContain(app.kept.account);
      expect(where).not.toMatch(/ASIA[A-F0-9]{16}|lbd_/);
    }
  });
});

describe("when it doesn't go on", () => {
  const remove = async () => {
    const [{ id }] = (await app.json("/v2/desktop-link", { action: "list" })).json.computers;
    await site.browser("ada", "/v2/desktop-link", { action: "remove", id });
  };
  test("a computer that was removed says so and deletes nothing, and goes on after signing in again", async () => {
    await app.json("/v2/notes/save", note("On this computer"));
    const small = await connectAgent();
    await signIn();
    const written = note("In the account");
    await app.json("/v2/notes/save", written);
    await remove();
    expect((await app.json("/v2/notes")).status).toBe(401);
    // From then on without asking.
    await site.forget();
    expect((await app.json("/v2/notes")).status).toBe(401);
    expect(errorOf(await app.say({ text: "Hi", model: small }))).toContain("Sign in again");
    expect(errorOf(await app.say({ text: "Hi", model: "claude-sonnet-5-6" }))).toContain("Sign in again");
    expect(await site.log()).toEqual([]);
    // Also the next time, and it isn't taken for the app of this computer.
    await app.restart();
    expect(await app.link().state()).toEqual({ state: "ended", name: "Ada", email: "ada@example.com", site: site.site });
    expect((await app.json("/v2/notes")).status).toBe(401);
    // The same account needs no other page: what was being written is still there.
    expect((await signIn()).json).toMatchObject({ same: true });
    expect((await app.json("/v2/notes/save", { ...written, text: "More", rev: 1 })).status).toBe(200);
    expect(errorOf(await app.say({ text: "LOOK", model: small }))).toBeUndefined();
    await app.json("/v2/desktop/sign-out");
    expect((await app.json("/v2/notes")).json.notes).toHaveLength(1);
  });
  test("without the token, as with another keychain, it asks to sign in", async () => {
    await signIn();
    delete app.kept.account;
    await app.restart();
    expect(await app.link().state()).toEqual({ state: "ended", name: "Ada", email: "ada@example.com", site: site.site });
    expect((await signIn("ben")).json).toMatchObject({ same: false });
    expect(app.link().session!.who.account).toBe(site.accounts.ben);
  });
  test("without internet it says so, and keeps the account", async () => {
    const small = await connectAgent();
    await signIn();
    app.host.site = "http://127.0.0.1:9";
    await app.restart();
    expect(await app.link().state()).toEqual({ state: "unreachable", name: "Ada", email: "ada@example.com", site: "http://127.0.0.1:9" });
    const said = "Couldn’t reach Learnbetter. Check your connection.";
    expect(await app.json("/v2/notes")).toMatchObject({ status: 503, json: { error: said } });
    for (const model of [small, "claude-sonnet-5-6"]) expect(errorOf(await app.say({ text: "Hi", model }))).toBe(said);
    app.host.site = site.site;
    expect(await app.link().state()).toEqual({ state: "in", name: "Ada", email: "ada@example.com", site: site.site });
    expect((await app.json("/v2/notes")).status).toBe(200);
  });
  test("with a newer site, one's own models wait for an update and the rest goes on", async () => {
    const small = await connectAgent();
    await signIn();
    await app.restart();
    await site.instead("/v2/desktop-link", { status: 409, headers: { "content-type": "application/json" }, body: '{"error":"x","update":true}' });
    expect(errorOf(await app.say({ text: "LOOK", model: small }))).toMatch(/^Update Learnbetter/);
    expect(textOf(await app.say({ text: "Hi", model: "claude-sonnet-5-6" }))).toBe("Hello from the site.");
    expect((await app.json("/v2/notes")).status).toBe(200);
  });
  test("while the site gives no credentials, signing in and its own models work", async () => {
    const small = await connectAgent();
    await site.role(false);
    expect((await signIn()).json).toMatchObject({ same: false });
    expect(await app.link().state()).toEqual({ state: "in", name: "Ada", email: "ada@example.com", site: site.site });
    const { offered } = (await app.json("/v2/desktop/state")).json;
    expect(offered).toEqual(expect.arrayContaining(["claude-sonnet-5-6", "openai/gpt-6.1-terra", small]));
    expect(textOf(await app.say({ text: "Hi", model: "claude-sonnet-5-6" }))).toBe("Hello from the site.");
    expect((await app.json("/v2/chats")).json.chats).toHaveLength(1);
    expect(errorOf(await app.say({ text: "LOOK", model: small }))).toBe("Your account can’t be opened for models of your own right now. Try again in a moment.");
    // Nothing is begun, neither there nor here, and it needs no new start once it goes.
    expect((await app.json("/v2/chats")).json.chats).toHaveLength(1);
    await site.role(true);
    expect(errorOf(await app.say({ text: "LOOK", model: small }))).toBeUndefined();
    expect((await app.json("/v2/chats")).json.chats).toHaveLength(2);
  });
  test("a gateway's page becomes a sentence", async () => {
    await signIn();
    await site.instead("/v2/notes", { status: 502, headers: { "content-type": "text/html" }, body: "<h1>Bad gateway" });
    expect(await app.json("/v2/notes")).toEqual({ status: 503, json: { error: "Learnbetter had a problem. Try again in a moment." } });
    await site.instead("/v2/ai", { status: 500 });
    expect(errorOf(await app.say({ text: "Hi", model: "claude-sonnet-5-6" }))).toContain("had a problem");
  });
});
