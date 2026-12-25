import { expect, test } from "vitest";
import { fakeS3 } from "../../cloud/fakes.mjs";
import { createAi, type ChatFeature } from "./ai";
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
