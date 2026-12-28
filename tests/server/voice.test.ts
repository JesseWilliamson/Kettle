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
/** ElevenLabs' library, and what was asked of it. */
let library: any[];
let searches: URLSearchParams[];
let samples: (url: string, init: any) => Response;
/** What it answers to adding or removing a voice, instead of doing it. */
let refusal: Response | undefined;
const changes = vi.fn();
const shared = (voice_id: string, name: string, more = {}) => ({ voice_id, name, public_owner_id: "0wner".repeat(8), accent: "british", language: "en", descriptive: "calm", preview_url: "https://storage.googleapis.com/eleven-public-prod/custom/" + voice_id + ".mp3", rate: 1, fiat_rate: null, live_moderation_enabled: false, add_blocked_reason: null, ...more });
const calm = "SharedVoice000000001";
const send = async (path: string, body: object, as = account) => {
  const r = await notesRequest("/v2/voice/" + path, as, body);
  return { status: r.statusCode, body: JSON.parse(r.body), text: r.body };
};
let s3: ReturnType<typeof fakeS3>;
const listed = (voice_id: string, name: string, more = {}) => ({ voice_id, name, category: "professional", labels: { accent: "american" }, preview_url: "https://samples.elevenlabs.io/" + voice_id, secret: key, ...more });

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
  library = [
    shared(calm, "Allison - Inviting and Velvety"),
    shared("SharedVoice000000002", "Nam", { language: "vi", accent: "northern" }),
    shared("DearVoice00000000001", "Dear", { rate: 3 }),
    shared("DearVoice00000000002", "Dear", { fiat_rate: 0.2 }),
    shared("ModeratedVoice000001", "Moderated", { live_moderation_enabled: true }),
    shared("BlockedVoice00000001", "Blocked", { add_blocked_reason: "custom_rates_disabled_by_workspace" }),
    shared("ElsewhereVoice000001", "Elsewhere", { preview_url: "https://storage.googleapis.com/somebody-else/x.mp3" }),
    shared("ElsewhereVoice000002", "Elsewhere", { preview_url: "https://elevenlabs.io.example.com/x.mp3" }),
  ];
  searches = [];
  samples = (url) => new Response("sound of " + url.slice(-20));
  refusal = undefined;
  changes.mockReset();
  answer = () => Response.json({ token: "pass", expires_in_seconds: 60, more: key });
  vi.stubEnv("VAULT_BUCKET", "kettle-test-only");
  vi.stubEnv("VECTOR_BUCKET", "kettle-test-vectors");
  vi.stubGlobal("fetch", async (url: any, init: any) => {
    if (!/elevenlabs|eleven-public-prod/.test(String(url))) return real(url, init);
    if (String(url).endsWith("/v1/voices")) return voices();
    if (String(url).endsWith("/v1/voices/accents")) return Response.json({ accents: [{ language: "en", accent: "british", name: "British" }, { language: "vi", accent: "northern", name: "Northern" }] });
    if (String(url).includes("/v1/shared-voices?")) {
      const query = new URL(String(url)).searchParams;
      searches.push(query);
      const word = query.get("search") ?? "";
      const found = library.filter((v) => (v.voice_id + v.name).includes(word));
      return Response.json({ voices: found, total_count: found.length, has_more: !word });
    }
    if (/\/v1\/voices\/./.test(String(url))) {
      changes(init.method, String(url), init.body);
      if (refusal) return refusal;
      const id = String(url).split("/").at(-1)!;
      return Response.json(init.method === "DELETE" ? { status: "ok" } : { voice_id: id });
    }
    if (/^https:\/\/(samples|storage)\./.test(String(url))) return samples(String(url), init);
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
    { id: VOICE, name: "Adam Tyler", about: "Friendly explainer · US Midwest accent", sample: true, removable: false },
    { id: other, name: "Brady J", about: "Engaging e-learning tutor · American accent", sample: false, removable: false },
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

test("the library is searched at ElevenLabs, without what costs more or has terms of its own", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  const { status, body, text } = await send("library", { search: " ", accent: "british", gender: "female", age: "middle_aged", use: "informative_educational", sort: "newest", page: 2 });
  expect(status).toBe(200);
  expect(body).toEqual({
    voices: [
      { id: calm, name: "Allison", about: "Inviting and velvety · British accent", sample: true },
      { id: "SharedVoice000000002", name: "Nam", about: "Calm · Vietnamese, Northern accent", sample: true },
    ],
    total: 8,
    more: true,
    accents: [{ accent: "british", name: "British" }],
  });
  expect(text).not.toMatch(/https|0wner/);
  expect(Object.fromEntries(searches[0])).toEqual({
    language: "en",
    accent: "british",
    gender: "female",
    age: "middle_aged",
    use_cases: "informative_educational",
    sort: "created_date",
    page_size: "40",
    page: "2",
    include_custom_rates: "false",
    include_live_moderated: "false",
  });
  await send("library", {});
  expect(searches[1].get("sort")).toBe("usage_character_count_1y");
  await send("library", {});
  expect(searches, "a page is asked for once").toHaveLength(2);
  for (const wrong of [{ language: "xx" }, { gender: "x" }, { page: -1 }, { search: "x".repeat(101) }, { accent: "a&b=c" }]) expect((await send("library", wrong)).status).toBe(400);
});

test("choosing a voice of the library adds it to the account there, once", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  const added = await settings(calm);
  expect(added.body.voice).toBe(calm);
  expect(added.body.voices.at(-1), "though their list doesn't show it yet").toMatchObject({ id: calm, removable: true });
  expect(changes.mock.calls).toEqual([["POST", "https://api.elevenlabs.io/v1/voices/add/" + "0wner".repeat(8) + "/" + calm, JSON.stringify({ new_name: "Allison - Inviting and Velvety" })]]);
  await settings(calm);
  expect(changes).toHaveBeenCalledTimes(1);
  expect((await post(account, "speak")).body.voice).toBe(calm);
  for (const id of ["DearVoice00000000001", "ModeratedVoice000001", "NobodysVoice00000001", "../user", 7]) expect((await settings(id)).status).toBe(400);
  expect(changes).toHaveBeenCalledTimes(1);
});

test("a voice another server has just added is found", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  await settings(calm);
  forgetVoices();
  await post(account, "speak");
  const before = voices;
  voices = () => Response.json({ voices: [listed(VOICE, "Adam Tyler"), listed(calm, "Allison")] });
  expect((await post(account, "speak")).body.voice, "asked a moment ago").toBe(VOICE);
  at(Date.now() + 16_000);
  expect((await post(account, "speak")).body.voice).toBe(calm);
  voices = before;
});

test("why a voice can't be added is said plainly", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const tell = (status: number, code: string, legacy = code) => Response.json({ detail: { code, status: legacy, message: "with " + key } }, { status });
  for (const [answer, status, words] of [
    [tell(401, "unauthorized", "missing_permissions"), 400, /key at ElevenLabs may not add voices/],
    [tell(403, "insufficient_permissions"), 400, /key at ElevenLabs may not add voices/],
    [tell(400, "voice_limit_reached"), 400, /no room for another voice/],
    [tell(400, "voice_add_edit_limit_reached"), 400, /no more new voices this month/],
    [tell(403, "subscription_required"), 400, /doesn’t include voices of the library/],
    [new Response("not JSON " + key, { status: 400 }), 400, /didn’t add that voice/],
    [tell(429, "rate_limit_exceeded"), 503, /can’t be reached/],
    [tell(500, "internal_error"), 503, /can’t be reached/],
  ] as const) {
    refusal = answer;
    const got = await settings(calm);
    expect(got).toMatchObject({ status, body: { error: expect.stringMatching(words) } });
    expect(JSON.stringify([got, log.mock.calls])).not.toContain(key);
  }
  expect((await settings()).body.voice, "the voice before stays").toBe(VOICE);
  log.mockRestore();
});

test("only a copied voice that isn't in use is taken out of the account there", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  const copy = { sharing: { status: "copied" } };
  voices = () =>
    Response.json({
      voices: [listed(VOICE, "Adam Tyler", copy), listed(SPARE_VOICE, "Talia", copy), listed(other, "Brady J", copy), listed("CopiedVoice000000001", "Rudy", copy), listed("HomemadeVoice0000001", "Mine", { is_owner: true, category: "cloned" })],
    });
  await settings(other);
  for (const id of [other, VOICE, SPARE_VOICE, "HomemadeVoice0000001"]) expect((await send("remove", { voice: id })).status, id).toBe(400);
  expect((await send("remove", { voice: "NobodysVoice00000001" })).status, "gone already").toBe(200);
  expect(changes).not.toHaveBeenCalled();
  const { body } = await send("remove", { voice: "CopiedVoice000000001" });
  expect(changes.mock.calls).toEqual([["DELETE", "https://api.elevenlabs.io/v1/voices/CopiedVoice000000001", undefined]]);
  expect(body.voices.map((v: any) => v.id)).toEqual([VOICE, SPARE_VOICE, other, "HomemadeVoice0000001"]);
});

test("a sample comes by the id of a voice, from ElevenLabs' own addresses, without the key", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  const sample = (voice: unknown) => notesRequest("/v2/voice/sample", account, { voice });
  const got = await sample(VOICE);
  expect(got.statusCode).toBe(200);
  expect(got.headers["content-type"]).toBe("audio/mpeg");
  expect((await sample(other)).statusCode, "it has none").toBe(404);
  const asked = vi.fn();
  samples = (url, init) => (asked(url, init), new Response("sound"));
  expect((await sample(calm)).statusCode).toBe(200);
  expect(searches.map((q) => q.get("search")), "looked up by its id").toEqual([calm]);
  expect(asked).toHaveBeenCalledWith("https://storage.googleapis.com/eleven-public-prod/custom/" + calm + ".mp3", expect.objectContaining({ redirect: "error" }));
  expect(JSON.stringify(asked.mock.calls)).not.toContain(key);
  asked.mockReset();
  for (const id of ["https://samples.elevenlabs.io/x", "ElsewhereVoice000001", "ElsewhereVoice000002", { id: calm }]) expect((await sample(id)).statusCode).toBe(404);
  expect(asked).not.toHaveBeenCalled();
  samples = () => new Response(new Uint8Array(3_000_001));
  expect((await sample(calm)).statusCode, "too large").toBe(404);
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
