import { expect, test } from "vitest";
import { instructions, localClaude, outputSchema, planOnly, transcript } from "./local-claude";

const params: any = {
  model: "m",
  max_tokens: 10,
  system: [{ type: "text", text: "Be kind." }],
  tools: [
    { name: "find", description: "Finds.", input_schema: { type: "object", properties: { q: { type: "string" } } } },
    { type: "web_search_20260318", name: "web_search" },
  ],
  messages: [
    { role: "user", content: "Hi" },
    { role: "assistant", content: [{ type: "tool_use", id: "toolu_1", name: "find", input: { q: "x" } }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1", content: [{ type: "image", source: { type: "base64", data: "AA" } }] }] },
  ],
};

test("nothing that bills API usage reaches the command", () => {
  const env = planOnly({
    PATH: "/bin",
    ANTHROPIC_API_KEY: "k",
    ANTHROPIC_AUTH_TOKEN: "t",
    ANTHROPIC_PROFILE: "p",
    CLAUDE_CODE_USE_BEDROCK: "1",
    AWS_REGION: "r",
  } as any);
  expect(env).toEqual({ PATH: "/bin" });
});

test("the request keeps its instructions, tools, calls and pictures", () => {
  expect(instructions(params)).toMatch(/^Be kind\.[^]*## find\nFinds\./);
  expect(instructions(params)).not.toContain("web_search");
  expect((outputSchema(params) as any).properties.content.items.anyOf).toHaveLength(2);
  const blocks = transcript(params.messages);
  expect(blocks.map((b) => b.text ?? b.type)).toEqual([
    "=== user ===",
    "Hi",
    "=== assistant ===",
    '[Called find (toolu_1) with {"q":"x"}]',
    "=== user ===",
    "[Result of toolu_1]",
    "image",
    "[End of result]",
    "=== assistant (your turn) ===",
  ]);
});

test("a reply comes back as the API would give it", async () => {
  const ai = localClaude(async () => ({
    usage: { input_tokens: 2, output_tokens: 3 },
    structured_output: { content: [{ type: "text", text: "Looking." }, { type: "tool_use", name: "find", input: { q: "y" } }] },
  }));
  const said: string[] = [];
  const stream = ai.beta.messages.stream(params);
  stream.on("text", (t: string) => said.push(t));
  const message = await stream.finalMessage();
  expect(said).toEqual(["Looking."]);
  expect(message.stop_reason).toBe("tool_use");
  expect(message.content[1]).toMatchObject({ type: "tool_use", name: "find", input: { q: "y" }, id: expect.stringMatching(/^toolu_local\w+$/) });
  expect(message.usage.output_tokens).toBe(3);
});
