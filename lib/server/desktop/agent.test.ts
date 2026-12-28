import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createAgent, ourTool, permit, toPrompt, type AgentClient } from "./agent";
import { cleanEnv, words } from "./agents";
import { createToolServer, type ToolServer } from "./tool-server";

const script = join(import.meta.dirname, "../../../tests/support/acp-agent.mjs");
let folder: string;
let tools: ToolServer;
let agent: AgentClient;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "learnbetter-agent-"));
  tools = createToolServer();
});
afterEach(async () => {
  await agent?.close();
  await tools.close();
  rmSync(folder, { recursive: true, force: true });
});
const start = (...flags: string[]) => (agent = createAgent({ name: "Scripted", folder, tools, launch: async () => ({ command: process.execPath, args: [script, ...flags], env: cleanEnv(/^SECRET/) }) }));

const SEARCH = { name: "search_graph", description: "Search", input_schema: { type: "object", properties: { query: { type: "string" } } } };
const ASK = { name: "ask_multiple_choice", description: "Ask", input_schema: { type: "object", properties: {} } };
type Message = { role: "user" | "assistant"; content: any };
/** One request as the app makes it, with what was heard meanwhile. */
async function ask(messages: Message[] | string, more: Record<string, unknown> = {}, signal?: AbortSignal) {
  const stream = agent.ai("large").beta.messages.stream(
    { model: "own:k_1/large", max_tokens: 100, system: "Teach.", tools: [SEARCH, ASK], messages: typeof messages === "string" ? [{ role: "user", content: messages }] : messages, session_id: "c1", output_config: { effort: "high" }, ...more } as any,
    { signal },
  );
  const heard: string[] = [];
  const events: any[] = [];
  stream.on("text", (t: string) => heard.push(t));
  stream.on("streamEvent", (e: any) => events.push(e));
  const message: any = await stream.finalMessage();
  return { ...message, heard, events };
}

describe("a turn", () => {
  test("goes on where it was when a tool's result comes", async () => {
    start();
    const first = await ask("LOOK");
    expect(first).toMatchObject({ stop_reason: "tool_use", content: [{ type: "text", text: "Let me look." }, { type: "tool_use", name: "search_graph", input: { query: "primes" } }] });
    expect(first.heard).toEqual(["Let me look."]);
    const [, call] = first.content;
    const second = await ask([
      { role: "user", content: "LOOK" },
      { role: "assistant", content: first.content },
      { role: "user", content: [{ type: "tool_result", tool_use_id: call.id, content: "two proofs" }, { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } }] },
    ]);
    expect(second).toMatchObject({ stop_reason: "end_turn", content: [{ type: "text", text: " Found: two proofs <image/png>" }], usage: { cost: 0, output_tokens: 7 } });
  });
  test("brings tools that are called together in one round, and says when one failed", async () => {
    start();
    const first = await ask("BOTH");
    const calls = first.content.filter((b: any) => b.type === "tool_use");
    expect(calls.map((c: any) => c.input.query)).toEqual(["a", "b"]);
    const { content } = await ask([{ role: "user", content: "BOTH" }, { role: "assistant", content: calls }, { role: "user", content: [{ type: "tool_result", tool_use_id: calls[0].id, content: "one" }, { type: "tool_result", tool_use_id: calls[1].id, content: "two", is_error: true }] }]);
    expect(content[0].text).toBe("one and two (error)");
  });
  test("ends with a question, whose message is heard while it comes, and the next one begins anew", async () => {
    start();
    const first = await ask("QUIZ");
    expect(first.content).toMatchObject([{ type: "tool_use", name: "ask_multiple_choice", input: { question: "Which is prime?" } }]);
    const json = first.events.filter((e: any) => e.type === "content_block_delta").map((e: any) => e.delta.partial_json).join("");
    expect(json).toBe('{"message":"Try this.');
    const next = await ask([{ role: "user", content: "QUIZ" }, { role: "assistant", content: [{ type: "tool_use", id: "old", name: "ask_multiple_choice", input: {} }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "old", content: "7" }, { type: "text", text: "LOOK" }] }].slice(2) as Message[]);
    expect(next.content[0].text).toBe("Let me look.");
  });
  test("chooses the model and the effort, gives the instructions as such, and nothing of this computer", async () => {
    vi.stubEnv("LEARNBETTER_WINDOW", "s");
    vi.stubEnv("AI_SECRET", "s");
    vi.stubEnv("SECRET_KEY", "s");
    start();
    const { session, options, env, cwd, prompt } = JSON.parse((await ask("WHO ARE YOU")).content[0].text);
    expect(session.systemPrompt).toMatchObject({ mode: "override", content: [{ text: expect.stringContaining("Teach.") }] });
    expect(session.mcpServers).toMatchObject([{ name: "learnbetter", type: "http", url: expect.stringMatching(/^http:\/\/127\.0\.0\.1:/) }]);
    expect(cwd).toContain(join(folder, "empty-"));
    expect(readdirSync(cwd)).toEqual([]);
    expect(env.filter((n: string) => /LEARNBETTER|^AI_|SECRET/.test(n))).toEqual([]);
    expect(prompt[0].text).not.toContain("Teach.");
    expect(options).toEqual({ model: "large", effort: "high", mode: "default" });
    vi.unstubAllEnvs();
  });
  test("tells an agent without instructions of its own kind what they are, and what it can't see", async () => {
    start("--plain", "--blind");
    const { prompt, session } = JSON.parse((await ask([{ role: "user", content: [{ type: "text", text: "WHO ARE YOU" }, { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } }] }])).content[0].text);
    expect(session.systemPrompt).toBeUndefined();
    expect(prompt).toHaveLength(1);
    expect(prompt[0].text).toMatch(/^Your instructions:\n\nTeach\./);
    expect(prompt[0].text).toContain("this model can’t see");
  });
  test("hands an answer in a set shape in through a tool", async () => {
    start();
    const { content } = await ask("HAND IN", { tools: undefined, output_config: { format: { type: "json_schema", schema: { type: "object" } } } });
    expect(JSON.parse(content[0].text)).toEqual({ words: 3 });
  });
  test("works with an agent that reaches tools only through programs", async () => {
    start("--stdio");
    expect((await ask("LOOK")).content[1]).toMatchObject({ name: "search_graph" });
  });
  test("stops when it is given up", async () => {
    start();
    const control = new AbortController();
    const asked = ask("WAIT", {}, control.signal);
    setTimeout(() => control.abort(), 500);
    await expect(asked).rejects.toThrow();
    expect((await ask("LOOK")).content[0].text).toBe("Let me look.");
  });
});

describe("what it may do", () => {
  test("is nothing on the computer: no to a command that names a tool of ours, no files, no terminal", async () => {
    start();
    const { content } = await ask("SHELL");
    expect(JSON.parse(content[0].text)).toEqual([{ outcome: "selected", optionId: "no" }, -32601, -32601]);
  });
  test("ends when it uses a tool of its own without asking", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    start();
    await expect(ask("SNEAK")).rejects.toThrow("used a tool of its own (execute)");
    log.mockRestore();
  });
  test("goes by whole names", () => {
    const names = new Set(["search_graph"]);
    expect(ourTool({ name: "mcp__learnbetter__search_graph" }, names)).toBe("search_graph");
    expect(ourTool({ name: "learnbetter_search_graph" }, names)).toBe("search_graph");
    expect(ourTool({ rawInput: { server: "learnbetter", tool: "search_graph" } }, names)).toBe("search_graph");
    expect(ourTool({ _meta: { "gemini-cli": { mcp: { server_name: "learnbetter", tool_name: "search_graph" } } } }, names)).toBe("search_graph");
    for (const other of [{ title: "mcp__learnbetter__search_graph" }, { name: "Bash", rawInput: { command: "mcp__learnbetter__search_graph" } }, { name: "mcp__other__search_graph" }, { name: "mcp__learnbetter__rm" }, { rawInput: { server: "other", tool: "search_graph" } }, { name: "x mcp__learnbetter__search_graph" }])
      expect(ourTool(other, names), JSON.stringify(other)).toBeUndefined();
  });
  test("is never allowed for good", () => {
    const options = [{ optionId: "a", name: "", kind: "allow_always" as const }];
    expect(permit({ options, toolCall: { toolCallId: "1" } }, true)).toEqual({ outcome: { outcome: "cancelled" } });
    expect(permit({ options, toolCall: { toolCallId: "1" } }, false)).toEqual({ outcome: { outcome: "cancelled" } });
  });
});

describe("trouble is said plainly", () => {
  test.each([
    [["--signed-out"], "LOOK", "isn’t signed in"],
    [[], "LIMIT", "reached a limit of its plan"],
    [["--deaf"], "Hello", "didn’t connect to Learnbetter’s tools"],
    [[], "CRASH", "stopped by itself"],
  ])("%s %s", async (flags, text, said) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    start(...flags);
    await expect(ask(text)).rejects.toThrow(said);
    log.mockRestore();
  });
  test("a program that isn't there", async () => {
    agent = createAgent({ name: "Nobody", folder, tools, launch: async () => ({ command: join(folder, "none"), args: [], env: {} }) });
    await expect(ask("Hello")).rejects.toThrow("couldn’t be started");
  });
});

test("trying one asks nothing and finds its models", async () => {
  start();
  expect(await agent.test()).toEqual({ version: "1.2.3", sees: true, models: [{ id: "small", name: "Small", efforts: ["low", "high"] }, { id: "large", name: "Large", efforts: ["low", "high"] }] });
});

test("nothing is left running, nor any folder", async () => {
  start("--child");
  const { child } = JSON.parse((await ask("WHO ARE YOU")).content[0].text);
  expect(() => process.kill(child, 0)).not.toThrow();
  await agent.close();
  await vi.waitFor(() => expect(() => process.kill(child, 0)).toThrow());
  expect(readdirSync(folder)).toEqual([]);
});

test("the tools answer nobody without the password, no page, and no other session", async () => {
  const one = await tools.open({ tools: [{ name: "a", inputSchema: {} }], listed: () => {}, call: async () => ({ content: [] }) });
  const post = (url: string, headers: Record<string, string>) => fetch(url, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }).then((r) => r.status);
  const two = await tools.open({ tools: [], listed: () => {}, call: async () => ({ content: [] }) });
  expect(await post(one.url, { authorization: "Bearer " + one.password })).toBe(200);
  expect(await post(one.url, {})).toBe(401);
  expect(await post(one.url, { authorization: "Bearer " + two.password })).toBe(401);
  expect(await post(one.url, { authorization: "Bearer " + one.password, origin: "http://localhost:1" })).toBe(401);
  expect(await post(new URL("/", one.url).href, { authorization: "Bearer " + one.password })).toBe(401);
  one.close();
  expect(await post(one.url, { authorization: "Bearer " + one.password })).toBe(401);
});

test("the conversation as a prompt, and a command in words", () => {
  const prompt = toPrompt([{ role: "user", content: "Hi" }, { role: "assistant", content: [{ type: "text", text: "Hello" }, { type: "tool_use", id: "1", name: "a", input: { b: 1 } }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "1", content: "c" }] }], true);
  expect(prompt).toHaveLength(1);
  expect(prompt[0].text).toMatch(/=== user ===\nHi\n=== you ===\nHello\n\[Called a with {"b":1}\]\n=== user ===\n\[Result\]\nc\n\[End of result\]\n=== you \(now\) ===$/);
  expect(words(`node "/a b/c.js" --x='y z' ; rm`)).toEqual(["node", "/a b/c.js", "--x=y z", ";", "rm"]);
});
