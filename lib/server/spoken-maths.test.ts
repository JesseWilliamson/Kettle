import { expect, test, vi } from "vitest";
import { fakeS3 } from "./fakes";
import { createSpokenMaths, MATHS_MODEL, plausible } from "./spoken-maths";
import { createUsage, limitsFromEnv, ratesFor } from "./usage";

const account = "ab".repeat(32);
function setUp(answer: () => any, limits = {}) {
  const sent: any[] = [];
  const stream = (params: any, options: any) => {
    sent.push({ params, options });
    return { finalMessage: async () => answer() };
  };
  const usage = createUsage({ s3: fakeS3() as any, bucket: "b", limits: { ...limitsFromEnv({}), ...limits } });
  return { sent, usage, say: createSpokenMaths({ client: { beta: { messages: { stream } } } as any, usage }) };
}
const said = (said: string, more = {}) => ({ stop_reason: "end_turn", usage: { input_tokens: 700, output_tokens: 40 }, content: [{ type: "thinking", thinking: "" }, { type: "text", text: JSON.stringify({ said }) }], ...more });

test("a sentence is put in words once, on the account's budget", async () => {
  const { sent, usage, say } = setUp(() => said("So x squared  equals four."));
  expect(await say(account, "So $x^2 = 4$.")).toBe("So x squared equals four.");
  expect(await say("cd".repeat(32), " So $x^2 = 4$. ")).toBe("So x squared equals four.");
  expect(sent).toHaveLength(1);
  const { params, options } = sent[0];
  expect(params).toMatchObject({ model: MATHS_MODEL, thinking: { type: "adaptive" }, output_config: { effort: "low", format: { type: "json_schema" } } });
  expect(params.messages).toEqual([{ role: "user", content: "<text>\nSo $x^2 = 4$.\n</text>" }]);
  expect(options.maxRetries).toBe(0);
  expect((await usage.load(account)).doc.ai.usd).toBeCloseTo((700 * 0.1 + 40 * 0.5) / 1e6, 9);
  expect(ratesFor(MATHS_MODEL).output).toBe(0.5);
});

test("a refusal, half an answer, nonsense and an error leave it to the page", async () => {
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  const bad = [said("So x squared equals four.", { stop_reason: "refusal" }), said("So x squared", { stop_reason: "max_tokens" }), said("So $x^2$ equals four."), { ...said(""), content: [] }];
  for (const answer of bad) expect(await setUp(() => answer).say(account, "So $x^2 = 4$.")).toBeNull();
  const failing = setUp(() => {
    throw Error("the lesson");
  });
  expect(await failing.say(account, "So $x^2 = 4$.")).toBeNull();
  expect(JSON.stringify(log.mock.calls)).not.toContain("lesson");
  expect(await failing.say(account, "$x$".repeat(400))).toBeNull();
  expect(failing.sent).toHaveLength(1);
  log.mockRestore();
});

test("a used-up budget asks nobody", async () => {
  const { sent, say } = setUp(() => said("x"), { aiMonthlyUsd: 0 });
  await expect(say(account, "So $x^2 = 4$.")).rejects.toThrow("budget");
  expect(sent).toEqual([]);
});

test.each([
  ["$x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$", "x equals minus b, plus or minus the square root of b squared minus four a c, all over two a"],
  ["$\\frac12 + \\frac34$", "one half plus three quarters"],
  ["$1.6 \\times 10^{-19}$ C", "one point six times ten to the minus nineteen coulombs"],
  ["It has $10{,}000$ digits, $2^{10} = 1024$.", "It has ten thousand digits, two to the ten equals one thousand and twenty-four."],
  ["$x^23$", "x squared times three"],
  ["$\\sqrt[3]{8} = 2$", "the cube root of eight equals two"],
  ["$2H_2 + O_2 \\to 2H_2O$", "two H two plus O two gives two H two O"],
  ["Is $2 + 2 = 5$?", "Is two plus two equal to five?"],
  ["Die Fläche ist also $a^2 + b^2$ groß genug.", "Die Fläche ist also a Quadrat plus b Quadrat groß genug."],
])("kept: %s", (source, words) => expect(plausible(source, words)).toBe(true));
test.each([
  ["$2 + 2$", "two plus two equals four, because adding two and two always gives you exactly four, as you can check by counting on your own fingers"],
  ["$x^2 = 7$", "x squared equals nine"],
  ["The slope is therefore $2x$ here.", "The derivative equals two x."],
  ["$x^2$", "x^2"],
  ["$x^2$", "**x squared**"],
  ["$\\alpha$ and $\\beta^2$", "\\alpha and beta squared"],
  ["$a_1$", ""],
  ["$p_1 \\cdots p_n$", "p sub one cdots p sub n"],
  ["$k!(n-k)!$", "k factorial, open parenthesis, n minus k, close parenthesis, factorial"],
])("thrown away: %s", (source, words) => expect(plausible(source, words)).toBe(false));
