// Speech to text by ElevenLabs, against a strict script of their protocol.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { elevenService, fakeSocket, HOST } from "../../tests/support/elevenlabs";
import { createDictation, SILENCE_MS } from "./dictation";
import { elevenTranscriber, LONGEST_MS } from "./elevenlabs-speech";
import type { MicOptions } from "./mic";
import { type Trouble, VoiceTrouble } from "./types";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance", "Date"] }));
afterEach(() => void vi.useRealTimers());

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
function setUp(sentences: string[], { turns = false, language = "en-AU", others = [] as string[], opens = 60 } = {}) {
  const service = elevenService({ sentences, opens });
  let refused: Trouble | undefined;
  /** What was reported must be what it was sent, and each pass once. */
  const reported: Record<string, number> = {};
  const at = { chat: "a", terms: undefined as string[] | undefined, others };
  const transcriber = elevenTranscriber({
    host: HOST,
    language,
    others: () => at.others,
    Socket: fakeSocket(service),
    used: (id, seconds) => (expect(reported).not.toHaveProperty(id), void (reported[id] = seconds)),
    chat: () => at.chat,
    pass: async () => {
      if (refused) throw new VoiceTrouble(refused);
      return { ...service.state.pass(), terms: at.terms };
    },
  });
  const t = { words: [] as string[], turns: 0, troubles: [] as Trouble[] };
  const start = () =>
    transcriber.start({
      words: (text) => t.words.push(text),
      trouble: (code) => t.troubles.push(code),
      ...(turns && { turn: () => void t.turns++ }),
    });
  return { state: Object.assign(service.state, { reported }), transcriber, t, at, start, refuse: (code?: Trouble) => (refused = code) };
}
type Utterance = ReturnType<ReturnType<typeof setUp>["start"]>;
async function speak(utterance: Utterance, ms: number, volume = 0.3) {
  for (let i = 0; i < ms; i += 50) {
    utterance.hear(new Float32Array(800).fill(volume));
    await wait(50);
  }
}
function clean(state: ReturnType<typeof setUp>["state"]) {
  expect(state).toMatchObject({ broken: [], open: 0 });
  // Also of connections that broke off, were cancelled or refused.
  expect(Object.keys(state.reported).sort(), "every pass is accounted for").toEqual(Object.keys(state.amounts).sort());
  for (const [id, seconds] of Object.entries(state.amounts)) expect(state.reported[id], id).toBeCloseTo(seconds, 5);
}

test("dictation: words while they are said, all of them at the end, and no turns", async () => {
  const { t, state, start } = setUp(["one two three four"]);
  const utterance = start();
  await speak(utterance, 400);
  await speak(utterance, 5000, 0);
  await speak(utterance, 400);
  expect(t.words).toEqual(["one", "one two", "one two three", "one two three four"]);
  const text = utterance.finish();
  await wait(50);
  expect(await text).toBe("one two three four");
  expect(t).toMatchObject({ turns: 0, troubles: [] });
  expect(state.connections).toHaveLength(1);
  expect(state.connections[0]).toMatchObject({ commit_strategy: "manual", language_code: "en" });
  expect(state.commits).toEqual([1]);
  clean(state);
});

test("a conversation: it says when the person has finished, and the text is there at once", async () => {
  const { t, state, start } = setUp(["it doubles"], { turns: true, language: "tlh" });
  const utterance = start();
  await speak(utterance, 400);
  await speak(utterance, 1800, 0);
  expect(t.turns).toBe(0);
  await speak(utterance, 300, 0);
  expect(t.turns).toBe(1);
  expect(await utterance.finish()).toBe("it doubles");
  expect(state.commits, "nothing more is asked").toEqual([0]);
  expect(state.connections[0], "a language it doesn't list is left to it").not.toHaveProperty("language_code");
  clean(state);
});

test("a conversation: they go on after it was sure, and both parts count", async () => {
  const { t, state, start } = setUp(["one two three four"], { turns: true });
  const utterance = start();
  await speak(utterance, 400);
  await speak(utterance, 2200, 0);
  await speak(utterance, 400);
  expect(t.words.at(-1)).toBe("one two three four");
  const text = utterance.finish();
  await wait(50);
  expect(await text).toBe("one two three four");
  clean(state);
});

test("long dictation is divided at pauses, and a cut later repeats only the last part", async () => {
  const { t, state, start } = setUp([Array.from({ length: 120 }, (_, i) => "w" + i).join(" "), "end"]);
  const utterance = start();
  await speak(utterance, 21_000);
  await speak(utterance, 300, 0);
  await speak(utterance, 1000);
  expect(state.commits).toEqual([1]);
  expect(t.words.at(-1)!.split(" ")).toHaveLength(110);
  state.cutAfter = 111;
  await speak(utterance, 400);
  const text = utterance.finish();
  await wait(200);
  expect((await text).split(" ").slice(-2)).toEqual(["w104", "end"]);
  expect(state.seconds[1]).toBeLessThan(2.5);
  expect(t.troubles).toEqual([]);
  clean(state);
});

test("finishing before it has opened loses nothing", async () => {
  const { state, start } = setUp(["yes"]);
  const utterance = start();
  for (let i = 0; i < 4; i++) utterance.hear(new Float32Array(800).fill(0.3));
  const text = utterance.finish();
  await wait(200);
  expect(await text).toBe("yes");
  clean(state);
});

test("cancelling closes it at any moment", async () => {
  const { state, start } = setUp(["one two", "one two"]);
  const early = start();
  await wait(10);
  early.cancel();
  await wait(100);
  expect(state.open).toBe(0);
  const later = start();
  await speak(later, 400);
  later.cancel();
  later.hear(new Float32Array(800));
  await wait(1000);
  expect(state.connections).toHaveLength(2);
  clean(state);
});

test("a cut connection goes on with a new pass and hears the segment again", async () => {
  const { t, state, start } = setUp(["one two three four", "one two three four"]);
  state.cutAfter = 2;
  const utterance = start();
  await speak(utterance, 800);
  const text = utterance.finish();
  await wait(100);
  expect(await text).toBe("one two three four");
  expect(state.passes).toBe(2);
  expect(t.troubles).toEqual([]);
  clean(state);
});

test("without a network it says so, and the sound waits for another try", async () => {
  const { t, state, start, refuse } = setUp(["one two"]);
  refuse("service");
  const utterance = start();
  await speak(utterance, 400);
  expect(t.troubles).toEqual(["service"]);
  const failed = utterance.finish().catch((e) => e);
  await wait(100);
  expect(await failed).toMatchObject({ code: "service" });
  refuse();
  const text = utterance.finish();
  await wait(200);
  expect(await text).toBe("one two");
  clean(state);
});

test("a rush passes; a used-up quota doesn't, and nor does the daily limit", async () => {
  const busy = setUp(["never", "one two"]);
  busy.state.refuse.push("rate_limited");
  const utterance = busy.start();
  await speak(utterance, 400);
  await wait(10_000);
  expect(busy.t).toMatchObject({ words: ["one two"], troubles: [] });
  utterance.cancel();
  clean(busy.state);

  const broke = setUp([]);
  broke.state.refuse.push(...Array(9).fill("quota_exceeded"));
  const unheard = broke.start();
  await speak(unheard, 400);
  await wait(60_000);
  expect(broke.t.troubles).toEqual(["down"]);
  expect(broke.state.connections, "it isn't asked again").toHaveLength(1);
  await expect(unheard.finish()).rejects.toMatchObject({ code: "down" });
  expect(broke.state.connections).toHaveLength(1);
  clean(broke.state);

  const limit = setUp([]);
  limit.refuse("limit");
  limit.start();
  await wait(1000);
  expect(limit.t.troubles).toEqual(["limit"]);
  expect(limit.state.connections).toEqual([]);
});

test("a pass made ahead is used once, and not when it is old", async () => {
  const { transcriber, state, start } = setUp(["one", "two", "three"]);
  transcriber.prepare!();
  transcriber.prepare!();
  await wait(10);
  expect(state.passes).toBe(1);
  start().cancel();
  start().cancel();
  await wait(100);
  expect(state.passes).toBe(2);
  transcriber.prepare!();
  await wait(15 * 60_000);
  const utterance = start();
  await wait(100);
  expect(state.passes).toBe(4);
  utterance.cancel();
  clean(state);
});

/** Dictation, with a microphone that is only numbers. */
function dictate(sentences: string[]) {
  const { transcriber, state } = setUp(sentences);
  const ends: any[] = [];
  const words: string[] = [];
  let heard!: MicOptions["heard"];
  createDictation(
    { transcriber, shares: true, openMic: async (o) => ((heard = o.heard), { level: () => 0, mute() {}, close() {} }) },
    { phase() {}, words: (text) => words.push(text), over: (end) => ends.push(end) },
  );
  async function record(ms: number, volume = 0.3) {
    await wait(10);
    for (let i = 0; i < ms / 50 && !ends.length; i++) {
      heard!(new Float32Array(800).fill(volume), 0);
      await wait(50);
    }
    await wait(400);
  }
  return { state, ends, words, record };
}

const said = ["one", "two"].map((text) => ({ text, at: expect.any(Number) }));

test("dictation that loses its service writes down the words it had", async () => {
  const { state, ends, record } = dictate(["one two three", "", ""]);
  state.cutAfter = 2;
  state.refuse.push("", "quota_exceeded");
  await record(1500);
  expect(ends).toEqual([{ text: "one two", said, trouble: "down" }]);
  clean(state);
});

test("it never stays open: neither after a long time nor in silence", async () => {
  const long = setUp(["one"]);
  const utterance = long.start();
  await wait(LONGEST_MS + 100);
  expect(long.t.troubles).toEqual(["long"]);
  utterance.cancel();
  clean(long.state);

  const { state, ends, words, record } = dictate(["one two"]);
  await record(400);
  await record(SILENCE_MS + 1000, 0);
  expect(words).toEqual(["one", "one two"]);
  expect(ends).toEqual([{ text: "one two", said, trouble: "silence" }]);
  clean(state);
});

test("the terms of the chat go with the connection, never in its address, and only for that chat", async () => {
  const { at, state, transcriber, start } = setUp(["one", "one", "one"]);
  at.terms = ["eigenvector", "Krebs cycle"];
  const first = start();
  await speak(first, 300);
  first.cancel();
  expect(state.terms).toEqual([["eigenvector", "Krebs cycle"]]);
  expect(JSON.stringify(state.connections)).not.toMatch(/eigen|Krebs/);
  // A pass made ahead in another chat still opens a connection.
  transcriber.prepare!();
  await wait(10);
  at.chat = "b";
  const second = start();
  await speak(second, 300);
  second.cancel();
  expect(state.terms[1]).toEqual([]);
  expect(state.passes).toBe(2);
  clean(state);
});

test("a list it refuses costs nothing but the list, and not even a connection that ends for it", async () => {
  for (const dislikes of ["reject", "end"] as const) {
    const { at, state, t, start } = setUp(["one two", "one two"]);
    at.terms = ["bad"];
    state.dislikes = dislikes;
    const utterance = start();
    await speak(utterance, 400);
    const text = utterance.finish();
    await wait(200);
    expect(await text).toBe("one two");
    expect(t.troubles).toEqual([]);
    expect(state.terms).toEqual(dislikes === "end" ? [["bad"], []] : [["bad"]]);
    clean(state);
  }
});

test("in a language lesson it is told to expect that language beside the browser's, once for each", async () => {
  const told = async (language: string, others: string[], turns = false) => {
    const { state, start } = setUp(["one"], { language, others, turns });
    start().cancel();
    const utterance = start();
    await wait(200);
    utterance.cancel();
    expect(state.broken).toEqual([]);
    return { first: state.connections.at(-1)!.language_code, others: state.others.at(-1) };
  };
  expect(await told("en-US", ["vi"])).toEqual({ first: "en", others: ["vi"] });
  expect(await told("en-US", ["vi", "fr", "vi"], true)).toEqual({ first: "en", others: ["vi", "fr"] });
  expect(await told("en-US", []), "any other chat is heard as before").toEqual({ first: "en", others: [] });
  expect(await told("vi-VN", ["vi", "nb", "fil"]), "in its own codes, and only what it lists").toEqual({ first: "vi", others: ["no"] });
  expect(await told("fil", ["vi"]), "without a first language there is no second").toEqual({ first: undefined, others: [] });
});

test("the languages are those of the moment it connects", async () => {
  const { state, at, start } = setUp(["one two", "three"], { turns: true });
  const first = start();
  await speak(first, 400);
  first.cancel();
  at.others = ["vi"];
  const second = start();
  await speak(second, 200);
  second.cancel();
  expect(state.others).toEqual([[], ["vi"]]);
  clean(state);
});

test("when it doesn't take further languages it is asked once more without, and for good", async () => {
  for (const single of ["closes", "says", "later"] as const) {
    const { at, state, t, start } = setUp(["one two", "one two", "three"], { others: ["vi"] });
    if (single === "later") at.terms = ["Krebs cycle"];
    state.single = single;
    const utterance = start();
    await speak(utterance, 400);
    const text = utterance.finish();
    await wait(400);
    expect(await text, single).toBe(single === "later" ? "three" : "one two");
    expect(t.troubles, single).toEqual([]);
    // What it complains about after it has begun may be the terms as well.
    expect(state.others, single).toEqual(single === "later" ? [["vi"], ["vi"], []] : [["vi"], []]);
    const next = start();
    await wait(200);
    next.cancel();
    expect(state.others.at(-1), "also the next time").toEqual([]);
    clean(state);
  }
});

test("a bad connection isn't taken for a refusal of the languages", async () => {
  const { state, t, start } = setUp(["", "", "one two"], { others: ["vi"] });
  // Neither with them nor without.
  state.single = "closes";
  state.refuse.push("", "error");
  const lost = start();
  await wait(400);
  expect(state.others).toEqual([["vi"], []]);
  expect(t.troubles).toEqual(["down"]);
  lost.cancel();
  state.single = undefined;
  const utterance = start();
  await speak(utterance, 400);
  const text = utterance.finish();
  await wait(200);
  expect(await text).toBe("one two");
  expect(state.others.at(-1), "it is told of them again").toEqual(["vi"]);
  clean(state);
});

test("words come with the clock of when they were said, also those of a second connection", async () => {
  for (const timesOnly of [false, true]) {
    const { t, state, start } = setUp(["this side here", "is longer"], { turns: true });
    state.timesOnly = timesOnly;
    const begun = Date.now();
    const utterance = start();
    await speak(utterance, 1000, 0);
    await speak(utterance, 600);
    await speak(utterance, 2100, 0);
    expect(t.turns, "said twice, it is still one end").toBe(1);
    state.cutAfter = 1;
    // It breaks off, and what isn't text yet goes again.
    await speak(utterance, 400);
    await speak(utterance, 2500, 0);
    const text = await utterance.finish();
    const said = utterance.when!();
    expect(said.slice(0, 3).map((w) => w.text)).toEqual(["this", "side", "here"]);
    said.slice(0, 3).forEach((w, i) => expect(Math.abs(w.at - begun - 1000 - i * 200), w.text).toBeLessThan(120));
    expect(text).toBe("this side here is longer");
    expect(said).toHaveLength(5);
    expect(Math.abs(said[3].at - begun - 3700)).toBeLessThan(200);
    clean(state);
  }
});
