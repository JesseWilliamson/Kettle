import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { browserTranscriber, type Recognition } from "./browser-speech";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }));
afterEach(() => void vi.useRealTimers());
const settled = async <T>(promise: Promise<T>, ms = 60_000) => {
  const result = promise.then((text) => ({ text }));
  await vi.advanceTimersByTimeAsync(ms);
  return result;
};

function recogniser() {
  const all: any[] = [];
  class Fake implements Recognition {
    continuous = false;
    interimResults = false;
    maxAlternatives = 0;
    onstart = null as any;
    onresult = null as any;
    onerror = null as any;
    onend = null as any;
    running = false;
    constructor() {
      all.push(this);
    }
    start() {
      if (all.some((r) => r.running)) throw Error("two at once");
      this.running = true;
      setTimeout(() => this.onstart?.());
    }
    stop() {
      setTimeout(() => this.end(), 100);
    }
    abort() {
      setTimeout(() => this.end(), 20);
    }
    end() {
      this.running = false;
      this.onend?.();
    }
    say(...texts: string[]) {
      this.onresult?.({ results: texts.map((t) => Object.assign([{ transcript: t }], { isFinal: true })) });
    }
  }
  return { Fake, all };
}
test("the browser's recognition goes on after each pause and keeps every word", async () => {
  const { Fake, all } = recogniser();
  const words: string[] = [];
  const utterance = browserTranscriber({ Recognition: Fake }).start({ words: (w) => words.push(w), trouble() {} });
  await vi.advanceTimersByTimeAsync(10);
  all[0].say("the period");
  all[0].say("the period", " doubles");
  all[0].end();
  await vi.advanceTimersByTimeAsync(10);
  all[1].say("I think");
  expect(words).toEqual(["the period", "the period doubles", "the period doubles I think"]);
  const done = settled(utterance.finish(), 2000);
  all[1].say("I think so");
  expect(await done).toEqual({ text: "the period doubles I think so" });
  expect(all[1].running).toBe(false);
});
test("the browser's recognition tries again after trouble, says when it can't, and never runs twice", async () => {
  const { Fake, all } = recogniser();
  const trouble: string[] = [];
  const transcriber = browserTranscriber({ Recognition: Fake });
  const utterance = transcriber.start({ trouble: (t) => trouble.push(t) });
  await vi.advanceTimersByTimeAsync(10);
  all[0].say("before");
  for (let i = 0; i < 5; i++) {
    all.at(-1).onerror?.({ error: "network" });
    all.at(-1).end();
    await vi.advanceTimersByTimeAsync(6000);
  }
  expect(trouble).toEqual(["service"]);
  expect(await settled(utterance.finish())).toEqual({ text: "before" });
  const one = transcriber.start({ trouble: (t) => trouble.push(t) });
  await vi.advanceTimersByTimeAsync(10);
  one.cancel();
  transcriber.start({ trouble: (t) => trouble.push(t) });
  await vi.advanceTimersByTimeAsync(100);
  expect(all.filter((r) => r.running)).toHaveLength(1);
  all.at(-1).onerror({ error: "not-allowed" });
  expect(trouble).toEqual(["service", "blocked"]);
});
