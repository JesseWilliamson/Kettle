import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { maxSpoken } from "@/lib/schema/chat";
import { createListener, saidFor, type Listener, type Recognition } from "./listener";
import { alreadySaid, latest } from "./words";

type Part = string | { maybe: string };
/** The browser's recogniser, as cloud and tests/support/speech.ts know it. */
class Fake implements Recognition {
  static all: Fake[] = [];
  static refuse = "";
  continuous = false;
  interimResults = false;
  maxAlternatives = 0;
  onstart: Recognition["onstart"] = null;
  onaudiostart: Recognition["onaudiostart"] = null;
  onresult: Recognition["onresult"] = null;
  onerror: Recognition["onerror"] = null;
  onend: Recognition["onend"] = null;
  running = false;
  results: any[] = [];
  constructor() {
    Fake.all.push(this);
  }
  start() {
    if (Fake.all.some((r) => r.running)) throw Error("two at once");
    this.running = true;
    queueMicrotask(() => {
      if (!this.running) return;
      if (Fake.refuse) return this.fail(Fake.refuse);
      this.onstart?.();
      this.onaudiostart?.();
    });
  }
  stop() {
    setTimeout(() => this.end(), 50);
  }
  abort() {
    setTimeout(() => this.end());
  }
  end() {
    if (!this.running) return;
    this.running = false;
    this.onend?.();
  }
  fail(error: string) {
    this.onerror?.({ error });
    this.end();
  }
  /** Hears words, replacing the ones that weren't settled. */
  say(...parts: Part[]) {
    this.results = [
      ...this.results.filter((r) => r.isFinal),
      ...parts.map((p) => Object.assign([{ transcript: typeof p === "string" ? p : p.maybe }], { isFinal: typeof p === "string" })),
    ];
    this.onresult?.({ results: this.results as any });
  }
}
const maybe = (text: string) => ({ maybe: text });
const now = () => Fake.all.at(-1)!;
const running = () => Fake.all.filter((r) => r.running).length;
const tick = (ms = 1) => vi.advanceTimersByTimeAsync(ms);
const state = (l: Listener) => l.store.getState();
async function on(more = {}) {
  const listener = createListener({ Recognition: Fake, ...more });
  listener.listenFor(1);
  listener.start();
  await tick();
  return listener;
}

beforeEach(() => {
  vi.useFakeTimers();
  Fake.all = [];
  Fake.refuse = "";
});
afterEach(() => vi.useRealTimers());

test("it listens on through pauses, sent messages and hours", async () => {
  const l = await on();
  expect(state(l).status).toBe("listening");
  for (let i = 0; i < 400; i++) {
    now().say("part " + i);
    expect(l.take(1)).toEqual({ text: "part " + i });
    now().onerror?.({ error: "no-speech" });
    await tick(30_000);
    now().end();
    await tick();
    expect(running()).toBe(1);
  }
  expect(state(l).status).toBe("listening");
  // Nothing piles up.
  expect(state(l).said.size).toBe(0);
});

test("words still being recognised are taken once, however they settle", async () => {
  const l = await on();
  now().say("it doubles", maybe("because root fo"));
  expect(l.take(1)).toEqual({ text: "it doubles because root fo" });
  expect(l.has(1)).toBe(false);
  now().say(maybe("because route four and"));
  expect(saidFor(state(l), 1)).toBe("and");
  now().say("Because root four and then", maybe("it"));
  expect(saidFor(state(l), 1)).toBe("and then it");
  // Sent again in the middle of the next phrase.
  expect(l.take(1)).toEqual({ text: "and then it" });
  now().say("it halves");
  expect(l.take(1)).toEqual({ text: "halves" });
  // The run ends on the words that were sent.
  now().say(maybe("so that's"));
  expect(l.take(1)).toEqual({ text: "so that's" });
  now().end();
  await tick();
  expect(l.take(1)).toBeUndefined();
});

test("a cut phrase that settles in pieces isn't repeated", async () => {
  const l = await on();
  now().say(maybe("one two three four five"));
  l.take(1);
  now().say("one two", maybe("three four five six"));
  expect(saidFor(state(l), 1)).toBe("six");
  now().say("three four", "five six seven");
  expect(l.take(1)).toEqual({ text: "six seven" });
});

test("words stay with the chat they were said in", async () => {
  const l = await on();
  now().say("for the first", maybe("chat and"));
  l.listenFor(2);
  now().say("chat and for the second");
  expect(l.take(1)).toEqual({ text: "for the first chat and" });
  expect(l.take(2)).toEqual({ text: "for the second" });
});

test("words that weren't taken come back before newer ones", async () => {
  const l = await on();
  now().say("sent in vain");
  const words = l.take(1)!;
  now().say("said meanwhile");
  l.giveBack(1, words);
  expect(l.take(1)).toEqual({ text: "sent in vain said meanwhile" });
});

test("editing and clearing, with undo", async () => {
  const l = await on();
  now().say("um keep this");
  l.edit(1, "keep this");
  now().say("and this");
  expect(saidFor(state(l), 1)).toBe("keep this and this");
  l.clear(1);
  expect(l.has(1)).toBe(false);
  now().say("more");
  l.undo(1);
  expect(l.take(1)).toEqual({ text: "keep this and this more" });
});

test("very long speech keeps its newest words", async () => {
  const l = await on();
  for (let i = 0; i < 40; i++) now().say("word ".repeat(200) + i);
  const { text, shortened } = l.take(1)!;
  expect(text.length).toBeLessThanOrEqual(maxSpoken);
  expect([shortened, text.startsWith("word"), text.endsWith("39")]).toEqual([true, true, true]);
});

test("off lets go of the microphone and still settles the last words", async () => {
  const close = vi.fn();
  const l = await on({ openMeter: () => ({ level: () => 0.5, state: () => "open", openedAt: Date.now, close }) });
  expect(l.level()).toBe(0.5);
  now().say(maybe("and that's wh"));
  l.stop();
  expect(state(l).status).toBe("off");
  expect(close).toHaveBeenCalled();
  now().say("and that's why");
  await tick(100);
  expect(running()).toBe(0);
  expect(l.take(1)).toEqual({ text: "and that's why" });
  await tick(60_000);
  expect(Fake.all).toHaveLength(1);
  // At once, e.g. when the page locks.
  l.start();
  await tick();
  now().say(maybe("quick"));
  l.stop({ now: true });
  await tick(1);
  expect([running(), l.take(1)?.text]).toEqual([0, "quick"]);
});

test("no connection: it waits longer each time, says so, and goes on when it's back", async () => {
  const l = await on();
  now().say("before");
  Fake.refuse = "network";
  now().fail("network");
  expect(state(l)).toMatchObject({ status: "paused", reason: "network" });
  await tick(10 * 60_000);
  const tries = Fake.all.length;
  expect(tries).toBeLessThan(35);
  expect(state(l).status).toBe("paused");
  Fake.refuse = "";
  l.resume();
  await tick(5);
  expect(state(l).status, "not before it has proved to work").toBe("paused");
  await tick(3000);
  expect(state(l).status).toBe("listening");
  now().say("after");
  expect(l.take(1)).toEqual({ text: "before after" });
});

test("a speech service that never answers is given up on", async () => {
  Fake.refuse = "network";
  const l = await on();
  await tick(60_000);
  expect(state(l)).toMatchObject({ status: "off", error: "service" });
});

test("a blocked microphone, a missing one and one that is unplugged", async () => {
  Fake.refuse = "not-allowed";
  expect(state(await on())).toMatchObject({ status: "off", error: "blocked" });
  Fake.refuse = "audio-capture";
  expect(state(await on())).toMatchObject({ status: "off", error: "device" });
  Fake.refuse = "";
  const l = await on();
  now().say("hello");
  Fake.refuse = "audio-capture";
  now().fail("audio-capture");
  expect(state(l)).toMatchObject({ status: "paused", reason: "device" });
  Fake.refuse = "";
  await tick(5000);
  expect(state(l).status).toBe("listening");
});

test("the level gives way when it takes the microphone from recognition", async () => {
  const openMeter = vi.fn(() => ({ level: () => 0.5, state: () => "open" as const, openedAt: () => Date.now(), close: vi.fn() }));
  const l = await on({ openMeter });
  now().fail("audio-capture");
  await tick(5);
  expect(state(l).status).toBe("listening");
  expect(l.level()).toBeNull();
  expect(openMeter).toHaveBeenCalledTimes(1);
});

test("a phone that hides the page pauses it and lets go of the microphone", async () => {
  const l = await on({ phrases: true });
  now().say("first phrase");
  expect(saidFor(state(l), 1)).toBe("first phrase");
  l.away();
  await tick(60_000);
  expect([state(l).status, state(l).reason, running()]).toEqual(["paused", "away", 0]);
  l.resume();
  await tick(5);
  expect(state(l).status).toBe("listening");
  // Some want a tap first. That is still a pause, not an error.
  l.away();
  await tick(5);
  Fake.refuse = "not-allowed";
  l.resume();
  await tick(5);
  expect(state(l)).toMatchObject({ status: "paused", reason: "away" });
  l.resume(true);
  await tick(5);
  expect(state(l)).toMatchObject({ status: "off", error: "blocked" });
  expect(l.take(1)).toEqual({ text: "first phrase" });
});

test("no words for a while suggests checking the microphone, once words come it doesn't", async () => {
  const l = await on();
  await tick(22_000);
  expect(state(l).unheard).toBe(true);
  now().say("hi");
  expect(state(l).unheard).toBe(false);
  await tick(60_000);
  expect(state(l).unheard).toBe(false);
});

test("alreadySaid finds where new words begin", () => {
  const count = (a: string, b: string) => alreadySaid(a.split(" "), b.split(" "));
  expect(count("a b c", "a b c d")).toBe(3);
  expect(count("a b", "a x b c")).toBe(3);
  expect(count("because root 4", "because root four and")).toBe(3);
  expect(count("two", "to be")).toBe(1);
  expect(count("a b c", "a b")).toBe(2);
  expect(count("at the end", "okay so um if there"), "another phrase").toBe(0);
  expect(latest("one two three", 9)).toBe("two three");
  expect(latest("one two three", 7)).toBe("three");
});
