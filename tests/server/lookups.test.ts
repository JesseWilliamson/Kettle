// Looking things up through the whole server: who the person is reaches the
// check of the question, and nothing else.
import { beforeEach, expect, test, vi } from "vitest";
import { chatResponse } from "../../lib/server/chat-stream";
import { fakeS3, fakeSign, fakeVectors } from "../../lib/server/fakes";
import { useClients } from "../../lib/server/services";
import { notesRequest } from "./lambda";

const account = "ab".repeat(32);
let calls: any[] = [];
let script: any[] = [];
const claude = {
  beta: {
    messages: {
      stream(params: any) {
        calls.push(structuredClone(params));
        const content = script.shift();
        const said: ((text: string) => void)[] = [];
        const finalMessage = async () => {
          for (const b of content) if (b.type === "text") said.forEach((hear) => hear(b.text));
          return { content, stop_reason: content.some((b: any) => b.type === "tool_use") ? "tool_use" : "end_turn", usage: { input_tokens: 100, output_tokens: 10 } };
        };
        return { on: (event: string, hear: (text: string) => void) => void (event === "text" && said.push(hear)), finalMessage };
      },
    },
  },
};
const lookUp = (question: string) => [{ type: "tool_use", id: "toolu_1", name: "look_up", input: { say: "", question } }];
const says = (text: string) => [{ type: "text", text }];

beforeEach(() => {
  calls = [];
  vi.stubEnv("VAULT_BUCKET", "kettle-test-only");
  vi.stubEnv("VECTOR_BUCKET", "kettle-test-vectors");
  vi.stubEnv("AI_SECRET", "test-only");
  vi.stubEnv("ALLOWED_ACCOUNTS", "cd".repeat(32) + ":" + account);
  vi.stubEnv("CHAT_URL", "https://chat.test/");
  useClients({ s3: fakeS3() as any, vectors: fakeVectors() as any, sign: fakeSign("https://storage.test"), ai: claude as any, enqueue: vi.fn() });
});
async function chat(input: object) {
  // The sign-in there says a@b.test.
  const { token } = JSON.parse((await notesRequest("/v2/ai", account, {})).body);
  const response = await chatResponse(new Request("https://chat.test/", { method: "POST", headers: { authorization: "Bearer " + token }, body: JSON.stringify(input) }));
  return (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
}

test("a question goes out, its sources come back and stay with the chat", async () => {
  script = [
    lookUp("What is the largest known prime?"),
    [
      { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "largest known prime" } },
      { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: [{ type: "web_search_result", url: "https://www.primes.org/largest", title: "The largest", encrypted_content: "x" }] },
      { type: "tool_use", id: "toolu_2", name: "submit_brief", input: { found: true, answer: "2^136,279,841 − 1.", sources: ["https://www.primes.org/largest"] } },
    ],
    says("It has 41 million digits."),
  ];
  const events = await chat({ text: "Which is the largest known prime?" });
  expect(events.map((e) => e.type)).toEqual(["chat", "lookup", "lookup", "tool", "text", "done"]);
  const [{ id }, , { sources }] = events;
  const stored = JSON.parse((await notesRequest("/v2/chats/get", account, { id })).body);
  expect(stored.messages[1].sources).toEqual(sources);
  expect(sources).toEqual([{ id: expect.any(String), title: "The largest", url: "https://www.primes.org/largest", site: "primes.org" }]);
});

test("their address never goes out, and the model isn't told it", async () => {
  script = [lookUp("What did a@b.test ask?"), says("I can't look that up.")];
  const events = await chat({ text: "Look me up" });
  expect(events.some((e) => e.type === "lookup")).toBe(false);
  expect(calls).toHaveLength(2);
  expect(calls[1].messages.at(-1).content[0]).toMatchObject({ is_error: true, content: expect.stringContaining("who the user is") });
  expect(JSON.stringify(calls[0])).not.toContain("a@b.test");
});

test("the switch is the account's, and is on until it is turned off", async () => {
  const settings = async (change = {}) => JSON.parse((await notesRequest("/v2/notes/settings", account, change)).body);
  expect((await settings()).lookups).toBe(true);
  expect(await settings({ lookups: false })).toEqual({ facts: true, web: true, lookups: false });
  expect((await notesRequest("/v2/notes/settings", account, { lookups: "no" })).statusCode).toBe(400);
  script = [lookUp("What is the largest known prime?"), says("I can't look things up.")];
  await chat({ text: "Look it up" });
  expect(calls).toHaveLength(2);
  expect(calls[1].messages.at(-1).content[0].content).toContain("turned lookups on the web off");
});
