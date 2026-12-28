import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { addressOf, isNear, modelsAt, openAi, problem, toChat, toResponses } from "./openai";

/** A service that says what each test wants, and keeps what it was sent. */
let answer: (body: any, request: IncomingMessage, response: ServerResponse) => void;
let sent: { path: string; key?: string; body: any }[];
let url: string;
const server = createServer(async (request, response) => {
  let body = "";
  for await (const part of request) body += part;
  sent.push({ path: request.url!, key: request.headers.authorization, body: body && JSON.parse(body) });
  answer(body && JSON.parse(body), request, response);
});
beforeEach(async () => {
  sent = [];
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});
afterEach(() => new Promise((r) => (server.closeAllConnections(), server.close(r))));
const stream = (response: ServerResponse, events: object[]) => {
  response.writeHead(200, { "content-type": "text/event-stream" });
  // In pieces that end anywhere, as a network gives them.
  const all = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("") + "data: [DONE]\n\n";
  for (let i = 0; i < all.length; i += 17) response.write(all.slice(i, i + 17));
  response.end();
};
const fails = (status: number, error: object) => (answer = (_, __, response) => void response.writeHead(status).end(JSON.stringify({ error })));

async function ask(more: Record<string, unknown> = {}, service: Partial<{ url: string; sees: boolean; key: string }> = {}) {
  const at = { name: "Here", url, key: "k", sees: true, ...service };
  const heard: string[] = [];
  const json: string[] = [];
  const s = openAi(() => at, "small").beta.messages.stream({ model: "own:k/small", max_tokens: 50, system: [{ type: "text", text: "Teach." }], messages: [{ role: "user", content: "Hi" }], ...more } as any);
  s.on("text", (t: string) => heard.push(t));
  s.on("streamEvent", (e: any) => e.type === "content_block_delta" && json.push(e.delta.partial_json));
  const message: any = await s.finalMessage();
  return { ...message, heard: heard.join(""), json: json.join("") };
}
const TOOL = { name: "search_graph", description: "Search", input_schema: { type: "object", properties: {} } };

describe("a reply", () => {
  test("is heard while it comes, with its tools and what it used", async () => {
    answer = (_, __, response) =>
      stream(response, [
        { choices: [{ delta: { role: "assistant", content: "Let " } }] },
        { choices: [{ delta: { content: "me look." } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "search_graph", arguments: '{"que' } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'ry":"primes"}' } }] } }] },
        { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
        { choices: [], usage: { prompt_tokens: 10, completion_tokens: 4, prompt_tokens_details: { cached_tokens: 6 } } },
      ]);
    const said = await ask({ tools: [TOOL, { type: "custom_without_schema", name: "x" }] });
    expect(said).toMatchObject({ stop_reason: "tool_use", heard: "Let me look.", json: '{"query":"primes"}', content: [{ type: "text", text: "Let me look." }, { type: "tool_use", id: "c1", name: "search_graph", input: { query: "primes" } }], usage: { input_tokens: 4, output_tokens: 4, cache_read_input_tokens: 6, cost: 0 } });
    expect(sent[0]).toMatchObject({ path: "/v1/chat/completions", key: "Bearer k", body: { model: "small", stream: true, messages: [{ role: "system", content: "Teach." }, { role: "user", content: "Hi" }] } });
    expect(sent[0].body.tools).toHaveLength(1);
  });
  test("leaves out what a model at home thinks aloud", async () => {
    answer = (_, __, response) => stream(response, ["<thi", "nk>Hmm, 7 < 9", "</think>\n\n", "Seven."].map((content) => ({ choices: [{ delta: { content } }] })));
    expect((await ask()).heard).toBe("Seven.");
    answer = (_, __, response) => stream(response, ["<", "b> is a tag"].map((content) => ({ choices: [{ delta: { content } }] })));
    expect((await ask()).heard).toBe("<b> is a tag");
  });
  test("that was cut off says so, and input that isn't JSON is empty", async () => {
    answer = (_, __, response) => stream(response, [{ choices: [{ delta: { content: "One" }, finish_reason: "length" }] }]);
    expect((await ask()).stop_reason).toBe("max_tokens");
    answer = (_, __, response) => stream(response, [{ choices: [{ delta: { tool_calls: [{ index: 0, id: "c", function: { name: "a", arguments: "{oops" } }] } }] }]);
    expect((await ask({ tools: [TOOL] })).content[0].input).toEqual({});
  });
  test("in a set shape is asked for as such", async () => {
    answer = (_, __, response) => stream(response, [{ choices: [{ delta: { content: '{"a":1}' } }] }]);
    await ask({ output_config: { format: { type: "json_schema", schema: { type: "object" } } } });
    expect(sent[0].body.response_format).toMatchObject({ type: "json_schema", json_schema: { schema: { type: "object" } } });
  });
  test("can't search the web, in the words the app understands", async () => {
    await expect(ask({ tools: [{ type: "web_search_20260318", name: "web_search" }] })).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/web.?search/) });
    expect(sent).toEqual([]);
  });
});

describe("OpenAI itself", () => {
  test("is asked through Responses, keeps nothing, and its price is known", async () => {
    const real = fetch;
    let to = "";
    vi.stubGlobal("fetch", (at: string, init: RequestInit) => ((to = at), real(at.replace("https://api.openai.com/v1", url), init)));
    answer = (_, __, response) =>
      stream(response, [
        { type: "response.output_text.delta", delta: "Hi. " },
        { type: "response.output_item.added", item: { type: "function_call", call_id: "c1", name: "search_graph" } },
        { type: "response.function_call_arguments.delta", delta: '{"query":"a"}' },
        { type: "response.completed", response: { usage: { input_tokens: 1_000, output_tokens: 1_000, input_tokens_details: { cached_tokens: 0 } } } },
      ]);
    const s = openAi(() => ({ name: "OpenAI", url: "https://api.openai.com/v1", key: "k", sees: true }), "gpt-6.2-sol").beta.messages.stream({ model: "own:k/gpt-6.2-sol", max_tokens: 50, system: "Teach.", tools: [TOOL], messages: [{ role: "user", content: "Hi" }], output_config: { effort: "low" } } as any);
    const message: any = await s.finalMessage();
    vi.unstubAllGlobals();
    expect(to).toBe("https://api.openai.com/v1/responses");
    expect(sent[0].body).toMatchObject({ store: false, instructions: "Teach.", reasoning: { effort: "low" }, tools: [{ type: "function", name: "search_graph" }] });
    expect(message).toMatchObject({ stop_reason: "tool_use", content: [{ text: "Hi. " }, { id: "c1", input: { query: "a" } }] });
    expect(message.usage.cost).toBeCloseTo(0.012);
  });
});

test("the conversation in both languages", () => {
  const picture = { type: "image", source: { type: "base64", media_type: "image/png", data: "AA" } };
  const params: any = { system: "S", messages: [{ role: "user", content: [picture, { type: "text", text: "What is it?" }] }, { role: "assistant", content: [{ type: "text", text: "Wait." }, { type: "tool_use", id: "1", name: "a", input: { b: 1 } }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "1", content: "c", is_error: true }, { type: "text", text: "And?" }] }] };
  expect(toChat(params, true)).toEqual([
    { role: "system", content: "S" },
    { role: "user", content: [{ type: "image_url", image_url: { url: "data:image/png;base64,AA" } }, { type: "text", text: "What is it?" }] },
    { role: "assistant", content: "Wait.", tool_calls: [{ id: "1", type: "function", function: { name: "a", arguments: '{"b":1}' } }] },
    { role: "tool", tool_call_id: "1", content: "Error: c" },
    { role: "user", content: "And?" },
  ]);
  expect(toChat(params, false)[1].content).toMatch(/can’t see.*\n\nWhat is it\?/);
  expect(toResponses(params, true).map((i) => i.type + (i.role ?? ""))).toEqual(["messageuser", "messageassistant", "function_call", "function_call_output", "messageuser"]);
});

describe("trouble is said plainly", () => {
  test.each([
    [401, { code: "invalid_api_key" }, "didn’t accept the key"],
    [402, {}, "no credit left"],
    [429, { code: "insufficient_quota" }, "no credit left"],
    [404, { code: "model_not_found", message: "The model `small` does not exist" }, "has no model called “small”"],
    [404, {}, "Nothing answers at that address"],
    [429, {}, "is busy"],
  ])("%i %o", async (status, error, said) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    fails(status, error);
    await expect(ask()).rejects.toThrow(said);
    log.mockRestore();
  });
  test("nobody there", async () => {
    await expect(ask({}, { url: "http://127.0.0.1:9/v1" })).rejects.toThrow("Is it running?");
  });
  test("the key never goes elsewhere", async () => {
    answer = (_, __, response) => void response.writeHead(307, { location: url + "/other" }).end();
    await expect(ask()).rejects.toThrow();
    expect(sent).toHaveLength(1);
  });
  test("credit by any other name", () => expect(problem({ name: "X", url: "" }, 400, '{"error":{"type":"billing_error"}}')).toContain("no credit"));
});

test("only models one can talk with are listed", async () => {
  answer = (_, __, response) => void response.end(JSON.stringify({ data: [{ id: "z" }, { id: "nomic-embed-text" }, { id: "whisper-1" }, { id: "a" }] }));
  expect(await modelsAt({ name: "Here", url, sees: false })).toEqual(["a", "z"]);
  expect(sent[0]).toMatchObject({ path: "/v1/models", key: undefined });
  answer = (_, __, response) => void response.end("<html>");
  await expect(modelsAt({ name: "Here", url, sees: false })).rejects.toThrow("/v1");
});

test("an address is one that is safe to give a key", () => {
  expect(addressOf(" http://localhost:11434/v1/ ")).toBe("http://localhost:11434/v1");
  expect(addressOf("https://api.example.com/v1/chat/completions")).toBe("https://api.example.com/v1");
  for (const bad of ["", "localhost:1", "file:///etc", "https://a:b@example.com/v1", "https://example.com/v1?x=1"]) expect(() => addressOf(bad), bad).toThrow("Give the address");
  expect(() => addressOf("http://example.com/v1")).toThrow("https://");
  for (const [at, near] of [["http://localhost:1/v1", true], ["http://192.168.1.4:1/v1", true], ["http://172.20.0.2/v1", true], ["http://my.local/v1", true], ["http://10.evil.com/v1", false], ["http://localhost.evil.com/v1", false], ["https://api.openai.com/v1", false]] as const) expect(isNear(at), at).toBe(near);
});
