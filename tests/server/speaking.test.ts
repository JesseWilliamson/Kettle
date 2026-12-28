// The languages somebody is learning: the accent and voice of each, and phrases said
// by it. ElevenLabs is a stand-in here; its library itself is in voice.test.ts.
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { voiceLanguage } from "../../lib/schema/voice";
import { fakeS3, fakeSign, fakeVectors } from "../../lib/server/fakes";
import { forgetVoices, VOICE } from "../../lib/server/elevenlabs";
import { services, useClients } from "../../lib/server/services";
import { accentsOf, languages } from "../../lib/speech/languages";
import { notesRequest } from "./lambda";

const account = "ab".repeat(32);
const someoneElse = "cd".repeat(32);
const key = "test-only-key";
const real = globalThis.fetch;
const API = "https://api.elevenlabs.io/v1/";
const owner = "f".repeat(64);
const [HIEN, NHU, GIANG] = ["HienVoice00000000001", "NhuVoice000000000001", "GiangVoice0000000001"];
type Call = { path: string; method: string; body?: any };
let calls: Call[];
let s3: ReturnType<typeof fakeS3>;
/** Those in the account at ElevenLabs. */
let mine: any[];
/** Answers other than the usual one, by the start of the path. */
let answers: Record<string, () => Response>;

const listed = (voice_id: string, name: string, language: string, accent: string) => ({ voice_id, name, category: "professional", labels: { language, accent, gender: "female", age: "young" }, preview_url: "https://samples.elevenlabs.io/" + voice_id, sharing: { status: "copied" } });
const shared = (voice_id: string, name: string, more: object = {}) => ({
  voice_id, name, public_owner_id: owner, language: "vi", accent: "northern", gender: "female", age: "middle_aged", preview_url: "https://storage.googleapis.com/eleven-public-prod/" + voice_id, rate: 1, ...more,
});
const library = [shared(HIEN, "Hien - Warm and Deep Broadcaster"), shared(NHU, "Nhu"), shared("DearVoice00000000001", "Dear", { rate: 2 })];

const ask = async (path: string, input: object = {}, as = account) => {
  const { statusCode, body, isBase64Encoded } = (await notesRequest("/v2/voice/" + path, as, input)) as any;
  return { status: statusCode, body: isBase64Encoded ? Buffer.from(body, "base64").toString() : body.startsWith("{") ? JSON.parse(body) : body };
};
/** The day a language was saved is checked on its own, in the first test. */
const undated = (body: any) => (body.learning ? { ...body, learning: body.learning.map(({ since: _, ...l }: any) => l) } : body);
const learn = async (set: object, as?: string) => {
  const { status, body } = await ask("learning", { change: { set } }, as);
  return { status, body: undated(body) };
};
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
    const path = String(url).slice(API.length);
    calls.push({ path, method: init.method, ...(init.body && { body: JSON.parse(init.body) }) });
    expect(init.headers["xi-api-key"]).toBe(key);
    const other = Object.keys(answers).find((start) => path.startsWith(start));
    if (other) return answers[other]();
    if (path === "voices") return Response.json({ voices: mine });
    if (path.startsWith("shared-voices?")) {
      const word = new URLSearchParams(path.split("?")[1]).get("search") ?? "";
      const voices = library.filter((v) => (v.voice_id + v.name).includes(word));
      return Response.json({ voices, total_count: voices.length, has_more: false });
    }
    if (path === "voices/accents") return Response.json({ accents: [{ language: "vi", accent: "northern", name: "Northern" }] });
    if (path.startsWith("voices/add/")) {
      const id = path.split("/").at(-1)!;
      mine.push(listed(id, calls.at(-1)!.body.new_name, "vi", "northern"));
      return Response.json({ voice_id: id });
    }
    if (init.method === "DELETE") return (mine = mine.filter((v) => !path.endsWith(v.voice_id))), Response.json({ status: "ok" });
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
  expect((await ask("learning")).body.learning[0].since).toBe(new Date().toISOString().slice(0, 10));
  await learn({ lang: "fr", accent: "Marseille" });
  expect((await learn({ lang: "vi", accent: "Saigon" })).body).toEqual({ learning: [{ lang: "vi", accent: "Saigon" }, { lang: "fr" }] });
  expect((await ask("learning", {}, someoneElse)).body).toEqual({ learning: [] });
  expect(undated((await ask("learning", { change: { drop: "fr" } })).body)).toEqual({ learning: [{ lang: "vi", accent: "Saigon" }] });
  for (const change of [{ set: { lang: "la" } }, { set: { lang: "vietnamese" } }, { set: "vi" }, { drop: "xx" }, {}, null, 7]) expect((await ask("learning", { change })).status, JSON.stringify(change)).toBe(400);
  // The voice that reads replies is in the same document.
  await ask("settings", { voice: VOICE });
  expect((await ask("learning")).body.learning).toHaveLength(1);
  expect(calls.filter((c) => c.method === "POST"), "nothing was changed at ElevenLabs").toEqual([]);
});

test("a change keeps what it leaves out, but another accent needs another voice", async () => {
  await learn({ lang: "vi", accent: "Saigon", voice: GIANG });
  expect((await learn({ lang: "vi" })).body.learning).toEqual([{ lang: "vi", accent: "Saigon", voice: GIANG }]);
  expect((await learn({ lang: "vi", voice: HIEN })).body.learning).toEqual([{ lang: "vi", accent: "Saigon", voice: HIEN }]);
  expect((await learn({ lang: "vi", accent: "Hanoi" })).body.learning).toEqual([{ lang: "vi", accent: "Hanoi" }]);
  for (const lang of languages.filter((l) => l !== "vi").slice(0, 9)) await learn({ lang });
  expect((await learn({ lang: "zh" })).body.error).toContain("10 languages");
  expect((await learn({ lang: "vi", accent: "Huế" })).status, "one that is there can still change").toBe(200);
});

test("languages that were chosen before are still there", async () => {
  const learning = [{ lang: "vi", accent: "Saigon", voice: GIANG }, { lang: "fr" }];
  await s3.send(new PutObjectCommand({ Bucket: "kettle-test-only", Key: `v2/${account}/voice.json`, Body: JSON.stringify({ version: 1, learning, voice: VOICE }) }));
  expect((await ask("learning")).body).toEqual({ learning });
  expect((await ask("say", { lang: "vi", text: "xin chào" })).status).toBe(200);
  expect(to("text-to-speech")[0].path).toContain(GIANG);
});

test("the library can be opened at every language and accent there is", async () => {
  for (const lang of languages) expect((await ask("library", { language: voiceLanguage(lang), accent: accentsOf(lang)[0]?.find[0] })).status, lang).toBe(200);
  const queries = to("shared-voices").map((c) => new URLSearchParams(c.path.split("?")[1]));
  expect(queries).toHaveLength(languages.length);
  expect(queries[0].get("language") + " " + queries[0].get("accent")).toBe("vi northern");
  expect(queries.some((q) => q.get("language") === "no"), "ElevenLabs' code for Norwegian").toBe(true);
  expect(queries.some((q) => q.get("language") === "nb")).toBe(false);
});

test("choosing a voice of the library adds it to the account there, once", async () => {
  expect((await learn({ lang: "vi", accent: "Hanoi", voice: HIEN })).body).toEqual({ learning: [{ lang: "vi", accent: "Hanoi", voice: HIEN }] });
  expect(to("voices/add")).toEqual([{ path: `voices/add/${owner}/${HIEN}`, method: "POST", body: { new_name: "Hien - Warm and Deep Broadcaster" } }]);
  await learn({ lang: "vi", voice: HIEN });
  await learn({ lang: "vi", voice: GIANG });
  expect(to("voices/add")).toHaveLength(1);
  for (const voice of ["DearVoice00000000001", "NobodysVoice00000001", "x/../y"]) expect(await learn({ lang: "vi", voice })).toMatchObject({ status: 400, body: { error: expect.stringContaining("isn’t available any more") } });
  expect(to("voices/add")).toHaveLength(1);
  expect(undated((await ask("learning")).body).learning).toEqual([{ lang: "vi", accent: "Hanoi", voice: GIANG }]);
});

test("a voice that says the phrases of a language can't be removed, and it says which", async () => {
  await learn({ lang: "vi", voice: HIEN });
  await learn({ lang: "fr", voice: HIEN });
  const hien = async (as?: string) => (await ask("settings", {}, as)).body.voices.find((v: any) => v.id === HIEN);
  expect(await hien()).toMatchObject({ name: "Hien", removable: false, languages: ["vi", "fr"] });
  expect(await hien(someoneElse)).toEqual({ id: HIEN, name: "Hien", about: "Warm and deep broadcaster · Vietnamese, Northern accent", sample: true, removable: true });
  expect(await ask("remove", { voice: HIEN })).toEqual({ status: 400, body: { error: "That voice says your Vietnamese phrases. Choose another for them first." } });
  await ask("learning", { change: { drop: "vi" } });
  expect((await ask("remove", { voice: HIEN })).body.error).toContain("French");
  await learn({ lang: "fr", voice: GIANG });
  expect((await ask("remove", { voice: HIEN })).status).toBe(200);
  expect(mine.map((v) => v.voice_id)).toEqual([VOICE, GIANG]);
});

test("a voice the person added at ElevenLabs is there to choose, by a key that may only read", async () => {
  vi.useFakeTimers({ now: Date.now(), toFake: ["Date"] });
  answers["voices/add/"] = () => new Response("", { status: 401 });
  await learn({ lang: "vi", voice: GIANG });
  mine.push(listed(NHU, "Nhu", "vi", "standard"));
  vi.advanceTimersByTime(20_000);
  expect((await learn({ lang: "vi", accent: "Hanoi", voice: NHU })).body.learning).toEqual([{ lang: "vi", accent: "Hanoi", voice: NHU }]);
  expect(to("voices/add")).toEqual([]);
});

test("why a voice can't be added is explained as for the one that reads, and nothing is saved", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const tell = (status: number, code: string) => () => Response.json({ detail: { status: code, message: "with " + key } }, { status });
  for (const [answer, words] of [[tell(401, "missing_permissions"), "“Voices: Write”"], [tell(400, "voice_limit_reached"), "no room for another voice"], [() => new Response("key " + key, { status: 400 }), "didn’t add that voice"]] as const) {
    answers["voices/add/"] = answer;
    expect(await learn({ lang: "vi", voice: HIEN })).toEqual({ status: 400, body: { error: expect.stringContaining(words) } });
  }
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
  for (const [text, lang] of [["", "vi"], ["…", "vi"], ["a".repeat(700), "vi"], ["salve", "la"]]) expect((await say(text, lang)).status).toBe(400);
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

test("a voice that somebody else took out is asked no more, and what another said in its place is kept", async () => {
  await learn({ lang: "vi", voice: HIEN });
  expect((await ask("remove", { voice: HIEN }, someoneElse)).status).toBe(200);
  for (let i = 0; i < 3; i++) expect((await ask("say", { lang: "vi", text: "tạm biệt" })).body).toBe("mp3 tạm biệt");
  expect(to("text-to-speech").map((c) => c.path.split(/[/?]/)[1])).toEqual([VOICE]);
  await services().usage.recordModel(account, { cost: 1000 }, "x");
  expect((await ask("say", { lang: "vi", text: "tạm biệt" })).status, "without the budget too").toBe(200);
});

test("a long phrase is charged in full, and so is one that came too late", async () => {
  const text = "Xin chào. ".repeat(60).trim();
  expect((await ask("say", { lang: "vi", text })).status).toBe(200);
  expect((await usage()).characters).toBe(text.length);
  vi.spyOn(console, "error").mockImplementation(() => {});
  answers["text-to-speech/"] = () => {
    throw new DOMException("", "TimeoutError");
  };
  expect((await ask("say", { lang: "vi", text: "tạm biệt" })).status).toBe(503);
  expect((await usage()).characters).toBe(text.length + 8);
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
  expect((await ask("library", { language: "vi" })).body).toEqual({ voices: [], total: 0, more: false, accents: [] });
  expect((await learn({ lang: "vi", voice: GIANG })).status).toBe(400);
  expect((await ask("say", { lang: "vi", text: "xin chào" })).status).toBe(404);
  expect((await ask("sample", { voice: GIANG })).status).toBe(404);
  expect(calls).toEqual([]);
});
