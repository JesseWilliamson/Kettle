// The sounds of a phrase and the judge's files, over the app's own routes. Python
// is a stand-in here; tests/server/sounds.test.ts has the real one.
import { mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fakeS3, fakeSign, fakeVectors } from "../../lib/server/fakes";
import { services, useClients } from "../../lib/server/services";
import type { SoundsAnswer } from "../../lib/server/sounds";
import { SOUNDS_A_DAY } from "../../lib/server/usage";
import { notesRequest } from "./lambda";

const account = "cd".repeat(32);
const python = vi.fn<(request: any) => Promise<SoundsAnswer>>();
const logged: string[] = [];
let s3: ReturnType<typeof fakeS3>;
let folder: string;
const post = async (path: string, input: object, as = account) => {
  const { statusCode, body } = await notesRequest(path, as, input);
  return { status: statusCode, body: JSON.parse(body) };
};
const ask = (input: object, as?: string) => post("/v2/speech/sounds", input, as);
/** As after a restart: nothing in memory. */
const start = (clients: object = { sounds: python }) => useClients({ s3: s3 as any, vectors: fakeVectors() as any, sign: fakeSign("https://storage.test"), ai: {} as any, enqueue: vi.fn(), ...clients });

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "speech-"));
  vi.stubEnv("VAULT_BUCKET", "kettle-test-only");
  vi.stubEnv("VECTOR_BUCKET", "kettle-test-vectors");
  python.mockReset().mockImplementation(async ({ text }) => ({ target: { words: text.split(" ").map((w: string) => ({ text: w })), warnings: [] } }));
  logged.length = 0;
  for (const kind of ["log", "warn", "error", "info"] as const) vi.spyOn(console, kind).mockImplementation((...words) => void logged.push(words.join(" ")));
  s3 = fakeS3();
  start();
});
afterEach(() => {
  rmSync(folder, { recursive: true });
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

test("a phrase is worked out once, however it is typed, and again for somebody else", async () => {
  const first = await ask({ lang: "vi", accent: "Hanoi", text: "Xin chào" });
  expect(first).toEqual({ status: 200, body: { target: { words: [{ text: "Xin" }, { text: "chào" }], warnings: [] } } });
  expect(await ask({ lang: "vi", accent: "hà nội", text: "  Xin\n chào ".normalize("NFD") })).toEqual(first);
  start();
  expect(await ask({ lang: "vi", text: "Xin chào" })).toEqual(first);
  expect(python.mock.calls).toEqual([[{ lang: "vi", text: "Xin chào", accent: "north" }]]);
  // Or how fast it came would tell them that somebody practises it.
  expect(await ask({ lang: "vi", text: "Xin chào" }, "ef".repeat(32))).toEqual(first);
  expect(python).toHaveBeenCalledTimes(2);
});

test("Hanoi's sounds come first in Vietnamese, unless a southern accent or Huế's is asked for", async () => {
  for (const accent of ["Hanoi", "hanoi.", "northern", undefined, "Huế", "Saigon", "Sài Gòn", "South", "Ho Chi Minh City"]) await ask({ lang: "vi", accent, text: "da " + accent });
  await ask({ lang: "fr", accent: "Hanoi", text: "bonjour" });
  expect(python.mock.calls.map(([r]) => r.accent)).toEqual(["north", "north", "north", "north", "", "", "", "", "", ""]);
});

test("what can't be read aloud is refused with the reason, and neither kept nor logged", async () => {
  python.mockResolvedValueOnce({ error: "unreadable" });
  expect(await ask({ lang: "vi", text: "secret !!!" })).toEqual({ status: 400, body: { error: "There’s nothing in that to say aloud." } });
  python.mockResolvedValueOnce({ target: { words: [{ text: "chào" }], warnings: ["no_pron:secret", "no_pron:?"] } });
  expect((await ask({ lang: "vi", text: "chào secret" })).body.error).toContain("“secret” can’t be read aloud");
  python.mockResolvedValueOnce({ target: { words: Array(61).fill({ text: "a" }) } });
  expect((await ask({ lang: "vi", text: "secret a" })).body.error).toContain("under 60 words");
  // Punctuation has no sound, and that is fine.
  python.mockResolvedValueOnce({ target: { words: [{ text: "chào" }], warnings: ["no_pron:…"] } });
  expect((await ask({ lang: "vi", text: "chào …" })).status).toBe(200);
  for (const bad of [{ lang: "vi", text: "" }, { lang: "vi", text: "a".repeat(201) }, { lang: "vi" }, { lang: "vi", text: 5 }, {}]) expect((await ask(bad)).status).toBe(400);
  expect((await ask({ lang: "tlh", text: "secret" })).status).toBe(400);
  expect((await ask({ lang: "vi", text: " \n " })).status).toBe(400);
  expect(logged.join()).not.toContain("secret");
});

test("when Python fails it is tried again the next time, and nothing says what was asked", async () => {
  for (const error of ["failed", "missing"] as const) {
    python.mockResolvedValueOnce({ error });
    expect(await ask({ lang: "vi", text: "secret" })).toEqual({ status: 503, body: { error: expect.stringContaining("couldn’t be worked out") } });
  }
  expect((await ask({ lang: "vi", text: "secret" })).status).toBe(200);
  start({});
  expect((await ask({ lang: "vi", text: "another secret" })).body.error).toContain("isn’t set up here");
  expect(logged.join()).not.toContain("secret");
});

test("storage that fails is no reason to fail, and its key says nothing", async () => {
  const send = s3.send.bind(s3);
  const keys: string[] = [];
  (s3 as any).send = async (command: any) => {
    const { Key } = command.input;
    if (!Key?.startsWith("v2/sounds/")) return send(command);
    keys.push(Key);
    throw Object.assign(Error("no"), { name: "SlowDown" });
  };
  expect((await ask({ lang: "vi", text: "secret" })).status).toBe(200);
  expect(new Set(keys).size).toBe(1);
  expect(keys[0]).toMatch(/^v2\/sounds\/[a-f0-9]{64}\.json$/);
  expect(logged.join()).not.toContain("secret");
});

test("a person has so many phrases in a day", async () => {
  const today = new Date().toISOString();
  const month = today.slice(0, 7);
  s3.upload(`v2/${account}/usage/${month}.json`, JSON.stringify({ month, ai: { usd: 0, days: {} }, mcp: { calls: 0, days: {} }, sounds: { days: { [today.slice(8, 10)]: SOUNDS_A_DAY - 1 } } }));
  expect((await ask({ lang: "vi", text: "chào" })).status).toBe(200);
  expect(await ask({ lang: "vi", text: "chào" })).toEqual({ status: 429, body: { error: expect.stringContaining("all the phrases for today") } });
  expect((await ask({ lang: "vi", text: "chào" }, "ef".repeat(32))).status).toBe(200);
});

test("on the server, the teacher's phrases go the same way", async () => {
  const { sounds } = services();
  expect(await sounds(account, "vi", "Hanoi", "xin chào")).toMatchObject({ words: [{ text: "xin" }, { text: "chào" }] });
  await expect(sounds(account, "vi", "Hanoi", "")).rejects.toThrow("nothing in that");
});

test("the judge's files come from Pronunciada, or from a folder of one's own", async () => {
  vi.stubEnv("SPEECH_FILES", folder);
  const files = async (lang = "vi") => (await post("/v2/speech/files", { lang })).body;
  const original = await files();
  expect(original).toEqual({
    model: expect.stringMatching(/^https:\/\/huggingface\.co\/spaces\/kimitonatsu\/pronunciada\/resolve\/[a-f0-9]{40}\/models\/model\.onnx$/),
    language: expect.stringMatching(/\/models\/pronunciada-vi\.bin$/),
    judge: "pronunciada 1.6.0 · vi",
  });
  const path = join(folder, "pronunciada-vi.bin");
  writeFileSync(path, "my own");
  const mine = await files();
  expect(mine.model).toBe(original.model);
  expect(mine.language).toBe(`/v2/speech/files?name=pronunciada-vi.bin&v=${statSync(path).mtime.getTime()}-6`);
  expect(mine.judge).toMatch(/^pronunciada 1\.6\.0 · vi · own file of \d/);
  expect(mine.judge.length).toBeLessThanOrEqual(80);
  expect((await files("fr")).judge).toBe("pronunciada 1.6.0 · fr");
  utimesSync(path, new Date(), new Date(Date.now() + 5000));
  expect((await files()).language).not.toBe(mine.language);
  writeFileSync(join(folder, "model.onnx"), "my model");
  expect(await files()).toMatchObject({ model: expect.stringContaining("/v2/speech/files?name=model.onnx"), judge: expect.stringContaining("own model of") });
  rmSync(path);
  rmSync(join(folder, "model.onnx"));
  expect(await files()).toEqual(original);
  expect((await post("/v2/speech/files", { lang: "../../x" })).status).toBe(400);
});

test("a file of one's own is served to who is signed in, and nothing else in or around the folder", async () => {
  vi.stubEnv("SPEECH_FILES", folder);
  writeFileSync(join(folder, "pronunciada-vi.bin"), "my own");
  writeFileSync(join(folder, "notes.txt"), "private");
  const { GET } = await import("../../app/v2/speech/files/route");
  const get = (name: string) => GET(new Request("https://test.invalid/v2/speech/files?name=" + encodeURIComponent(name)));
  const auth = vi.spyOn(await import("../../lib/server/auth"), "authenticate").mockResolvedValue({ refused: 401 });
  expect((await get("pronunciada-vi.bin")).status).toBe(401);
  auth.mockResolvedValue({ account, email: "a@b.test", cookies: [] });
  const file = await get("pronunciada-vi.bin");
  expect([file.status, file.headers.get("content-length"), file.headers.get("content-type"), await file.text()]).toEqual([200, "6", "application/octet-stream", "my own"]);
  for (const name of ["", "notes.txt", "model.onnx", "../state.bin", "pronunciada-vi.bin/../notes.txt", "pronunciada-../x.bin"]) expect((await get(name)).status, name).toBe(404);
  // Online there is no such folder.
  vi.stubEnv("SPEECH_FILES", "");
  expect((await get("pronunciada-vi.bin")).status).toBe(404);
});
