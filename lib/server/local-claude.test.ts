import { expect, test } from "vitest";
import { instructions, localClaude, outputSchema, planOnly, searchesIn, transcript } from "./local-claude";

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

test("a search of the command's own comes back as the API's would", async () => {
  const events = [
    { type: "user", tool_use_result: { query: "largest prime", results: [{ tool_use_id: "x", content: [{ title: "Primes", url: "https://a.org/p" }] }, "It is large."] } },
    { type: "user", tool_use_result: "Structured output provided successfully" },
  ];
  expect(searchesIn(events)).toEqual([{ query: "largest prime", pages: [{ title: "Primes", url: "https://a.org/p" }] }]);
  const ai = localClaude(async () => ({ usage: { input_tokens: 2 }, total_cost_usd: 0.012, searched: searchesIn(events), structured_output: { content: [{ type: "tool_use", name: "find", input: {} }] } }));
  const { content, usage } = (await ai.beta.messages.stream(params).finalMessage()) as any;
  expect(content.map((b: any) => b.type)).toEqual(["server_tool_use", "web_search_tool_result", "tool_use"]);
  expect(content[1]).toMatchObject({ tool_use_id: content[0].id, content: [{ url: "https://a.org/p", title: "Primes" }] });
  expect(usage.cost).toBe(0.012);
  expect(transcript([{ role: "assistant", content }]).map((b) => b.text)[2]).toContain("https://a.org/p");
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
