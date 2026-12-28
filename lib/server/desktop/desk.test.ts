import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { setOwnModels } from "@/lib/schema/models";
import { LimitReached } from "../errors";
import { createDesk, type Desk } from "./desk";
import { setHost, type Host } from "./host";

const script = join(import.meta.dirname, "../../../tests/support/acp-agent.mjs");
const command = `"${process.execPath}" "${script}"`;
const KEY = "sk-secret-0123456789";
let folder: string;
let host: Host;
let desk: Desk;
let kept: Record<string, string>[];
let answer: (path: string, response: ServerResponse) => void;
let sent: { path: string; key?: string; body: any }[];
let at: string;
const server = createServer(async (request, response) => {
  let body = "";
  for await (const part of request) body += part;
  sent.push({ path: request.url!, key: (request.headers["x-api-key"] ?? request.headers.authorization) as string, body: body && JSON.parse(body) });
  answer(request.url!, response);
});
beforeEach(async () => {
  [kept, sent] = [[], []];
  folder = mkdtempSync(join(tmpdir(), "learnbetter-desk-"));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  answer = (path, response) => {
    response.setHeader("content-type", "application/json");
    if (path.startsWith("/v1/models")) return void response.end(JSON.stringify({ data: [{ id: "small" }, { id: "large" }], has_more: false }));
    if (path === "/v1/key") return void response.end(JSON.stringify({ data: { limit_remaining: 4.5 } }));
    response.setHeader("content-type", "text/event-stream");
    if (path === "/v1/chat/completions") return void response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: "Hi" } }] })}\n\n`);
    const events = [
      { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "x", content: [], usage: { input_tokens: 1000, output_tokens: 0 } } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hi" } },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1000 } },
      { type: "message_stop" },
    ];
    response.end(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""));
  };
  host = { folder, version: "1", keychain: { secure: true, name: "Test" }, keys: {}, keep: async (keys) => void kept.push(keys), site: "http://127.0.0.1:9", open: () => {}, front: () => {} };
  open();
});
afterEach(async () => {
  await desk.close();
  setOwnModels([]);
  await new Promise((r) => (server.closeAllConnections(), server.close(r)));
  rmSync(folder, { recursive: true, force: true });
});
const open = () => {
  setHost(host);
  desk = createDesk({ anthropic: at, openrouter: at });
};
const say = async (ai: Desk["chat"], model: string) => (await ai.beta.messages.stream({ model, max_tokens: 10, messages: [{ role: "user", content: "Hi" }] } as any).finalMessage()) as any;
const files = () => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => readFileSync(join(f.parentPath, f.name), "utf8")).join("\n");
const refuse = (status: number, body = {}) => (answer = (_, response) => void response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body)));

describe("a key", () => {
  test("is tried for nothing, locked away, used, and seen by nobody", async () => {
    await desk.connect({ kind: "anthropic", key: KEY });
    expect(sent).toMatchObject([{ path: "/v1/models?limit=1", key: "Bearer " + KEY }]);
    const state = await desk.state();
    expect(state).toMatchObject({ connections: [{ kind: "anthropic", key: "kept" }], searches: true, background: { choice: "auto", now: "Claude Haiku and Sonnet", costs: true } });
    expect(state.offered).toContain("claude-opus-5-6");
    expect(state.offered.every((m) => m.startsWith("claude-"))).toBe(true);
    expect(JSON.stringify(state) + files()).not.toContain(KEY);
    expect(Object.values(kept[0])).toEqual([KEY]);
    expect((await say(desk.chat, "claude-opus-5-6")).content).toEqual([expect.objectContaining({ text: "Hi" })]);
    expect(sent.at(-1)).toMatchObject({ path: expect.stringContaining("/v1/messages"), key: "Bearer " + KEY });
  });
  test("that is wrong connects nothing", async () => {
    refuse(401);
    await expect(desk.connect({ kind: "anthropic", key: KEY })).rejects.toThrow("didn’t accept this key");
    expect(kept).toEqual([]);
    expect((await desk.state()).connections).toEqual([]);
  });
  test("without credit says so, when it is tried or used", async () => {
    answer = (_, response) => void response.end(JSON.stringify({ data: { limit_remaining: 0 } }));
    await expect(desk.test({ kind: "openrouter", key: KEY })).rejects.toThrow("no credit left");
    answer = (path, response) => void (path === "/v1/key" ? response.end(JSON.stringify({ data: {} })) : response.writeHead(402, { "content-type": "application/json" }).end("{}"));
    await desk.connect({ kind: "openrouter", key: KEY });
    await expect(say(desk.chat, "openai/gpt-6-luna")).rejects.toThrow("no credit left");
    expect(sent.at(-1)!.key).toBe("Bearer " + KEY);
  });
  test("isn't stored without a keychain before the person agreed", async () => {
    host.keychain = { secure: false, name: "none" };
    await expect(desk.connect({ kind: "anthropic", key: KEY })).rejects.toThrow("no-keychain");
    expect(kept).toEqual([]);
    expect((await desk.state()).connections).toEqual([]);
    await desk.connect({ kind: "anthropic", key: KEY, store: "session" });
    expect(kept).toEqual([{}]);
    expect((await desk.state()).connections[0].key).toBe("session");
    // The next time the app is opened, it has to be given again.
    open();
    expect((await desk.state()).connections[0].key).toBe("none");
    await expect(say(desk.chat, "claude-opus-5-6")).rejects.toThrow("isn’t here any more");
  });
  test("goes when its connection does", async () => {
    await desk.connect({ kind: "anthropic", key: KEY });
    await desk.remove((await desk.state()).connections[0].id);
    expect(kept.at(-1)).toEqual({});
    await expect(say(desk.chat, "claude-opus-5-6")).rejects.toThrow("No model is connected yet");
  });
  test("goes only to the address it was given for", async () => {
    await desk.connect({ kind: "openai", url: at + "/v1", name: "Home", models: ["small"], key: KEY });
    const { id } = (await desk.state()).connections[0];
    sent = [];
    await expect(desk.test({ id, url: "http://localhost:1/v1" })).rejects.toThrow("give the key again");
    expect(sent).toEqual([]);
  });
});

describe("a service at an address", () => {
  test("needs no key, has the models that were chosen, and costs nothing at home", async () => {
    expect(await desk.test({ kind: "openai", url: at + "/v1" })).toEqual({ note: "", found: ["large", "small"] });
    await desk.connect({ kind: "openai", url: at + "/v1", name: "Home", models: ["small"] });
    const { offered, own, background, searches } = await desk.state();
    expect(own).toMatchObject([{ name: "small", maker: "Home", price: "free", sees: false, efforts: [] }]);
    expect(offered).toEqual([own[0].id]);
    expect([background.now, searches]).toEqual(["small (Home)", false]);
    expect(await say(desk.chat, own[0].id)).toMatchObject({ content: [{ text: "Hi" }], usage: { cost: 0 } });
    expect(desk.unpaid(own[0].id)).toBe(true);
    // It works in the background too, for what was made for Claude.
    expect(await say(desk.work, "claude-haiku-5-5")).toMatchObject({ usage: { cost: 0 } });
    expect(sent.at(-1)!.body.model).toBe("small");
    expect(desk.unpaid()).toBe(true);
  });
  test("is refused with a model it doesn't have", async () => {
    await expect(desk.connect({ kind: "openai", url: at + "/v1", models: ["none"] })).rejects.toThrow("no model called “none”. It has large, small.");
    await expect(desk.connect({ kind: "openai", url: at + "/v1", models: [] })).rejects.toThrow("at least one");
  });
});

describe("an agent", () => {
  test("is connected without asking it anything, and answers", async () => {
    await desk.connect({ kind: "agent", agent: "custom", name: "Mine", command });
    const { own, connections } = await desk.state();
    expect(connections).toMatchObject([{ kind: "agent", name: "Mine", key: "none", models: [{ name: "Small" }, { name: "Large" }] }]);
    expect(own[1]).toMatchObject({ name: "Large", maker: "Mine", price: "plan", efforts: ["low", "high"], sees: true });
    const said = await desk.chat.beta.messages.stream({ model: own[1].id, max_tokens: 9, tools: [{ name: "search_graph", input_schema: {} }], messages: [{ role: "user", content: "LOOK" }] } as any).finalMessage();
    expect(said.stop_reason).toBe("tool_use");
  });
  test("that isn't there says so", async () => {
    await expect(desk.connect({ kind: "agent", agent: "custom", command: "no-such-agent acp" })).rejects.toThrow("no program called “no-such-agent”");
    await expect(desk.connect({ kind: "agent", agent: "custom", command: "" })).rejects.toThrow("Give the command");
  });
});

describe("who works in the background", () => {
  test("is chosen, or whoever costs least extra, and what it cost is counted by its own price", async () => {
    await desk.connect({ kind: "openrouter", key: KEY });
    expect((await say(desk.work, "claude-haiku-5-5")).usage.cost).toBeCloseTo((1000 * 0.1 + 1000 * 0.5) / 1e6);
    expect(sent.at(-1)!.body.model).toBe("openai/gpt-6-luna");
    expect(desk.unpaid()).toBe(false);
    await desk.connect({ kind: "openai", url: at + "/v1", models: ["small"] });
    await say(desk.work, "claude-sonnet-5-6");
    expect(sent.at(-1)!.body.model).toBe("small");
    desk.set({ background: "openai/gpt-6.1-terra" });
    await say(desk.work, "claude-sonnet-5-6");
    expect(sent.at(-1)!.body).toMatchObject({ model: "openai/gpt-6.1-terra" });
    expect(sent.at(-1)!.body.fallbacks).toBeUndefined();
    expect(() => desk.set({ background: "claude-opus-5-6" })).toThrow("isn’t connected");
  });
  test("is by itself never the key while something without extra cost is there", async () => {
    await desk.connect({ kind: "anthropic", key: KEY });
    expect((await desk.state()).background).toMatchObject({ now: "Claude Haiku and Sonnet", costs: true });
    await desk.connect({ kind: "agent", agent: "custom", name: "Mine", command });
    const [small, large] = (await desk.state()).own;
    expect((await desk.state()).background).toMatchObject({ now: "Small (Mine)", costs: false });
    // The model of the last chat, unless that is billed.
    await desk.chat.beta.messages.stream({ model: large.id, max_tokens: 9, messages: [{ role: "user", content: "Hi" }] } as any).finalMessage().catch(() => {});
    expect((await desk.state()).background).toMatchObject({ now: "Large (Mine)", costs: false });
    await say(desk.chat, "claude-opus-5-6");
    expect((await desk.state()).background).toMatchObject({ now: "Small (Mine)", costs: false });
    expect(desk.unpaid()).toBe(true);
    desk.set({ background: "claude-opus-5-6" });
    expect((await desk.state()).background).toMatchObject({ choice: "claude-opus-5-6", now: "Opus 5.6", costs: true });
    expect(small.price).toBe("plan");
  });
  test("stops altogether when nothing is connected", async () => {
    await expect(say(desk.work, "claude-haiku-5-5")).rejects.toBeInstanceOf(LimitReached);
  });
});

describe("next to the models of an account", () => {
  test("a key's are told apart by whose they are, and answer as before", async () => {
    await desk.connect({ kind: "anthropic", key: KEY });
    const { id } = (await desk.state()).connections[0];
    const mine = `own:${id}/claude-opus-5-6`;
    expect(desk.menu()).toMatchObject({ own: [] });
    desk.signedIn({ models: false });
    const { offered, here, own } = await desk.state();
    expect(offered).toEqual([...offered.filter((m) => m.startsWith("claude-")), ...here]);
    expect(here).toContain(mine);
    expect(here.every((m) => m.startsWith("own:"))).toBe(true);
    expect(own.find((m) => m.id === mine)).toMatchObject({ name: "Opus 5.6", maker: "Your Anthropic key", price: "known", sees: true });
    // What it can fall back on goes along as for the account's own Claude.
    await say(desk.chat, mine);
    expect(sent.at(-1)).toMatchObject({ key: "Bearer " + KEY, body: { model: "claude-opus-5-6" } });
    expect(sent.at(-1)!.body.fallbacks).toBeTruthy();
    // It is billed, also by that name.
    expect(desk.unpaid(mine)).toBe(false);
    desk.set({ background: mine });
    expect((await desk.state()).background).toMatchObject({ choice: mine, costs: true });
    desk.signedIn(undefined);
    expect(await desk.state()).toMatchObject({ own: [], background: { choice: "claude-opus-5-6" } });
  });
  test("all of the account's are there where it has them", async () => {
    desk.signedIn({ models: true });
    expect(desk.menu().offered).toContain("openai/gpt-6-luna");
    desk.signedIn({ models: false });
    expect(desk.menu().offered).not.toContain("openai/gpt-6-luna");
    expect((await desk.state()).here).toEqual([]);
  });
});

test("what is connected, and the limit, are there the next time", async () => {
  await desk.connect({ kind: "openai", url: at + "/v1", name: "Home", models: ["small"] });
  desk.set({ budgetUsd: 5 });
  for (const wrong of [-1, NaN, "5", 1e9]) expect(() => desk.set({ budgetUsd: wrong })).toThrow("amount");
  open();
  expect(await desk.state()).toMatchObject({ budgetUsd: 5, connections: [{ name: "Home" }] });
});

test("a list that can't be read is put aside, not written over", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  writeFileSync(join(folder, "connections.json"), "{oops");
  open();
  expect((await desk.state()).connections).toEqual([]);
  expect(readFileSync(join(folder, "connections.json.unreadable"), "utf8")).toBe("{oops");
  log.mockRestore();
});
