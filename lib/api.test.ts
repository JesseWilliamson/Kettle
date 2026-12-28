import { afterEach, expect, test, vi } from "vitest";
import { ApiError, call } from "./api";

const fetched = vi.hoisted(() => vi.fn());
vi.mock("./account", () => ({ accountFetch: fetched }));
afterEach(() => fetched.mockReset());

const answer = (body: string, status = 200) => fetched.mockResolvedValue(new Response(body, { status }));

test("an answer that breaks off is no answer, not an empty one", async () => {
  answer('{"ai":{"usd":1');
  const failed = await call("/v2/usage").catch((e) => e);
  expect(failed).toBeInstanceOf(ApiError);
  expect(failed).toMatchObject({ status: 0, message: "Couldn’t reach Learnbetter. Check your connection." });
});

test("so is one that comes too slowly", async () => {
  fetched.mockResolvedValue({ ok: true, status: 200, json: () => Promise.reject(new DOMException("", "TimeoutError")) });
  await expect(call("/v2/usage")).rejects.toThrow("took too long");
});

test("an error without a readable answer still says what it was", async () => {
  answer("<html>Bad gateway", 502);
  await expect(call("/v2/usage")).rejects.toMatchObject({ status: 502, message: "Learnbetter had a problem. Try again in a moment." });
});

test("whoever stopped the call gets that back", async () => {
  const stop = new AbortController();
  const reason = new DOMException("", "AbortError");
  fetched.mockImplementation(async () => (stop.abort(), { ok: true, status: 200, json: () => Promise.reject(reason) }));
  await expect(call("/v2/usage", {}, 1000, stop.signal)).rejects.toBe(reason);
});
