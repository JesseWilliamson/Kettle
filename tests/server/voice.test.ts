// The passes for the speech service: what is asked for, what leaves the server, and
// how many there are in a day. ElevenLabs is a stand-in here.
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fakeS3, fakeSign, fakeVectors } from "../../lib/server/fakes";
import { services, useClients } from "../../lib/server/services";
import { forgetVoices, SPARE_VOICE, VOICE } from "../../lib/server/elevenlabs";
import { VOICE_PASSES } from "../../lib/server/usage";
import { notesRequest } from "./lambda";

const account = "ab".repeat(32);
const key = "test-only-key";
const real = globalThis.fetch;
const asked = vi.fn();
let answer: () => Response;
const post = async (as = account, use = "hear", used?: unknown) => {
  const { statusCode, body } = await notesRequest("/v2/voice", as, { use, used, who: "ignored" });
  return { status: statusCode, body: JSON.parse(body), text: body };
};
const settle = (used: unknown, as = account) => notesRequest("/v2/voice/used", as, { used });
const usage = async (as = account) => JSON.parse((await notesRequest("/v2/usage", as)).body);
const settings = async (voice?: unknown, as = account) => {
  const { statusCode, body } = await notesRequest("/v2/voice/settings", as, { voice });
  return { status: statusCode, body: JSON.parse(body) };
};
const other = "OtherVoice0000000001";
let voices: () => Response;
let s3: ReturnType<typeof fakeS3>;
const listed = (voice_id: string, name: string, more = {}) => ({ voice_id, name, category: "professional", labels: { accent: "american" }, preview_url: "https://samples.elevenlabs.test/" + voice_id, secret: key, ...more });

beforeEach(() => {
  asked.mockReset();
  forgetVoices();
  voices = () =>
    Response.json({
      voices: [
        listed("PremadeVoice00000001", "Alice - Clear", { category: "premade" }),
        listed(other, "Brady J - Engaging E-Learning Tutor", { preview_url: null }),
        listed("WithdrawnVoice000001", "Gone", { sharing: { disable_at_unix: 1 } }),
        listed(VOICE, "Adam Tyler - Friendly Explainer", { labels: { accent: "us midwest" } }),
      ],
    });
  answer = () => Response.json({ token: "pass", expires_in_seconds: 60, more: key });
  vi.stubEnv("VAULT_BUCKET", "kettle-test-only");
  vi.stubEnv("VECTOR_BUCKET", "kettle-test-vectors");
  vi.stubGlobal("fetch", async (url: any, init: any) => {
    if (!String(url).includes("elevenlabs")) return real(url, init);
    if (String(url).endsWith("/v1/voices")) return voices();
    if (String(url).startsWith("https://samples.")) return new Response("sound of " + String(url).slice(-20));
    asked(String(url), init);
    return answer();
  });
  s3 = fakeS3();
  useClients({ s3: s3 as any, vectors: fakeVectors() as any, sign: fakeSign("https://storage.test"), ai: {} as any, enqueue: vi.fn() });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.stubEnv("ELEVENLABS_API_KEY", "");
});

test("without a key there is no voice service, and nobody is asked", async () => {
  expect((await post()).status).toBe(404);
  expect((await settings()).body).toEqual({ voice: "", voices: [] });
  expect(asked).not.toHaveBeenCalled();
});

test("a pass is for one use, and says nothing about who asked", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  expect(await post()).toMatchObject({ status: 200, body: { token: "pass", id: expect.stringMatching(/^[\w-]{12}$/) }, text: expect.not.stringMatching(/more|expires|test-only/) });
  expect(await post(account, "speak")).toMatchObject({ status: 200, body: { token: "pass", voice: VOICE, spare: SPARE_VOICE } });
  expect((await post(account, "batch_scribe")).status).toBe(400);
  expect(asked.mock.calls.map(([url]) => url)).toEqual([
    "https://api.elevenlabs.io/v1/single-use-token/realtime_scribe?max_session_duration_seconds=600",
    "https://api.elevenlabs.io/v1/single-use-token/ttd_websocket",
  ]);
  for (const [, init] of asked.mock.calls) {
    expect(init).toMatchObject({ method: "POST", headers: { "xi-api-key": key } });
    expect(init.body).toBeUndefined();
  }
});

test("a refusal is passed on without its text, and logged without the key", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  answer = () => new Response("bad key: " + key, { status: 401 });
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { status, text } = await post();
  expect(status).toBe(503);
  expect(text + JSON.stringify(log.mock.calls)).not.toContain(key);
  log.mockRestore();
});

test("each account has a number of passes for a day", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  for (let i = 0; i < VOICE_PASSES; i++) expect((await post()).status).toBe(200);
  const refused = await post();
  expect(refused).toMatchObject({ status: 429, body: { error: expect.stringContaining("limit for voice") } });
  expect(asked).toHaveBeenCalledTimes(VOICE_PASSES);
  expect((await post("cd".repeat(32))).status).toBe(200);
});

test("the account chooses among the voices that were added, for all its devices", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  const list = [
    { id: VOICE, name: "Adam Tyler", about: "Friendly explainer · US Midwest accent", sample: true },
    { id: other, name: "Brady J", about: "Engaging e-learning tutor · American accent", sample: false },
  ];
  expect(await settings()).toEqual({ status: 200, body: { voice: VOICE, voices: list } });
  expect((await settings("PremadeVoice00000001")).status, "only those on the list").toBe(400);
  expect((await settings({})).status).toBe(400);
  expect((await settings(other)).body.voice).toBe(other);
  expect((await settings()).body.voice).toBe(other);
  expect((await post(account, "speak")).body).toMatchObject({ voice: other, spare: SPARE_VOICE });
  expect((await settings(undefined, "cd".repeat(32))).body.voice).toBe(VOICE);
  // Withdrawn since: the default reads.
  forgetVoices();
  voices = () => Response.json({ voices: [listed(VOICE, "Adam Tyler")] });
  expect((await post(account, "speak")).body.voice).toBe(VOICE);
});

test("a list that can't be read stops no reading", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  voices = () => new Response("no", { status: 401 });
  expect((await post(account, "speak")).body).toEqual({ token: "pass", id: expect.any(String), voice: VOICE, spare: SPARE_VOICE });
});

test("a sample is only of a voice on the list", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  const sample = (voice: string) => notesRequest("/v2/voice/sample", account, { voice });
  const got = await sample(VOICE);
  expect(got.statusCode).toBe(200);
  expect(got.headers["content-type"]).toBe("audio/mpeg");
  expect((await sample(other)).statusCode).toBe(404);
  expect((await sample("https://samples.elevenlabs.test/x")).statusCode).toBe(404);
});

// The monthly budget --------------------------------------------------------------
const MINUTES = 60_000;
/** The clock of the server, without holding up what it waits for. */
const at = (time: number) => (vi.useFakeTimers({ toFake: ["Date"] }), vi.setSystemTime(time));

test("what a pass was used for counts once, towards the budget of the account that got it", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  const heard = (await post()).body.id;
  const read = (await post(account, "speak", [{ id: heard, amount: 360 }])).body.id;
  expect(await usage()).toMatchObject({ ai: { usd: 0.022, turns: 0 }, voice: { usd: 0.022, seconds: 360, characters: 0 } });
  await settle([{ id: heard, amount: 360 }, { id: read, amount: 1000 }], "cd".repeat(32));
  expect((await usage("cd".repeat(32))).voice, "nobody else's").toEqual({ usd: 0, seconds: 0, characters: 0 });
  await settle([{ id: heard, amount: 360 }, { id: read, amount: 1000 }]);
  await settle([{ id: read, amount: 1000 }]);
  expect(await usage()).toMatchObject({ ai: { usd: 0.062 }, voice: { usd: 0.062, seconds: 360, characters: 1000 } });
});

test("a report is bounded by one connection, and nonsense counts as none", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  const [hear, speak, odd] = [(await post()).body.id, (await post(account, "speak")).body.id, (await post()).body.id];
  for (const used of [[{ id: odd, amount: -5 }, { id: odd, amount: "9" }, { id: odd }, null, { id: "__proto__", amount: 1 }, { id: "constructor", amount: 1 }], "x", null, {}]) expect((await settle(used)).statusCode).toBe(200);
  expect((await usage()).voice.usd).toBe(0);
  await settle([{ id: hear, amount: 1e9 }, { id: speak, amount: 1e9 }]);
  expect((await usage()).voice).toEqual({ usd: 0.8367, seconds: 600, characters: 20_000 });
});

test("a pass nobody accounts for costs a turn, and more when it happens often", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  const start = Date.UTC(2027, 0, 10, 12);
  at(start);
  const late = (await post(account, "speak")).body.id;
  at(start + 44 * MINUTES);
  expect((await usage()).voice.usd, "it may still be in use").toBe(0);
  at(start + 46 * MINUTES);
  expect((await usage()).voice).toEqual({ usd: 0.02, seconds: 0, characters: 500 });
  await settle([{ id: late, amount: 0 }]);
  expect((await usage()).voice.usd, "too late to say").toBe(0.02);
  for (let i = 0; i < 11; i++) await post(account, "speak");
  at(start + 100 * MINUTES);
  // Nine more as usual, and two as a page that keeps silent.
  expect((await usage()).voice).toEqual({ usd: 0.36, seconds: 0, characters: 10 * 500 + 2 * 2000 });
  await post();
  expect((await usage()).voice.usd, "charged once").toBe(0.36);
});

test("a pass to hear comes with the terms of the chat, which cost a little more", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  const { chats } = services();
  const chat = await chats.create(account, "Leaves");
  await chats.append(account, chat.id, { role: "assistant", text: "The thylakoid holds chlorophyll." });
  const ask = async (chat: unknown, use = "hear", as = account) => JSON.parse((await notesRequest("/v2/voice", as, { use, chat })).body);
  const { id, terms } = await ask(chat.id);
  expect(terms).toEqual(["thylakoid", "chlorophyll"]);
  expect(JSON.stringify(asked.mock.calls), "our server doesn't send them on").not.toContain("thylakoid");
  for (const [other, use, as] of [[chat.id, "speak"], [chat.id, "hear", "cd".repeat(32)], ["c_000000000000"], [{}], [undefined]] as const) expect(await ask(other, use, as)).not.toHaveProperty("terms");
  await settle([{ id, amount: 600 }]);
  expect((await usage()).voice).toEqual({ usd: 0.045, seconds: 600, characters: 0 });
});

test("a pass that ElevenLabs didn't give costs nothing", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  answer = () => new Response("", { status: 500 });
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const start = Date.UTC(2027, 0, 10, 12);
  at(start);
  expect((await post()).status).toBe(503);
  at(start + 60 * MINUTES);
  expect((await usage()).voice.usd).toBe(0);
  log.mockRestore();
});

test("with the budget used up, by the voice and the model together, there is no pass", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  const { limits, month } = { limits: 20, month: new Date().toISOString().slice(0, 7) };
  // As a document from before voice was counted.
  const Key = "v2/" + account + "/usage/" + month + ".json";
  const ai = { usd: limits - 0.03, input: 1, output: 1, cacheRead: 0, cacheWrite: 0, turns: 4, days: {} };
  await s3.send(new PutObjectCommand({ Bucket: "kettle-test-only", Key, Body: JSON.stringify({ month, ai, mcp: { calls: 0, days: {} }, voice: { days: { "01": 7 } } }) }));
  expect(await usage()).toMatchObject({ ai: { usd: 19.97 }, voice: { usd: 0, seconds: 0, characters: 0 } });
  const { id } = (await post(account, "speak")).body;
  const refused = await post(account, "speak", [{ id, amount: 1000 }]);
  expect(refused).toMatchObject({ status: 429, body: { limit: "budget", error: expect.stringContaining("budget") } });
  expect((await usage()).ai.usd, "what was used is written down all the same").toBe(20.01);
  expect((await post(account, "speak")).status).toBe(429);
  expect(asked).toHaveBeenCalledTimes(1);
  await expect(services().usage.startTurn(account), "for the model too").rejects.toThrow("budget");
  expect(await services().usage.recordModel(account, null, "claude-opus-5-6")).toBe(false);
});
