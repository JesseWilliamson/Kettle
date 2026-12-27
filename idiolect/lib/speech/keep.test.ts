import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { filesAt, forget, Unreachable } from "./keep";

const model = "https://files.test/v1/model.onnx";
const vi1 = "/api/speech/files?name=pronunciada-vi.bin&v=1";
const site = "https://site.test";
let kept: Map<string, Response>;
let fetched: string[];
let answer: (url: string) => Response | Promise<Response>;
const file = (text: string, headers = {}) => new Response(text, { headers: { "content-type": "application/octet-stream", "content-length": String(text.length), ...headers } });
const text = (files: Uint8Array[]) => files.map((f) => new TextDecoder().decode(f));

beforeEach(() => {
  kept = new Map();
  fetched = [];
  answer = (url) => file("bytes of " + url);
  const full = (url: string) => new URL(url, site).href;
  vi.stubGlobal("location", { href: site + "/graph", origin: site });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    fetched.push(`${init.credentials} ${url}`);
    return answer(url);
  });
  vi.stubGlobal("caches", {
    open: async () => ({
      match: async (url: string) => kept.get(full(url))?.clone(),
      put: async (url: string, r: Response) => void kept.set(full(url), r),
      delete: async (url: string) => kept.delete(full(url)),
      keys: async () => [...kept.keys()].map((url) => ({ url })),
    }),
  });
});
afterEach(() => void vi.unstubAllGlobals());

test("files are fetched once, with honest progress, and kept", async () => {
  const heard: [number, number][] = [];
  const all = ("bytes of " + model + "bytes of " + vi1).length;
  expect(text(await filesAt([model, vi1], (...h) => heard.push(h)))).toEqual(["bytes of " + model, "bytes of " + vi1]);
  expect(heard.every(([loaded, bytes]) => bytes === all && loaded <= all)).toBe(true);
  expect(heard.at(-1)).toEqual([all, all]);
  // Only our own server learns who asks.
  expect(fetched).toEqual(["omit " + model, "same-origin " + vi1]);
  heard.length = 0;
  expect(text(await filesAt([model, vi1], (...h) => heard.push(h)))).toHaveLength(2);
  expect([fetched.length, heard.length]).toEqual([2, 0]);
});

test("a changed file replaces the one before, and counts alone", async () => {
  await filesAt([model, vi1], () => {});
  const heard: number[] = [];
  const next = vi1.replace("v=1", "v=2");
  await filesAt([model, next], (_, bytes) => heard.push(bytes));
  expect([...kept.keys()]).toEqual([model, site + next]);
  expect(new Set(heard)).toEqual(new Set([("bytes of " + next).length]));
});

test("a broken connection, a cut file and a public network's sign-in page are the same: out of reach", async () => {
  for (const bad of [() => Promise.reject(new TypeError("Failed to fetch")), () => file("half", { "content-length": "9" }), () => new Response("<html>", { headers: { "content-type": "text/html" } })]) {
    answer = (url) => (url === model ? bad() : file("ok"));
    await expect(filesAt([model, vi1], () => {})).rejects.toBeInstanceOf(Unreachable);
    expect(kept.has(model)).toBe(false);
  }
  answer = () => new Response("", { status: 404 });
  await expect(filesAt([model], () => {})).rejects.not.toBeInstanceOf(Unreachable);
});

test("without storage it works as well, and what doesn't work can be forgotten", async () => {
  await filesAt([model], () => {});
  await forget([model]);
  expect(kept.size).toBe(0);
  vi.stubGlobal("caches", { open: async () => Promise.reject(new DOMException("no", "SecurityError")) });
  expect(text(await filesAt([model], () => {}))).toEqual(["bytes of " + model]);
});
