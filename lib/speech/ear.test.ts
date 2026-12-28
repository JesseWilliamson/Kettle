// The judge without a browser: a worker that answers when it is told to.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiError } from "@/lib/api";
import type { ToEar } from "./ear.worker";

const files = vi.fn();
const sounds = vi.fn();
vi.mock("@/lib/api", async (original) => ({ ...(await original<object>()), api: { speechFiles: (l: string) => files(l), phraseSounds: (p: any, a?: string) => sounds(p, a) } }));
vi.mock("zustand", async (original) => {
  // The hook, without React: it gives what it would render now.
  const { create } = await original<any>();
  return { create: () => (init: any) => { const store = create()(init); return Object.assign((pick: any) => pick(store.getState()), store); } };
});

const score = { prob: 0.9, warnings: [], words: [{ text: "chào", prob: 0.9, start: 0, end: 1, phones: [] }] };
class FakeWorker {
  static all: FakeWorker[] = [];
  got: ToEar[] = [];
  over = false;
  onmessage!: (e: { data: any }) => void;
  onerror!: (e: any) => void;
  constructor() { FakeWorker.all.push(this); }
  postMessage(message: ToEar) { this.got.push(message); }
  terminate() { this.over = true; }
  say(data: any) { this.onmessage({ data }); }
}
const it = () => FakeWorker.all.at(-1)!;
const settle = () => vi.advanceTimersByTimeAsync(0);
const second = new Float32Array(16_000);
const chào = { text: "chào", lang: "vi" };
let ear: typeof import("./ear");
let online: (() => void)[];

beforeEach(async () => {
  vi.useFakeTimers();
  FakeWorker.all = [];
  online = [];
  files.mockReset().mockImplementation(async (lang) => ({ model: "/m", language: "/" + lang, judge: "pronunciada 1.6.0 · " + lang }));
  sounds.mockReset().mockImplementation(async (p) => ({ words: [{ text: p.text }] }));
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("addEventListener", (type: string, fn: () => void) => type === "online" && online.push(fn));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.resetModules();
  ear = await import("./ear");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
async function awake(lang = "vi") {
  const waking = ear.wake(lang);
  await settle();
  it().say({ done: null });
  await waking;
}

test("once the files have been fetched, the browser is asked one time to keep them, and may say no", async () => {
  const persist = vi.fn(() => Promise.reject(new Error("no")));
  vi.stubGlobal("navigator", { onLine: true, storage: { persist } });
  await awake("vi");
  expect(persist, "they were here already").not.toHaveBeenCalled();
  for (const lang of ["de", "fr"]) {
    const waking = ear.wake(lang);
    await settle();
    it().say({ loaded: 5, bytes: 10 });
    expect(persist).toHaveBeenCalledTimes(lang === "de" ? 0 : 1);
    it().say({ done: null });
    await waking;
  }
  expect(persist).toHaveBeenCalledTimes(1);
});

test("nothing is loaded before it is asked for, and then the state follows", async () => {
  expect(ear.useEar("vi")).toEqual({ at: "asleep" });
  expect(files).not.toHaveBeenCalled();
  const waking = [ear.wake("vi"), ear.wake("vi")];
  await settle();
  expect(ear.useEar("vi")).toEqual({ at: "loading", share: 0, bytes: 0 });
  expect(it().got).toEqual([{ load: { lang: "vi", files: expect.objectContaining({ language: "/vi" }) } }]);
  it().say({ loaded: 30, bytes: 120 });
  expect(ear.useEar("vi")).toEqual({ at: "loading", share: 0.25, bytes: 120 });
  expect(ear.useEar("fr")).toEqual({ at: "asleep" });
  it().say({ done: null });
  await Promise.all(waking);
  expect(ear.useEar("vi")).toEqual({ at: "ready" });
  await ear.wake("vi");
  expect([FakeWorker.all.length, it().got.length, files.mock.calls.length]).toEqual([1, 1, 1]);
});

test("recordings are judged one after another, and a phrase's sounds are asked for once", async () => {
  const readings = [ear.judge(second, chào, "Hanoi"), ear.judge(new Float32Array(32_000), chào, "Hanoi")];
  await settle();
  it().say({ done: null });
  await settle();
  expect(it().got).toHaveLength(2);
  it().say({ done: score });
  expect(await readings[0]).toMatchObject({ prob: 0.9, seconds: 1, judge: "pronunciada 1.6.0 · vi" });
  await settle();
  expect(it().got).toHaveLength(3);
  it().say({ done: score });
  expect(await readings[1]).toMatchObject({ seconds: 2 });
  expect(sounds.mock.calls).toEqual([[chào, "Hanoi"]]);
  // The caller can still play it.
  expect(second.length).toBe(16_000);
});

test("another language takes the first one's place", async () => {
  await awake("vi");
  await awake("fr");
  expect(ear.useEar("vi")).toEqual({ at: "asleep" });
  expect(ear.useEar("fr")).toEqual({ at: "ready" });
  const reading = ear.judge(second, chào);
  await settle();
  it().say({ done: null });
  await settle();
  it().say({ done: score });
  await reading;
  expect(FakeWorker.all).toHaveLength(1);
  expect(it().got.map((m) => ("load" in m ? m.load.lang : "judge"))).toEqual(["vi", "fr", "vi", "judge"]);
});

test("after five quiet minutes it gives its memory back, and wakes again", async () => {
  await awake();
  await vi.advanceTimersByTimeAsync(4 * 60_000);
  const reading = ear.judge(second, chào);
  await settle();
  it().say({ done: score });
  await reading;
  await vi.advanceTimersByTimeAsync(4 * 60_000);
  expect(it().over).toBe(false);
  await vi.advanceTimersByTimeAsync(61_000);
  expect(it().over).toBe(true);
  expect(ear.useEar("vi")).toEqual({ at: "asleep" });
  await awake();
  expect(ear.useEar("vi")).toEqual({ at: "ready" });
  expect(FakeWorker.all).toHaveLength(2);
});

test("without a connection it says so, and goes on when it is back", async () => {
  files.mockRejectedValueOnce(new ApiError("Couldn’t reach Learnbetter.", 0));
  await ear.wake("vi");
  expect(ear.useEar("vi")).toEqual({ at: "failed", why: "offline" });
  online[0]();
  await settle();
  it().say({ why: "offline", reason: "Failed to fetch" });
  await settle();
  expect(ear.useEar("vi")).toEqual({ at: "failed", why: "offline" });
  expect(it().over).toBe(true);
  // The addresses are known by now, so the server isn't needed.
  files.mockRejectedValue(new ApiError("Couldn’t reach Learnbetter.", 0));
  await awake();
  expect(ear.useEar("vi")).toEqual({ at: "ready" });
});

test("a connection that comes back while an attempt is still failing counts too", async () => {
  const waking = ear.wake("vi");
  await settle();
  online[0]();
  it().say({ why: "offline", reason: "Failed to fetch" });
  await waking;
  await vi.advanceTimersByTimeAsync(1);
  expect(FakeWorker.all).toHaveLength(2);
  // Once only: the next time it waits for the connection.
  it().say({ why: "offline", reason: "Failed to fetch" });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(ear.useEar("vi")).toEqual({ at: "failed", why: "offline" });
  expect([FakeWorker.all.length, online.length]).toEqual([2, 1]);
});

test("a browser that can't is told apart, also without WebAssembly", async () => {
  const reading = ear.judge(second, chào);
  const failed = expect(reading).rejects.toThrow("This browser can’t judge pronunciation");
  await settle();
  it().say({ why: "browser", reason: "CompileError" });
  await failed;
  expect(ear.useEar("vi")).toEqual({ at: "failed", why: "browser" });
  vi.stubGlobal("WebAssembly", undefined);
  await ear.wake("vi");
  expect(ear.useEar("vi")).toEqual({ at: "failed", why: "browser" });
  expect(FakeWorker.all).toHaveLength(1);
});

test("one that gets stuck, or falls over, is replaced", async () => {
  await awake();
  const stuck = expect(ear.judge(second, chào)).rejects.toThrow("Judging your pronunciation didn’t work. Try again.");
  await vi.advanceTimersByTimeAsync(60_000);
  await stuck;
  expect(it().over).toBe(true);
  const fell = expect(ear.judge(second, chào)).rejects.toThrow("Try again.");
  await settle();
  expect(FakeWorker.all).toHaveLength(2);
  it().onerror({ message: "out of memory" });
  await fell;
  await awake();
  expect(FakeWorker.all).toHaveLength(3);
});

test("a refusal by the server reaches the person in its own words, and can be tried again", async () => {
  await awake();
  sounds.mockRejectedValueOnce(new ApiError("Install uv.", 503));
  await expect(ear.judge(second, chào)).rejects.toThrow("Install uv.");
  expect(ear.useEar("vi")).toEqual({ at: "ready" });
  const reading = ear.judge(second, chào);
  await settle();
  it().say({ done: score });
  await reading;
  expect(sounds).toHaveBeenCalledTimes(2);
});

test("what can't be judged isn't tried", async () => {
  expect([ear.canJudge("vi"), ear.canJudge("tlh")]).toEqual([true, false]);
  await expect(ear.judge(new Float32Array(0), chào)).rejects.toThrow("empty");
  await expect(ear.judge(new Float32Array(16_000 * 61), chào)).rejects.toThrow("too long");
  await expect(ear.judge(second, { text: "nuqneH", lang: "tlh" })).rejects.toThrow();
  expect(FakeWorker.all).toHaveLength(0);
});
