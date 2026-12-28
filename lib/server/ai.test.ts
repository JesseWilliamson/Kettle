import { expect, test } from "vitest";
import { fakeS3 } from "./fakes";
import { createAi, history, type ChatFeature } from "./ai";
import { createChats } from "./chats";
import { publicChat } from "./public";
import { createUsage } from "./usage";

const account = "ab".repeat(32);
/** Claude, saying what it's told and keeping what it was sent. */
function claude(replies: any[]) {
  const sent: any[] = [];
  const stream = (params: any) => {
    sent.push(structuredClone(params));
    const message = replies.shift();
    return { on() {}, finalMessage: async () => message };
  };
  return { sent, client: { beta: { messages: { stream } } } as any };
}
const ask = {
  stop_reason: "tool_use",
  usage: {},
  content: [
    {
      type: "tool_use",
      id: "toolu_1",
      name: "ask_open",
      input: { message: "Let's see.", question: "Why is 1 not prime?", explanation: "It has one divisor.", piece: "units" },
    },
  ],
};

test("A feature adds a prompt, a tool, context, message content and fields to a turn", async () => {
  const picture = { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } } as const;
  const feature: ChatFeature = {
    prompt: "Drawings\n…",
    tools: [{ name: "draw", description: "Draws", inputSchema: { type: "object" }, run: () => "drawn" }],
    standsAlone: (input) => !!input.drawing,
    begin: async ({ input }) => ({ context: "They drew this.", message: { drawing: input.drawing } as object }),
    content: async (_account, _chat, messages) =>
      new Map(messages.filter((m) => "drawing" in m).map((m) => [m.id, [picture]])),
    asked: async (_ctx, input) => ({ piece: input.piece }) as object,
  };
  const s3 = fakeS3() as any;
  const chats = createChats({ s3, bucket: "b" });
  const { client, sent } = claude([ask]);
  const ai = createAi({ client, chats, graph: {} as any, usage: createUsage({ s3, bucket: "b" }), features: [feature] });
  expect(() => ai.checkInput({ text: "" })).toThrow("Write a message first.");
  const events: any[] = [];
  await ai.run(account, { text: "", drawing: "d_1" }, (e) => events.push(e));

  expect(events.map((e) => e.type)).toEqual(["chat", "text", "question", "done"]);
  const [params] = sent;
  expect(params.system[0].text).toMatch(/Drawings\n…$/);
  expect(params.tools.map((t: any) => t.name)).toContain("draw");
  expect(params.messages[0].content[0]).toEqual(picture);
  expect(JSON.stringify(params.messages[0].content)).toContain("They drew this.");
  const chat = (await chats.get(account, events[0].id))!;
  expect(chat.messages[0]).toMatchObject({ drawing: "d_1" });
  expect(chat.messages[1]).toMatchObject({ piece: "units", question: { kind: "open" } });
  // The answer key and the context stay on the server.
  expect(JSON.stringify(publicChat(chat))).not.toMatch(/It has one divisor|They drew this/);
});

test("A feature sees the whole question before it is shown, may send it back, and may show it with other fields", async () => {
  const s3 = fakeS3() as any;
  const { client, sent } = claude([ask, ask, ask]);
  const chats = createChats({ s3, bucket: "test" });
  const seen: any[] = [];
  const features: ChatFeature[] = [
    {
      refuse: async (_account, question, asking) => (seen.push(structuredClone({ ...asking, same: asking.question === question })), asking.sentBack < 2 ? `Not yet, ${asking.sentBack + 1}.` : undefined),
      asked: async (_ctx, _input, { question, messages, sentBack }) => ({ question: { ...question, question: `${messages.length} message, sent back ${sentBack} times` } }),
    },
  ];
  const ai = createAi({ client, chats, graph: { read: async () => ({ nodes: {} }) } as any, features, usage: createUsage({ s3, bucket: "test" }) });
  const events: any[] = [];
  await ai.run(account, { text: "Quiz me" }, (e) => events.push(e));
  expect(seen.map((s) => [s.sentBack, s.same, s.messages.map((m: any) => m.text), s.hidden.explanation])).toEqual([0, 1, 2].map((n) => [n, true, ["Quiz me"], "It has one divisor."]));
  expect(sent[2].messages.at(-1).content[0]).toMatchObject({ is_error: true, content: expect.stringMatching(/^Not yet, 2\./) });
  const shown = events.find((e) => e.type === "question").question;
  expect(shown.question).toBe("1 message, sent back 2 times");
  const stored = (await chats.get(account, events[0].id))!.messages.at(-1)!;
  expect(stored.question).toEqual(shown);
  expect(stored.hidden, "the answer is kept").toMatchObject({ explanation: "It has one divisor." });
});

const said = (text: string, usage: object = {}) => ({ stop_reason: "end_turn", usage, content: [{ type: "text", text }] });
const HOUR = { type: "ephemeral", ttl: "1h" };

test("The person chooses the model and how hard it thinks, and pays that model's price", async () => {
  const s3 = fakeS3() as any;
  const chats = createChats({ s3, bucket: "b" });
  const million = { input_tokens: 0, output_tokens: 10_000 };
  const { client, sent } = claude([said("One.", million), said("Two.", million), said("Three.", million)]);
  const ai = createAi({ client, chats, graph: {} as any, usage: createUsage({ s3, bucket: "b" }) });
  const done: any[] = [];
  const run = (input: object) => ai.run(account, input, (e) => void (e.type === "done" && done.push(e)));
  await run({ text: "Hello" });
  await run({ text: "Hello", model: "claude-haiku-5-5", effort: "low" });
  await run({ text: "Hello", model: "claude-fable-5-2", effort: "high" });
  expect(sent.map((p) => [p.model, p.output_config.effort, p.max_tokens, p.fallbacks])).toEqual([
    ["claude-opus-5-6", "medium", 16000, "default"],
    ["claude-haiku-5-5", "low", 16000, undefined],
    ["claude-fable-5-2", "high", 32000, "default"],
  ]);
  expect(done.map((e) => [e.model, e.usd])).toEqual([["claude-opus-5-6", 0.2], ["claude-haiku-5-5", 0.005], ["claude-fable-5-2", 0.4]]);
  expect(() => ai.checkInput({ text: "Hi", model: "claude-opus-1" })).toThrow("no such model");
  expect(() => ai.checkInput({ text: "Hi", effort: "max" })).toThrow("effort must be");
});

test("The instructions and the chat are kept for an hour, what tools add for five minutes", async () => {
  const s3 = fakeS3() as any;
  const call = { stop_reason: "tool_use", usage: {}, content: [{ type: "tool_use", id: "t1", name: "look", input: {} }] };
  const { client, sent } = claude([call, said("Done.")]);
  const tools = [{ name: "look", description: "Looks", inputSchema: { type: "object" }, run: () => "seen" }];
  const ai = createAi({ client, chats: createChats({ s3, bucket: "b" }), graph: {} as any, usage: createUsage({ s3, bucket: "b" }), tools });
  await ai.run(account, { text: "Hello" }, () => {});
  for (const p of sent) {
    expect(p.system[0].cache_control).toEqual(HOUR);
    expect(p.messages[0].content.at(-1).cache_control).toEqual(HOUR);
  }
  expect(sent.map((p) => p.cache_control)).toEqual([undefined, { type: "ephemeral" }]);
  // Only the marks may differ, or the second request would miss the cache.
  expect(sent[1].messages[0]).toEqual(sent[0].messages[0]);
});

test("A long chat keeps its start for many turns, and then loses a good part of it at once", () => {
  const all = Array.from({ length: 160 }, (_, i) => ({ id: "m_" + i, role: i % 2 ? "assistant" : "user", at: "", text: `${i} ` + "x".repeat(4000) })) as any[];
  const starts: string[] = [];
  for (let n = 1; n <= all.length; n += 2) starts.push(history(all.slice(0, n), new Map())[0].content.map((b: any) => b.text.split(" ")[0])[0]);
  const changes = starts.filter((s, i) => i && s !== starts[i - 1]).length;
  expect(starts[0]).toBe("0");
  expect(changes).toBeGreaterThan(3);
  expect(changes).toBeLessThan(7);
  // One message longer than everything that fits is still sent.
  expect(history([{ ...all[0], text: "y".repeat(300_000) }], new Map())).toHaveLength(1);
});
