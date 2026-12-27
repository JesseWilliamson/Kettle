// Claude Haiku 5.5 and Fable 5.2 take at most 24 optional fields in all strict
// tools of a request together, and refuse a request that has more.
import { expect, test, vi } from "vitest";
import { fakeS3, fakeSign, fakeVectors } from "./fakes";
import { useClients } from "./services";

test("the teacher's strict tools stay under the limit of optional fields", () => {
  for (const [name, value] of Object.entries({ VAULT_BUCKET: "b", VECTOR_BUCKET: "v", INTERACTIVE_URL: "http://127.0.0.1:1" })) vi.stubEnv(name, value);
  const { ai } = useClients({ s3: fakeS3() as any, vectors: fakeVectors() as any, sign: fakeSign as any, ai: {} as any, enqueue: (async () => {}) as any, verify: (async () => {}) as any });
  const optional = (x: any): number => {
    if (!x || typeof x !== "object") return 0;
    const inside = Object.entries(x.properties ?? {}).map(([name, of]) => (x.required?.includes(name) ? 0 : 1) + optional(of));
    return inside.reduce((sum, n) => sum + n, optional(x.items));
  };
  const strict = (ai.given.tools as any[]).filter((t) => t.strict);
  expect(strict.length).toBeGreaterThan(4);
  expect(strict.length).toBeLessThanOrEqual(20);
  expect(strict.reduce((sum, t) => sum + optional(t.input_schema), 0)).toBeLessThanOrEqual(24);
});
