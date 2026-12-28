// The words of a language, over the app's own route. What happens to them is in
// lib/server/words.test.ts.
import { beforeEach, expect, test, vi } from "vitest";
import { MOST_ADDED } from "../../lib/schema/words";
import { fakeS3, fakeSign, fakeVectors } from "../../lib/server/fakes";
import { useClients } from "../../lib/server/services";
import { notesRequest } from "./lambda";

const account = "ab".repeat(32);
const ask = async (input: object) => {
  const { statusCode, body } = await notesRequest("/v2/words", account, input);
  return { status: statusCode, body: JSON.parse(body) };
};
beforeEach(() => {
  vi.stubEnv("VAULT_BUCKET", "kettle-test-only");
  vi.stubEnv("VECTOR_BUCKET", "kettle-test-vectors");
  useClients({ s3: fakeS3() as any, vectors: fakeVectors() as any, sign: fakeSign("https://storage.test"), ai: {} as any, enqueue: vi.fn() });
});

test("a whole list of words can be added at once", async () => {
  const letters = (i: number) => [...i.toString().padStart(3, "0")].map((d) => "bcdghklmnt"[Number(d)] + "a").join(" ");
  const add = Array.from({ length: MOST_ADDED }, (_, i) => ({ word: letters(i), meaning: "what it means, with an example and a remark ".repeat(5) }));
  const { status, body } = await ask({ lang: "vi", change: { add } });
  expect(status).toBe(200);
  expect(body.words).toHaveLength(MOST_ADDED);
  expect((await ask({ lang: "vi" })).body.words).toHaveLength(MOST_ADDED);
  expect((await ask({ lang: "vi", change: { add: [...add, { word: "xa" }] } })).status, "one too many").toBe(400);
});
