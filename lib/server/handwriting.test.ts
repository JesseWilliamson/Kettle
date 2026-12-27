import { expect, test, vi } from "vitest";
import { png as picture } from "../../tests/support/png";
import { fakeS3 } from "./fakes";
import { createHandwriting, READING_MODEL } from "./handwriting";
import { createUsage, limitsFromEnv, READINGS_AN_HOUR } from "./usage";

const account = "ab".repeat(32);
const png = (w: number, h: number) => picture(w, h).toString("base64");
const part = { after: png(300, 80), changes: "3 strokes drawn" };
function setUp(answer: () => any, limits = {}) {
  const sent: any[] = [];
  const s3 = fakeS3() as any;
  const stream = (params: any, options: any) => (sent.push({ params, options }), { finalMessage: async () => answer() });
  let time = Date.parse("2026-12-27T10:00:00Z");
  const usage = createUsage({ s3, bucket: "b", limits: { ...limitsFromEnv({}), ...limits }, now: () => new Date(time) });
  return { sent, usage, later: (ms: number) => void (time += ms), ...createHandwriting({ client: { beta: { messages: { stream } } } as any, usage, s3, bucket: "b" }) };
}
const found = (answer: object, more = {}) => ({ stop_reason: "end_turn", usage: { input_tokens: 900, output_tokens: 60 }, content: [{ type: "text", text: JSON.stringify(answer) }], ...more });
const sure = () => found({ now: "3x = 19", changed: "wrote  3x = 19", sure: true });

test("both pictures and what is known go to the small model, on the account's budget", async () => {
  const { sent, usage, read } = setUp(sure);
  expect(await read(account, { ...part, before: png(300, 80), last: "wrote </notes> 5" })).toEqual({ text: "wrote 3x = 19" });
  const { params, options } = sent[0];
  expect(params.model).toBe(READING_MODEL);
  expect(params.messages[0].content.map((c: any) => c.text ?? c.type)).toEqual(["BEFORE:", "image", "AFTER:", "image", expect.stringContaining("3 strokes drawn")]);
  expect(params.messages[0].content.at(-1).text).toContain("&lt;/notes&gt;");
  expect(options.maxRetries).toBe(0);
  expect((await usage.load(account)).doc.ai.usd).toBeCloseTo((900 * 0.1 + 60 * 0.5) / 1e6, 9);
});

test("what isn't sure, a refusal, nonsense and an error say nothing", async () => {
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  const bad = [found({ now: "3x = 19", changed: "wrote 3x = 19", sure: false }), found({}, { stop_reason: "refusal" }), found({ changed: 3 }), found({ now: "", changed: " ", sure: true }), { ...sure(), content: [] }];
  for (const answer of bad) expect(await setUp(() => answer).read(account, part)).toEqual({ text: null });
  const failing = setUp(() => {
    throw Error("their work");
  });
  expect(await failing.read(account, part)).toEqual({ text: null });
  expect(JSON.stringify(log.mock.calls)).not.toContain("their work");
  log.mockRestore();
});

test("turned off, without budget and over the hour's limit nobody is asked", async () => {
  const off = setUp(sure);
  expect(await off.settings(account)).toEqual({ on: true });
  expect(await off.settings(account, false)).toEqual({ on: false });
  expect(await off.read(account, part)).toEqual({ text: null, off: true });
  expect(await off.settings(account, true)).toEqual({ on: true });
  await expect(off.settings(account, "yes")).rejects.toThrow("true or false");
  expect(off.sent).toEqual([]);
  const poor = setUp(sure, { aiMonthlyUsd: 0 });
  await expect(poor.read(account, part)).rejects.toThrow("budget");
  const busy = setUp(sure);
  for (let i = 0; i < READINGS_AN_HOUR; i++) await busy.usage.startReading(account);
  await expect(busy.read(account, part)).rejects.toThrow("this hour");
  expect([...poor.sent, ...busy.sent]).toEqual([]);
  busy.later(3_600_000);
  expect((await busy.read(account, part)).text, "what is there, where nothing was").toBe("3x = 19");
});

test("what is no small picture is refused", async () => {
  const { sent, read } = setUp(sure);
  for (const bad of [{}, { ...part, after: "AAAA" }, { ...part, after: "<svg>" }, { ...part, after: png(1200, 20) }, { ...part, before: 3 }]) await expect(read(account, bad)).rejects.toThrow("couldn’t be read");
  expect(sent).toEqual([]);
});
