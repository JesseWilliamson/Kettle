import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { afterEach, expect, test, vi } from "vitest";
import { effortFor } from "@/lib/schema/models";
import { png } from "@/tests/support/png";
import { createAi, type ChatFeature } from "./ai";
import { createChats } from "./chats";
import { drawingFeature } from "./drawing-feature";
import { createDrawings } from "./drawings";
import { fakeS3 } from "./fakes";
import { momentsFeature } from "./moments";
import { openRouter, withOtherModels } from "./openrouter";
import { keyOf } from "./secret";
import { cost, createUsage } from "./usage";

const account = "ab".repeat(32);
afterEach(() => vi.unstubAllEnvs());

/** OpenRouter, streaming one reply in the shape of Anthropic's API. */
async function router(answer: { status?: number; usd?: number } = {}, featuresOn: (s3: any) => ChatFeature[] = () => []) {
  const sent: any[] = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const part of request) body += part;
    sent.push({ url: request.url, key: request.headers.authorization, own: request.headers["x-api-key"], ...JSON.parse(body) });
    if (answer.status) return response.writeHead(answer.status, { "content-type": "application/json" }).end('{"error":{"message":"no"}}');
    response.writeHead(200, { "content-type": "text/event-stream" });
    const say = (event: any) => response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    say({ type: "message_start", message: { id: "m", type: "message", role: "assistant", content: [], stop_reason: null, usage: { input_tokens: 0, output_tokens: 0 } } });
    say({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
    say({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hello " } });
    say({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "there." } });
    say({ type: "content_block_stop", index: 0 });
    say({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { input_tokens: 1000, output_tokens: 100, cost: answer.usd } });
    say({ type: "message_stop" });
    response.end();
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const client = openRouter({ baseURL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`, maxRetries: 0 });
  const s3 = fakeS3() as any;
  const chats = createChats({ s3, bucket: "b" });
  const usage = createUsage({ s3, bucket: "b" });
  const asked: any[] = [];
  const claude = { beta: { messages: { stream: (params: any) => (asked.push(params), { on() {}, finalMessage: async () => ({ stop_reason: "end_turn", usage: {}, content: [{ type: "text", text: "Hi." }] }) }) } } } as any;
  const ai = createAi({ client: withOtherModels(claude, () => client), chats, graph: {} as any, usage, features: featuresOn(s3) });
  const run = async (input: object) => {
    const events: any[] = [];
    await ai.run(account, input, (e) => events.push(e));
    return events;
  };
  return { sent, asked, run, usage, close: () => server.close() };
}

test("Kimi answers through OpenRouter, which says what it cost", async () => {
  vi.stubEnv("OPENROUTER_API_KEY", "secret");
  const { sent, asked, run, usage, close } = await router({ usd: 0.0123 });
  const events = await run({ text: "Hello", model: "moonshotai/kimi-k3.1-pro", effort: "medium" });
  close();
  expect(asked).toEqual([]);
  expect(sent).toHaveLength(1);
  const [request] = sent;
  expect(request.url).toMatch(/^\/api\/v1\/messages/);
  expect(request.key).toBe("Bearer secret");
  expect(request.own).toBeUndefined();
  expect(request).toMatchObject({ model: "moonshotai/kimi-k3.1-pro", output_config: { effort: "low" }, session_id: events[0].id, provider: { data_collection: "deny" } });
  expect(request).not.toHaveProperty("fallbacks");
  expect(request.system[0].text).toContain("an AI model, Kimi, made by Moonshot AI.");
  expect(request.system[0].text).not.toContain("Anthropic");
  expect(events.filter((e) => e.type === "text").map((e) => e.text).join("")).toBe("Hello there.");
  expect(events.at(-1)).toMatchObject({ type: "done", usd: 0.0123, model: "moonshotai/kimi-k3.1-pro" });
  expect((await usage.load(account)).doc.ai.usd).toBeCloseTo(0.0123);
});

test("Pictures of what was there before go to other makers' models the same way", async () => {
  vi.stubEnv("OPENROUTER_API_KEY", "secret");
  const { sent, asked, run, close } = await router({}, (s3) => [drawingFeature(createDrawings({ s3, bucket: "b" })), momentsFeature]);
  const picture = (w: number) => png(w, 30).toString("base64");
  const turn = { text: "This side", drawing: { images: [{ data: picture(40) }] }, moments: [{ at: 1, on: "board", lost: true, image: picture(31) }, { at: 2, on: "plot", image: picture(32) }] };
  for (const model of ["moonshotai/kimi-k3.1-pro", "openai/gpt-6.2-sol", "claude-opus-5-6"]) await run({ ...turn, model });
  close();
  const [kimi, gpt] = sent.map((r) => r.messages);
  const { content } = kimi[0];
  // Text and pictures by turns, as a drawing and what a tool shows already do.
  expect(content.map((b: any) => (b.type === "image" ? b.source.data : b.type))).toEqual(["text", picture(40), "text", "text", "text", "text", picture(31), "text", picture(32), "text"]);
  expect(content.map((b: any) => b.cache_control?.ttl ?? b.cache_control?.type).filter(Boolean)).toEqual(["1h", "ephemeral"]);
  expect(gpt).toEqual(kimi);
  expect(asked[0].messages[0], "and the same as to Claude").toEqual(kimi[0]);
});

test("Online the key comes from AWS, once, and is asked for again after a failure", async () => {
  const send = vi.spyOn(SecretsManagerClient.prototype, "send").mockRejectedValueOnce(new Error("denied") as never).mockResolvedValue({ SecretString: "from-aws\n" } as never);
  vi.stubEnv("OPENROUTER_API_KEY", "");
  vi.stubEnv("OPENROUTER_SECRET_ARN", "arn:aws:secretsmanager:x:1:secret:test");
  await expect(keyOf("OPENROUTER")).rejects.toThrow("denied");
  const { sent, run, close } = await router({ usd: 0.01 });
  await run({ text: "Hello", model: "moonshotai/kimi-k3.1-pro", effort: "medium" });
  await run({ text: "Hello", model: "moonshotai/kimi-k3.1-pro", effort: "medium" });
  close();
  expect(sent.map((r) => r.key)).toEqual(["Bearer from-aws", "Bearer from-aws"]);
  expect(send).toHaveBeenCalledTimes(2);
  send.mockRestore();
});

test("Claude is still asked at Anthropic", async () => {
  vi.stubEnv("OPENROUTER_API_KEY", "secret");
  const { sent, asked, run, close } = await router();
  await run({ text: "Hello", model: "claude-opus-5-6" });
  close();
  expect(sent).toEqual([]);
  expect(asked[0].system[0].text).toContain("an AI model, Claude, made by Anthropic.");
  expect(asked[0]).not.toHaveProperty("session_id");
});

test("Without a key, a bad key or credit, the reply says what to do", async () => {
  const error = async (status?: number) => {
    const { sent, run, close } = await router({ status });
    const events = await run({ text: "Hello", model: "openai/gpt-6.2-sol" });
    close();
    return [events.find((e) => e.type === "error")?.message, sent.length];
  };
  expect(await error()).toEqual(["GPT-6.2 Sol isn’t connected here. Choose another model below.", 0]);
  vi.stubEnv("OPENROUTER_API_KEY", "secret");
  expect((await error(401))[0]).toMatch(/didn’t accept its key/);
  expect((await error(402))[0]).toMatch(/out of credit/);
  // Trials on the person's plan never bill anything.
  vi.stubEnv("LOCAL_CLAUDE", "1");
  expect(await error()).toEqual(["GPT-6.2 Sol isn’t connected here. Choose another model below.", 0]);
});

test("What isn't said is reckoned with the maker's price, and each model gets thinking it has", () => {
  expect(cost({ output_tokens: 100_000 }, "moonshotai/kimi-k3.1-pro")).toBeCloseTo(1);
  expect(cost({ output_tokens: 100_000, cost: 0 }, "moonshotai/kimi-k3.1-pro")).toBe(0);
  expect((["low", "medium", "high", "xhigh"] as const).map((e) => effortFor("moonshotai/kimi-k3.1-pro", e))).toEqual(["low", "low", "high", "high"]);
  expect(effortFor("openai/gpt-6-luna", "xhigh")).toBe("xhigh");
});
