// The languages somebody is learning: ElevenLabs' voices for them, choosing one,
// and phrases said by it. ElevenLabs is a stand-in here.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fakeS3, fakeSign, fakeVectors } from "../../lib/server/fakes";
import { forgetVoices, VOICE } from "../../lib/server/elevenlabs";
import { services, useClients } from "../../lib/server/services";
import { notesRequest } from "./lambda";

const account = "ab".repeat(32);
const someoneElse = "cd".repeat(32);
const key = "test-only-key";
const real = globalThis.fetch;
const API = "https://api.elevenlabs.io/v1/";
const owner = "f".repeat(64);
const [POPULAR, HIEN, NHU, MINH, GIANG] = ["TungVoice00000000001", "HienVoice00000000001", "NhuVoice000000000001", "MinhVoice00000000001", "GiangVoice0000000001"];
type Call = { path: string; method: string; body?: any };
let calls: Call[];
let s3: ReturnType<typeof fakeS3>;
/** Those in the account at ElevenLabs. */
let mine: any[];
/** Answers other than the usual one, by the start of the path. */
let answers: Record<string, () => Response>;

const listed = (voice_id: string, name: string, language: string, accent: string) => ({ voice_id, name, category: "professional", labels: { language, accent, gender: "female", age: "young" }, preview_url: "https://samples.elevenlabs.test/" + voice_id });
const shared = (voice_id: string, name: string, more: object = {}) => ({
  voice_id, name, public_owner_id: owner, language: "vi", accent: "northern", gender: "female", age: "middle_aged", preview_url: "https://samples.elevenlabs.test/" + voice_id, usage_character_count_1y: 10, rate: 1, ...more,
});
const library: Record<string, object[]> = {
  northern: [
    shared(POPULAR, "Tung", { usage_character_count_1y: 9000, description: "A voice from Haiphong, not a hanoian one." }),
    shared(HIEN, "Hien - Warm and Deep Broadcaster", { usage_character_count_1y: 500, description: "Giọng Hà Nội, ấm và trầm." }),
    shared("DearVoice00000000001", "Dear", { rate: 2, fiat_rate: 0.25 }),
    shared("EnglishVoice00000001", "Hansi", { language: "en" }),
    shared("ModeratedVoice000001", "Watched", { live_moderation_enabled: true }),
    shared("NoSampleVoice0000001", "Silent", { preview_url: null }),
  ],
  hanoi: [shared(HIEN, "Hien - Warm and Deep Broadcaster", { usage_character_count_1y: 500, description: "Giọng Hà Nội, ấm và trầm." }), shared(NHU, "Nhu", { accent: "standard", age: "", usage_character_count_1y: 900, description: "Natural Ha Noi accent" }), shared("SouthVoice0000000001", "Both", { accent: "southern" })],
  southern: [shared(MINH, "Minh – Calm Storyteller", { accent: "southern", gender: "male" })],
};

const ask = async (path: string, input: object = {}, as = account) => {
  const { statusCode, body, isBase64Encoded } = (await notesRequest("/v2/voice/" + path, as, input)) as any;
  return { status: statusCode, body: isBase64Encoded ? Buffer.from(body, "base64").toString() : body.startsWith("{") ? JSON.parse(body) : body };
};
const learn = (set: object, as?: string) => ask("learning", { change: { set } }, as);
const usage = async () => JSON.parse((await notesRequest("/v2/usage", account)).body).voice;
const to = (path: string) => calls.filter((c) => c.path.startsWith(path));

beforeEach(() => {
  forgetVoices();
  calls = [];
  answers = {};
  mine = [listed(VOICE, "Adam Tyler - Friendly Explainer", "en", "american"), listed(GIANG, "Giang", "vi", "standard")];
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  vi.stubEnv("VAULT_BUCKET", "kettle-test-only");
  vi.stubEnv("VECTOR_BUCKET", "kettle-test-vectors");
  vi.stubGlobal("fetch", async (url: any, init: any = {}) => {
    if (!String(url).includes("elevenlabs")) return real(url, init);
    if (String(url).startsWith("https://samples.")) return new Response("sample of " + String(url).slice(-20));
    const path = String(url).slice(API.length);
    calls.push({ path, method: init.method, ...(init.body && { body: JSON.parse(init.body) }) });
    expect(init.headers["xi-api-key"]).toBe(key);
    const other = Object.keys(answers).find((start) => path.startsWith(start));
    if (other) return answers[other]();
    if (path === "voices") return Response.json({ voices: mine });
    if (path.startsWith("shared-voices?")) {
      const query = new URLSearchParams(path.split("?")[1]);
      return Response.json({ voices: library[query.get("accent") ?? query.get("search") ?? ""] ?? [], has_more: query.get("accent") === "northern" });
    }
    if (path.startsWith("voices/add/")) {
      const id = path.split("/").at(-1)!;
      mine.push(listed(id, calls.at(-1)!.body.new_name, "vi", "northern"));
      return Response.json({ voice_id: id });
    }
    if (path.startsWith("text-to-speech/")) return new Response("mp3 " + calls.at(-1)!.body.text);
    throw Error("Not expected: " + path);
  });
  s3 = fakeS3();
  useClients({ s3: s3 as any, vectors: fakeVectors() as any, sign: fakeSign("https://storage.test"), ai: {} as any, enqueue: vi.fn() });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.stubEnv("ELEVENLABS_API_KEY", "");
});

test("a language starts with its first accent, and is kept for all devices", async () => {
  expect(await ask("learning")).toEqual({ status: 200, body: { learning: [] } });
  expect((await learn({ lang: "vi" })).body).toEqual({ learning: [{ lang: "vi", accent: "Hanoi" }] });
  await learn({ lang: "fr", accent: "Marseille" });
  expect((await learn({ lang: "vi", accent: "Saigon" })).body).toEqual({ learning: [{ lang: "vi", accent: "Saigon" }, { lang: "fr" }] });
  expect((await ask("learning", {}, someoneElse)).body).toEqual({ learning: [] });
  expect((await ask("learning", { change: { drop: "fr" } })).body).toEqual({ learning: [{ lang: "vi", accent: "Saigon" }] });
  for (const change of [{ set: { lang: "la" } }, { set: { lang: "vietnamese" } }, { set: "vi" }, { drop: "xx" }, {}, null, 7]) expect((await ask("learning", { change })).status, JSON.stringify(change)).toBe(400);
  // The voice that reads replies is in the same document.
  await ask("settings", { voice: VOICE });
  expect((await ask("learning")).body.learning).toHaveLength(1);
  expect(calls.filter((c) => c.method === "POST"), "nothing was changed at ElevenLabs").toEqual([]);
});

test("voices to choose from are native, in the accent, and cost no more than others", async () => {
  const { voices, more } = (await ask("library", { lang: "vi", accent: "Hanoi" })).body;
  expect(voices).toEqual([
    { id: GIANG, owner: "", name: "Giang", accent: "standard", about: "Standard accent · Female, young", sample: true, added: true },
    { id: NHU, owner, name: "Nhu", accent: "standard", about: "Standard accent (Hanoi) · Female", sample: true, added: false },
    { id: HIEN, owner, name: "Hien", accent: "northern", about: "Warm and deep broadcaster · Northern accent (Hanoi) · Female, middle-aged", sample: true, added: false },
    // The north is wider than Hanoi.
    { id: POPULAR, owner, name: "Tung", accent: "northern", about: "Northern accent · Female, middle-aged", sample: true, added: false },
  ]);
  expect(more).toBe(true);
  const queries = to("shared-voices").map((c) => Object.fromEntries(new URLSearchParams(c.path.split("?")[1])));
  expect(queries).toEqual([expect.objectContaining({ language: "vi", accent: "northern" }), expect.objectContaining({ language: "vi", search: "hanoi" })]);
  await ask("library", { lang: "vi", accent: "Hanoi" });
  expect(to("shared-voices"), "asked once in ten minutes").toHaveLength(2);
  expect((await ask("library", { lang: "vi", accent: "Saigon" })).body.voices.map((v: any) => v.name)).toEqual(["Giang", "Minh"]);
  await ask("library", { lang: "nb" });
  expect(to("shared-voices").at(-1)!.path, "ElevenLabs' code for Norwegian").toContain("language=no&");
  expect((await ask("library", { lang: "../voices" })).status).toBe(400);
});

test("samples are of voices on a list, and the page gives no address", async () => {
  expect(await ask("sample", { voice: HIEN, lang: "vi", accent: "Hanoi" })).toEqual({ status: 200, body: "sample of " + HIEN });
  expect((await ask("sample", { voice: GIANG })).status).toBe(200);
  expect((await ask("sample", { voice: HIEN })).status, "it isn't in the account").toBe(404);
  expect((await ask("sample", { voice: "https://evil.test/", lang: "vi" })).status).toBe(404);
  expect(to("text-to-speech")).toEqual([]);
});

test("choosing a voice of the library adds it to the account there, once", async () => {
  expect((await learn({ lang: "vi", accent: "Hanoi", voice: HIEN, owner })).body).toEqual({ learning: [{ lang: "vi", accent: "Hanoi", voice: HIEN }] });
  expect(to("voices/add")).toEqual([{ path: `voices/add/${owner}/${HIEN}`, method: "POST", body: { new_name: "Hien - Warm and Deep Broadcaster" } }]);
  expect((await ask("library", { lang: "vi", accent: "Hanoi" })).body.voices.filter((v: any) => v.added).map((v: any) => v.name)).toEqual(["Giang", "Hien"]);
  await learn({ lang: "vi", accent: "Hanoi", voice: HIEN, owner });
  await learn({ lang: "vi", accent: "Hanoi", voice: GIANG });
  expect(to("voices/add")).toHaveLength(1);
  // Voices for phrases don't crowd the list for replies.
  expect((await ask("settings")).body.voices.map((v: any) => v.name)).toEqual(["Adam Tyler"]);
  expect((await ask("settings", {}, someoneElse)).body.voices.map((v: any) => v.name)).toEqual(["Adam Tyler", "Giang", "Hien"]);
  for (const wrong of [{ voice: MINH, owner }, { voice: NHU }, { voice: NHU, owner: "0".repeat(64) }, { voice: "x/../y", owner }]) expect((await learn({ lang: "vi", accent: "Hanoi", ...wrong })).status, JSON.stringify(wrong)).toBe(400);
  expect(to("voices/add")).toHaveLength(1);
});

test("a voice the person added at ElevenLabs is there to choose, by a key that may only read", async () => {
  vi.useFakeTimers({ now: Date.now(), toFake: ["Date"] });
  answers["voices/add/"] = () => new Response("", { status: 401 });
  await ask("library", { lang: "vi", accent: "Hanoi" });
  mine.push(listed(NHU, "Nhu", "vi", "standard"));
  vi.advanceTimersByTime(20_000);
  const { voices } = (await ask("library", { lang: "vi", accent: "Hanoi" })).body;
  expect(voices.slice(0, 2).map((v: any) => [v.name, v.added])).toEqual([["Giang", true], ["Nhu", true]]);
  expect(voices.filter((v: any) => v.id === NHU)).toHaveLength(1);
  expect((await learn({ lang: "vi", accent: "Hanoi", voice: NHU })).body.learning).toEqual([{ lang: "vi", accent: "Hanoi", voice: NHU }]);
  expect(to("voices/add")).toEqual([]);
  // They do without the library, too.
  vi.spyOn(console, "error").mockImplementation(() => {});
  answers["shared-voices"] = () => new Response("", { status: 403 });
  forgetVoices();
  expect((await ask("library", { lang: "vi" })).body).toMatchObject({ voices: [{ name: "Giang" }, { name: "Nhu" }], more: true });
});

test("a key that may not add voices is explained, and nothing is saved", async () => {
  answers["voices/add/"] = () => new Response("key " + key, { status: 401 });
  const { status, body } = await learn({ lang: "vi", voice: HIEN, owner });
  expect({ status, ...body }).toEqual({ status: 400, error: expect.stringContaining("“Voices: Write”") });
  answers["voices/add/"] = () => new Response("", { status: 400 });
  expect((await learn({ lang: "vi", voice: HIEN, owner })).body.error).toContain("didn’t add that voice");
  expect((await ask("learning")).body).toEqual({ learning: [] });
});

test("a phrase is said by its language's voice, and paid for once", async () => {
  await learn({ lang: "vi", voice: GIANG });
  const say = (text: string, lang = "vi", as?: string) => ask("say", { lang, text }, as);
  const [first, second] = await Promise.all([say("xin chào"), say("xin chào")]);
  expect([first, second, await say(" xin  chào ")]).toEqual(Array(3).fill({ status: 200, body: "mp3 xin chào" }));
  expect(to("text-to-speech")).toEqual([
    { path: `text-to-speech/${GIANG}?output_format=mp3_44100_128`, method: "POST", body: { text: "xin chào", model_id: "eleven_v4", language_code: "vi", voice_settings: { stability: 0.6, similarity_boost: 0.75 } } },
  ]);
  expect(await usage()).toEqual({ usd: 0.0006, seconds: 0, characters: 8 });
  await say("hei", "nb");
  expect(to("text-to-speech")[1], "no voice was chosen for it, so the usual one says it").toMatchObject({ path: expect.stringContaining(VOICE), body: { language_code: "no" } });
  await say("[shouts] /xin/ <break>chào", "vi");
  expect(to("text-to-speech")[2].body.text, "nothing in it is a direction").toBe("shouts xin break chào");
  await say("xin chào", "vi", someoneElse);
  expect(to("text-to-speech")).toHaveLength(4);
  for (const [text, lang] of [["", "vi"], ["…", "vi"], ["a".repeat(300), "vi"], ["salve", "la"]]) expect((await say(text, lang)).status).toBe(400);
  expect(JSON.stringify(to("text-to-speech"))).not.toContain(account);
});

test("a voice that was withdrawn is stood in for, and what fails costs nothing", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await learn({ lang: "vi", voice: GIANG });
  answers["text-to-speech/" + GIANG] = () => new Response("", { status: 404 });
  expect((await ask("say", { lang: "vi", text: "tạm biệt" })).body).toBe("mp3 tạm biệt");
  expect(to("text-to-speech").map((c) => c.path.split(/[/?]/)[1])).toEqual([GIANG, VOICE]);
  expect((await usage()).characters).toBe(8);
  answers["text-to-speech/"] = () => new Response("", { status: 429 });
  expect((await ask("say", { lang: "fr", text: "bonjour" })).status).toBe(503);
  expect(to("text-to-speech"), "another voice would be as busy").toHaveLength(3);
  expect((await usage()).characters).toBe(8);
});

test("with the budget used up nothing new is said, but what was said still is", async () => {
  await ask("say", { lang: "vi", text: "xin chào" });
  await services().usage.recordModel(account, { cost: 1000 }, "x");
  expect(await ask("say", { lang: "vi", text: "cảm ơn" })).toMatchObject({ status: 429, body: { error: expect.stringContaining("budget") } });
  expect((await ask("say", { lang: "vi", text: "xin chào" })).status).toBe(200);
  expect(to("text-to-speech")).toHaveLength(1);
});

test("without the speech service the accent can still be chosen", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", "");
  expect((await learn({ lang: "vi", accent: "Huế" })).body).toEqual({ learning: [{ lang: "vi", accent: "Huế" }] });
  expect((await ask("library", { lang: "vi" })).body).toEqual({ voices: [], more: false });
  expect((await learn({ lang: "vi", voice: GIANG })).status).toBe(400);
  expect((await ask("say", { lang: "vi", text: "xin chào" })).status).toBe(404);
  expect((await ask("sample", { voice: GIANG })).status).toBe(404);
  expect(calls).toEqual([]);
});
