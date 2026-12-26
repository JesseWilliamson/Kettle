import { expect, test } from "vitest";
import { createAi } from "./ai";
import { createChats } from "./chats";
import { conversationFeature } from "./conversation";
import { fakeS3 } from "./fakes";
import { publicChat } from "./public";
import { createUsage } from "./usage";

const account = "ab".repeat(32);

test("a turn from a conversation says so to the model, for that turn, and not to the page", async () => {
  const sent: any[] = [];
  const replies = [
    { stop_reason: "tool_use", usage: {}, content: [{ type: "tool_use", id: "toolu_1", name: "ask_open", input: { message: "", question: "Why?", explanation: "KEY" } }] },
    { stop_reason: "end_turn", usage: {}, content: [{ type: "text", text: "Yes." }] },
  ];
  const stream = (params: any) => {
    sent.push(structuredClone(params));
    const message = replies.shift()!;
    return { on() {}, finalMessage: async () => message };
  };
  const s3 = fakeS3() as any;
  const chats = createChats({ s3, bucket: "b" });
  const ai = createAi({ client: { beta: { messages: { stream } } } as any, chats, graph: {} as any, usage: createUsage({ s3, bucket: "b" }), features: [conversationFeature], startJob: async () => {} });
  const events: any[] = [];
  await ai.run(account, { text: "Ask me", aloud: "spoken" }, (e) => events.push(e));
  await ai.run(account, { chatId: events[0].id, text: "because it has one", aloud: "typed" }, (e) => events.push(e));
  expect(JSON.stringify(sent[0].system)).toContain("Voice conversations");
  const [first, , second] = sent[1].messages.map((m: any) => JSON.stringify(m.content));
  expect(first).toContain("They said this aloud");
  expect(second).toContain("sent this without speaking");
  // A question asked in the conversation is answered as in the chat.
  expect(second).toContain("wrote the message that follows in the chat");
  const chat = JSON.stringify(publicChat((await chats.get(account, events[0].id))!));
  expect(chat).not.toContain("voice_conversation");
  expect(chat + JSON.stringify(events), "the key stays here").not.toContain("KEY");
  expect(() => ai.checkInput({ text: "a", aloud: "loudly" }, [conversationFeature])).toThrow("aloud must be");
});
