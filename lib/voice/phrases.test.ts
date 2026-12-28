// A reply that two voices read: the real reading and the real usual voice, against
// the scripted service, with a clock that tells when each sound begins and ends.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { elevenService, fakeSocket, HOST, type Script } from "../../tests/support/elevenlabs";
import { createKept } from "./again";
import { sayReply } from "./aloud";
import { elevenSpeaker, speakerWithFallback } from "./elevenlabs-voice";
import { LATE_MS, speakerWithPhrases } from "./phrases";
import { createReading } from "./reading";
import { SOUND_RATE, type Sound, voiceIn } from "./sound";
import { type Speaker, VoiceTrouble } from "./types";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] }));
afterEach(() => void vi.useRealTimers());
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** `makes`: how long a phrase takes to be made (ms). `fails`: those that can't be. */
function setUp({ makes = 400, fails = [] as string[], held = false, ...script }: Script & { makes?: number; fails?: string[]; held?: boolean } = {}) {
  const service = elevenService({ pace: 40, ...script });
  const began = Date.now();
  const now = () => (held ? 0 : (Date.now() - began) / 1000);
  let end = 0;
  /** What is heard, one after the other. `who`: the phrase, or the usual voice. */
  const heard: { who: string; from: number; to: number }[] = [];
  const add = (who: string, seconds: number, lead: number) => {
    const from = end > now() ? end : now() + lead;
    end = from + seconds;
    const last = heard.at(-1);
    if (who === "usual" && last?.who === who && last.to === from) last.to = end;
    else heard.push({ who, from, to: end });
    return end;
  };
  const sound: Sound = {
    unlock() {},
    runs: () => !held,
    now,
    play: (samples, ready) => add("usual", samples.length / SOUND_RATE, ready ? 0.02 : 0.12),
    whole: (buffer) => add((buffer as unknown as { text: string }).text, buffer.duration, 0.02),
    stop() {
      for (const one of heard) one.to = Math.min(one.to, now());
      end = 0;
    },
  };
  /** The phrases that were asked for, and when. */
  const asked: { text: string; at: number }[] = [];
  const kept = new Map<string, Promise<AudioBuffer>>();
  const spoken = ({ lang, text }: { lang: string; text: string }) => {
    const key = lang + ": " + text;
    if (!kept.has(key)) {
      asked.push({ text: key, at: now() });
      kept.set(key, new Promise((resolve, reject) => setTimeout(() => (fails.includes(text) ? reject(Error("429")) : resolve({ text: key, duration: 0.6 } as unknown as AudioBuffer)), makes)));
    }
    return kept.get(key)!;
  };
  const again = createKept();
  const usual = elevenSpeaker({ host: HOST, sound, used: () => {}, made: again.put, pass: async () => ({ ...service.state.pass("speak"), voice: "chosen", spare: "spare" }), Socket: fakeSocket(service) });
  const speaker = speakerWithPhrases(usual, sound, spoken, again);
  const over: boolean[] = [];
  const read = (text: string, by: Speaker = speaker) =>
    createReading({ speaker: by, sayMaths: async () => null }, sayReply({ text, shown: [], failed: false }), { sounds: () => {}, over: (failed) => void over.push(failed) });
  return { state: service.state, speaker, read, heard, asked, over, again, now };
}
type Heard = ReturnType<typeof setUp>["heard"];
const order = (heard: Heard) => heard.map(({ who }) => who).filter((who, i, all) => who !== "usual" || who !== all[i - 1]);
/** The silence before each sound but the first (ms). */
const gaps = (heard: Heard) => heard.slice(1).map(({ from }, i) => Math.round((from - heard[i].to) * 1000));

const two = 'The word [xin chào](say:vi "hello") means hello. And [tạm biệt](say:vi "goodbye") is goodbye.';

test("each language in its own voice, in order and without a hole", async () => {
  const { state, read, heard, asked, over } = setUp();
  read(two);
  await wait(0);
  expect(asked, "asked for at once, not when their turn comes").toEqual([{ text: "vi: xin chào", at: 0 }, { text: "vi: tạm biệt", at: 0 }]);
  await wait(10_000);
  expect(order(heard)).toEqual(["usual", "vi: xin chào", "usual", "vi: tạm biệt", "usual"]);
  expect(state.read, "the usual voice never gets a phrase").toEqual([["The word", "means hello.", "And", "is goodbye."]]);
  const silence = gaps(heard);
  // It waits here for the end of what the usual voice says, and looks for that every 40 ms.
  for (const i of [0, 2]) expect(silence[i], "before a phrase").toBeLessThanOrEqual(80);
  for (const i of [1, 3]) expect(silence[i], "after one").toBe(0);
  expect(over).toEqual([false]);
  expect(state).toMatchObject({ broken: [], open: 0, passes: 1 });
});

test("a reply that begins with a few words before a phrase begins later, and has no hole", async () => {
  const { read, heard } = setUp({ makes: 1_000 });
  read(two);
  await wait(10_000);
  expect(heard[0].from, "it takes 0.3 s in any case").toBeLessThan(1.4);
  expect(Math.max(...gaps(heard))).toBeLessThanOrEqual(80);
  // With more words before it there is time enough while they are said.
  const long = setUp({ makes: 1_000 });
  long.read('To anyone at all, whatever the time of day, you say [xin chào](say:vi "hello").');
  await wait(10_000);
  expect(long.heard[0].from).toBeLessThan(0.4);
  expect(gaps(long.heard)[0]).toBeLessThanOrEqual(80);
});

test("a phrase that is first, last, alone or next to another", async () => {
  const { state, read, heard } = setUp({ makes: 300 });
  read('[Xin chào](say:vi "hello"), [chào anh](say:vi "hi") or [chào chị](say:vi "hi").\n\n[Tạm biệt](say:vi "bye")');
  await wait(10_000);
  expect(order(heard)).toEqual(["vi: Xin chào", "vi: chào anh", "usual", "vi: chào chị", "vi: Tạm biệt"]);
  for (const silence of gaps(heard)) expect(silence).toBeLessThanOrEqual(80);
  expect(state).toMatchObject({ broken: [], read: [["or"]] });
});

test("three are asked for ahead, not all of a long list, and each once", async () => {
  const { read, asked, heard } = setUp({ makes: 300 });
  const reading = read(["một", "hai", "ba", "bốn", "năm", "một"].map((word, i) => `${i + 1}. [${word}](say:vi "a number")`).join("\n"));
  await wait(0);
  expect(asked).toHaveLength(3);
  while (heard.at(-1)?.who !== "vi: một") await wait(50);
  expect(asked.map((a) => a.text)).toEqual(["vi: một", "vi: hai", "vi: ba", "vi: bốn"]);
  reading.stop();
  await wait(5_000);
  expect(asked, "nothing more once it is stopped").toHaveLength(4);
  const all = setUp({ makes: 300 });
  all.read('[một](say:vi "one"), [một](say:vi "one"), [một](say:vi "one")');
  await wait(5_000);
  expect([all.asked.length, all.heard.length]).toEqual([1, 3]);
});

test("without a sound the usual voice reads the words, and nothing is left out", async () => {
  // It is known before its turn, so there is no hole either.
  const { state, read, heard, over } = setUp({ makes: 100, fails: ["xin chào"] });
  read(two);
  await wait(10_000);
  expect(state.read).toEqual([["The word", "xin chào", "means hello.", "And", "is goodbye."]]);
  expect(order(heard)).toEqual(["usual", "vi: tạm biệt", "usual"]);
  expect(over).toEqual([false]);
});

test("one that takes too long isn't waited for, and what follows it stays behind it", async () => {
  const { state, read, heard } = setUp({ makes: 60_000 });
  read('Say [xin chào](say:vi "hello") twice.');
  await wait(10_000);
  expect(state.read).toEqual([["Say", "xin chào", "twice."]]);
  expect(Math.max(...gaps(heard))).toBeGreaterThan(LATE_MS - 100);
  expect(Math.max(...gaps(heard))).toBeLessThan(LATE_MS + 600);
  // It comes within that time: then what follows was held back for it.
  const late = setUp({ makes: 2_400 });
  late.read('Say [xin chào](say:vi "hello") twice.');
  await wait(10_000);
  expect(order(late.heard)).toEqual(["usual", "vi: xin chào", "usual"]);
  expect(late.state.read).toEqual([["Say", "twice."]]);
});

test("stopped in the middle of a phrase it is quiet at once, and begins with the phrase again", async () => {
  const { state, speaker, heard } = setUp({ makes: 100 });
  const read = vi.fn();
  void speaker.say("xin chào", undefined, "vi").then(read);
  speaker.next!("means hello.");
  await wait(400);
  expect(heard).toMatchObject([{ who: "vi: xin chào" }, { who: "usual" }]);
  speaker.stop();
  await wait(0);
  expect(read).toHaveBeenCalledWith(false);
  expect(Math.max(...heard.map((h) => h.to)), "both voices").toBeLessThanOrEqual(0.4);
  expect(state.open).toBe(0);
  heard.length = 0;
  void speaker.say("xin chào", undefined, "vi").then(read);
  await wait(50);
  expect(order(heard)).toEqual(["vi: xin chào"]);
  await wait(1_000);
  expect(read).toHaveBeenLastCalledWith(true);
  // Also while it is still on its way.
  const slow = setUp({ makes: 2_000 });
  const never = vi.fn();
  void slow.speaker.say("xin chào", undefined, "vi").then(never);
  slow.speaker.next!("means hello.");
  slow.speaker.stop();
  await wait(5_000);
  expect(never).toHaveBeenCalledWith(false);
  expect([slow.heard, slow.state.read]).toEqual([[], []]);
  const early = setUp({ makes: 2_000 });
  const reading = early.read(two);
  await wait(500);
  reading.stop();
  await wait(5_000);
  expect([early.heard, early.state.read.flat(), early.over], "before the first word too").toEqual([[], [], [false]]);
});

test("heard again, a reply begins at once, and nothing is asked for", async () => {
  const { state, read, heard, asked, over, now, again } = setUp();
  read(two);
  await wait(10_000);
  const first = heard.splice(0);
  const seconds = (heard: Heard) => heard.reduce((sum, { from, to }) => sum + to - from, 0);
  const pressed = now();
  read(two);
  await wait(10_000);
  expect(heard[0].from - pressed).toBeLessThan(0.05);
  expect(order(heard)).toEqual(order(first));
  expect(seconds(heard), "all of it").toBeCloseTo(seconds(first), 3);
  expect(Math.max(...gaps(heard))).toBeLessThanOrEqual(80);
  expect([state.passes, state.read.length, asked.length, over]).toEqual([1, 1, 2, [false, false]]);
  // In another voice it is another sound.
  again.clear();
  read(two);
  await wait(10_000);
  expect(state.read).toEqual([state.read[0], state.read[0]]);
});

test("of a reply that was stopped, the rest is made when it is heard again", async () => {
  const { state, read, heard } = setUp();
  const text = "The first sentence. The second one. The third one. The fourth one.";
  const reading = read(text);
  while ((state.read[0] ?? []).length < 3) await wait(50);
  await wait(200);
  reading.stop();
  heard.length = 0;
  read(text);
  await wait(10_000);
  expect(state.read).toEqual([["The first sentence.", "The second one.", "The third one."], ["The fourth one."]]);
  expect(heard.reduce((sum, { from, to }) => sum + to - from, 0), "and all of it is heard, each with the space after it").toBeCloseTo((text.length + 1) * 0.04, 3);
  // Only the last one is kept.
  read("Something else.");
  await wait(3_000);
  read(text);
  await wait(10_000);
  expect(state.read.slice(2)).toEqual([["Something else."], ["The first sentence.", "The second one.", "The third one.", "The fourth one."]]);
  expect(state).toMatchObject({ broken: [], open: 0 });
});

test("when the usual voice can't read any more, the one that takes over reads the phrases too", async () => {
  const { state, speaker, read, heard, over } = setUp();
  state.mute.push("quota_exceeded", "quota_exceeded", "quota_exceeded");
  const said: string[] = [];
  const browser: Speaker = { unlock() {}, stop() {}, say: async (text, _, lang) => (said.push((lang ? lang + ": " : "") + text), true) };
  const switched = vi.fn();
  read(two, speakerWithFallback(speaker, browser, switched));
  await wait(10_000);
  expect(said).toEqual(["The word", "vi: xin chào", "means hello.", "And", "vi: tạm biệt", "is goodbye."]);
  expect(switched).toHaveBeenCalledTimes(1);
  expect([heard, over]).toEqual([[], [false]]);
});

test("a browser that holds the sound back doesn't hold up the reading", async () => {
  const { speaker } = setUp({ held: true, makes: 100 });
  const said = speaker.say("xin chào", undefined, "vi");
  const failed = expect(said).rejects.toEqual(new VoiceTrouble("down"));
  await wait(3_000);
  await failed;
});

test("the silence around a phrase is cut off, but none of its soft sounds, and its loudness is known", () => {
  const rate = 44_100;
  const part = (seconds: number, volume: number) => Array.from({ length: Math.round(seconds * rate) }, (_, i) => volume * Math.sin(i / 20));
  const { from, to, power } = voiceIn(Float32Array.from([...part(0.3, 0.0001), ...part(0.1, 0.01), ...part(0.5, 0.4), ...part(0.1, 0.01), ...part(0.4, 0)]), rate);
  expect(from).toBeCloseTo(0.27, 1);
  expect(to).toBeCloseTo(1.06, 1);
  expect(Math.sqrt(power * 2), "of the vowels, not of the whole").toBeCloseTo(0.4, 1);
  expect(voiceIn(new Float32Array(rate / 2), rate)).toEqual({ from: 0, to: 0.5, power: 0 });
});
