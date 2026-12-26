// The passes for the speech service: what is asked for, what leaves the server, and
// how many there are in a day. ElevenLabs is a stand-in here.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fakeS3, fakeSign, fakeVectors } from "../../lib/server/fakes";
import { useClients } from "../../lib/server/services";
import { VOICE_PASSES } from "../../lib/server/usage";
import { notesRequest } from "./lambda";

const account = "ab".repeat(32);
const key = "test-only-key";
const real = globalThis.fetch;
const asked = vi.fn();
let answer: () => Response;
const post = async (as = account, use = "hear") => {
  const { statusCode, body } = await notesRequest("/v2/voice", as, { use, who: "ignored" });
  return { status: statusCode, body: JSON.parse(body), text: body };
};

beforeEach(() => {
  asked.mockReset();
  answer = () => Response.json({ token: "pass", expires_in_seconds: 60, more: key });
  vi.stubEnv("VAULT_BUCKET", "kettle-test-only");
  vi.stubEnv("VECTOR_BUCKET", "kettle-test-vectors");
  vi.stubGlobal("fetch", async (url: any, init: any) => {
    if (!String(url).includes("elevenlabs")) return real(url, init);
    asked(String(url), init);
    return answer();
  });
  useClients({ s3: fakeS3() as any, vectors: fakeVectors() as any, sign: fakeSign("https://storage.test"), ai: {} as any, enqueue: vi.fn() });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.stubEnv("ELEVENLABS_API_KEY", "");
});

test("without a key there is no voice service, and nobody is asked", async () => {
  expect((await post()).status).toBe(404);
  expect(asked).not.toHaveBeenCalled();
});

test("a pass is for one use, and says nothing about who asked", async () => {
  vi.stubEnv("ELEVENLABS_API_KEY", key);
  expect(await post()).toMatchObject({ status: 200, text: '{"token":"pass"}' });
  expect(await post(account, "speak")).toMatchObject({ status: 200, text: '{"token":"pass"}' });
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
