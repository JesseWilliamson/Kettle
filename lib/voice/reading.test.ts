// One reply read because somebody asked for it, by a speaker that takes a second
// for each sentence and a moment before the first.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type Sentence, sayReply } from "./aloud";
import { WAIT_MS } from "./phrasing";
import { createReading } from "./reading";
import { VoiceTrouble } from "./types";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }));
afterEach(() => void vi.useRealTimers());
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

function setUp(sentences: Sentence[], { phrased = null as string | null, phrasing = 400, mute = false } = {}) {
  /** What the speaker was told, in order. */
  const told: string[] = [];
  const asked: string[] = [];
  const seen = { sounds: 0, over: [] as boolean[] };
  /** The languages of what is still to be read, each time the speaker is told. */
  const soon: string[] = [];
  let stopNow: (() => void) | undefined;
  const reading = createReading(
    {
      speaker: {
        unlock() {},
        prepare: () => void told.push("ready"),
        next: (text, lang) => void told.push("next: " + (lang ? lang + ": " : "") + text),
        soon: (pieces) => void soon.push(pieces.map((p) => p.lang ?? "-").join(" ")),
        done: () => void told.push("done"),
        stop: () => (told.push("stop"), stopNow?.()),
        say(text, sounds, lang) {
          told.push((lang ? lang + ": " : "") + text);
          if (mute) return Promise.reject(new VoiceTrouble("mute"));
          return new Promise((resolve) => {
            const timers = [setTimeout(() => sounds?.(), 300), setTimeout(() => resolve(true), 1_000)];
            stopNow = () => (timers.forEach(clearTimeout), resolve(false));
          });
        },
      },
      sayMaths: (maths) => (asked.push(maths), new Promise((resolve) => setTimeout(() => resolve(phrased), phrasing))),
    },
    sentences,
    { sounds: () => void seen.sounds++, over: (failed) => void seen.over.push(failed) },
  );
  return { reading, told, asked, seen, soon, stopVoice: () => stopNow?.() };
}
const said = (...all: string[]): Sentence[] => all.map((said) => ({ said }));

test("from the first sentence, at once, to the last, with one ahead", async () => {
  const { told, seen } = setUp(said("One.", "Two.", "Three."));
  expect(told).toEqual(["ready", "One.", "next: Two."]);
  expect(seen.sounds, "the voice takes a moment").toBe(0);
  await wait(400);
  expect(seen.sounds).toBe(1);
  await wait(700);
  expect(told.slice(3)).toEqual(["Two.", "next: Three."]);
  await wait(2_000);
  expect(told.slice(5)).toEqual(["Three.", "done"]);
  expect(seen.over).toEqual([false]);
});

test("a phrase goes to the voice with its language, and is known to it from the start", async () => {
  const { told, soon } = setUp(sayReply({ text: 'Say [xin chào](say:vi "hello") twice.', shown: [], failed: false }));
  expect(soon[0]).toBe("- vi -");
  await wait(5_000);
  expect(told).toEqual(["ready", "Say", "next: vi: xin chào", "vi: xin chào", "next: twice.", "twice.", "done"]);
  expect(soon.at(-1)).toBe("");
});

test("stopping is at once, and nothing after it is asked for", async () => {
  const { reading, told, seen } = setUp(said("One.", "Two.", "Three."));
  await wait(500);
  reading.stop();
  expect(told.at(-1)).toBe("stop");
  expect(seen.over).toEqual([false]);
  reading.stop();
  await wait(5_000);
  expect(told).toEqual(["ready", "One.", "next: Two.", "stop"]);
  expect(seen).toEqual({ sounds: 1, over: [false] });
});

test("it ends when something else stops the voice, and says when the voice can't read", async () => {
  const cut = setUp(said("One.", "Two."));
  await wait(500);
  cut.stopVoice();
  await wait(5_000);
  expect(cut.told).toEqual(["ready", "One.", "next: Two."]);
  expect(cut.seen.over).toEqual([false]);
  const mute = setUp(said("One.", "Two."), { mute: true });
  await wait(5_000);
  expect(mute.told).toEqual(["ready", "One.", "next: Two."]);
  expect(mute.seen.over).toEqual([true]);
});

test("maths gets better words while the sentence before it is read, up to three ahead", async () => {
  const sentences = sayReply({ text: "Look at this. So $x^2 = 4$. Then $2x = 4$. And $3x = 6$. Last, $4x = 8$.", shown: [], failed: false });
  const { told, asked } = setUp(sentences, { phrased: "In better words." });
  expect(asked).toEqual(["So $x^2 = 4$.", "Then $2x = 4$.", "And $3x = 6$."]);
  expect(told, "the next one isn't sent before its words are there").toEqual(["ready", "Look at this."]);
  await wait(500);
  expect(told.at(-1)).toBe("next: In better words.");
  await wait(5_000);
  expect(asked).toHaveLength(4);
  expect(told.filter((t) => !/:|ready/.test(t))).toEqual(["Look at this.", ...Array(4).fill("In better words."), "done"]);
});

test("a first sentence with maths waits for its words for a moment, then the rules' are read", async () => {
  const { told } = setUp(sayReply({ text: "So $x^2 = 4$.", shown: [], failed: false }), { phrasing: 60_000 });
  expect(told, "the voice gets ready meanwhile").toEqual(["ready"]);
  await wait(WAIT_MS + 50);
  expect(told).toEqual(["ready", "So x squared equals four."]);
});
