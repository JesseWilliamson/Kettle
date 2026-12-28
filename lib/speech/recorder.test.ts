// The recorder with made-up sound: pieces of 50 ms whose loudness is given.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { MicOptions } from "@/lib/voice/mic";
import { VoiceTrouble } from "@/lib/voice/types";
import { record, type Take } from "./recorder";

let mic: MicOptions;
let closed: number;
let opened: () => Promise<void>;
vi.mock("@/lib/voice/mic", () => ({
  openMic: async (options: MicOptions) => {
    mic = options;
    await opened();
    return { level: () => 0.5, mute() {}, close: () => void closed++ };
  },
}));
const ROOM = -65;
const VOICE = -30;
const settle = () => vi.advanceTimersByTimeAsync(0);
const got = { level: vi.fn(), done: vi.fn<(take: Take) => void>(), failed: vi.fn() };
/** Seconds of sound. Each sample says which piece it is of. */
let piece: number;
async function sound(db: number, seconds: number, rate = 16_000) {
  for (let i = 0; i < Math.round(seconds * 20); i++) mic.raw!(new Float32Array(rate / 20).fill(piece++), db, rate);
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers();
  closed = piece = 0;
  opened = async () => {};
  for (const fn of Object.values(got)) fn.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("it stops by itself after what was said, and keeps little of the silence", async () => {
  record(got);
  await settle();
  // Nothing that changes the sounds.
  expect(mic).toMatchObject({ calls: false });
  await sound(ROOM, 3);
  await sound(VOICE, 1);
  await sound(ROOM, 0.8);
  await sound(VOICE, 1);
  expect(got.done).not.toHaveBeenCalled();
  await sound(ROOM, 1.15);
  expect(closed).toBe(0);
  await sound(ROOM, 0.1);
  expect(closed).toBe(1);
  const [{ samples, seconds }] = got.done.mock.calls[0];
  expect(samples.length).toBe(seconds * 16_000);
  // 2.8 s were said, from 3 to 5.8: with half a second before and 0.4 s after.
  expect(samples[0] / 20).toBeCloseTo(2.45, 1);
  expect(samples.at(-1)! / 20).toBeCloseTo(6.2, 1);
  await sound(VOICE, 1);
  expect([got.done.mock.calls.length, got.failed.mock.calls.length]).toEqual([1, 0]);
  expect(got.level).toHaveBeenCalledWith(0.5);
});

test("a tap ends it at once, also for someone as quiet as the room", async () => {
  const one = record(got);
  await settle();
  await sound(ROOM, 0.5);
  await sound(VOICE, 1);
  one.stop();
  expect(closed).toBe(1);
  await settle();
  expect(got.done.mock.calls[0][0].seconds).toBe(1.5);
  const two = record(got);
  await settle();
  await sound(-50, 2);
  two.stop();
  await settle();
  expect(got.done.mock.calls[1][0].seconds).toBe(2);
  expect(got.failed).not.toHaveBeenCalled();
});

test("nothing heard is silence: after 15 s, after a tap, and when no sound comes at all", async () => {
  record(got);
  await settle();
  await sound(ROOM, 3);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(got.failed.mock.calls).toEqual([["silent"]]);
  const two = record(got);
  await settle();
  await sound(ROOM, 1);
  two.stop();
  record(got);
  await settle();
  await vi.advanceTimersByTimeAsync(15_000);
  expect(got.failed.mock.calls).toEqual([["silent"], ["silent"], ["silent"]]);
  expect(closed).toBe(3);
  expect(got.done).not.toHaveBeenCalled();
});

test("someone who never pauses is stopped 15 s after they began", async () => {
  record(got);
  await settle();
  await vi.advanceTimersByTimeAsync(10_000);
  await sound(ROOM, 0.5);
  await sound(VOICE, 1);
  await vi.advanceTimersByTimeAsync(14_900);
  expect(got.done).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(200);
  expect(got.done).toHaveBeenCalledOnce();
});

test("each trouble with the microphone has its name", async () => {
  for (const [code, why] of [["blocked", "refused"], ["device", "missing"], ["busy", "taken"], ["other", "other"]] as const) {
    opened = async () => { throw new VoiceTrouble(code as any); };
    record(got);
    await settle();
    expect(got.failed).toHaveBeenLastCalledWith(why);
  }
  opened = async () => {};
  record(got);
  await settle();
  await sound(VOICE, 1);
  mic.ended();
  expect(got.failed).toHaveBeenLastCalledWith("taken");
  expect(got.failed).toHaveBeenCalledTimes(5);
  expect(got.done).not.toHaveBeenCalled();
});

test("after cancelling nothing is said, and a microphone that opens late is closed", async () => {
  let open!: () => void;
  opened = () => new Promise((resolve) => (open = resolve));
  const one = record(got);
  one.cancel();
  open();
  await settle();
  expect(closed).toBe(1);
  await sound(VOICE, 1);
  await vi.advanceTimersByTimeAsync(60_000);
  one.stop();
  expect([got.done, got.failed, got.level].map((f) => f.mock.calls.length)).toEqual([0, 0, 0]);
});

test("a microphone at another rate is converted by the browser", async () => {
  const made = vi.fn();
  vi.stubGlobal("OfflineAudioContext", class {
    destination = {};
    constructor(_: number, public length: number, rate: number) { made(length, rate); }
    createBuffer = (_: number, length: number, rate: number) => ({ copyToChannel: () => made(length, rate) });
    createBufferSource = () => ({ connect() {}, start() {} });
    startRendering = async () => ({ getChannelData: () => new Float32Array(this.length) });
  });
  const one = record(got);
  await settle();
  await sound(VOICE, 1, 48_000);
  one.stop();
  await settle();
  expect(made.mock.calls).toEqual([[16_000, 16_000], [48_000, 48_000]]);
  expect(got.done.mock.calls[0][0].seconds).toBe(1);
});
