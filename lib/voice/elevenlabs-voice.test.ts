// Reading aloud by ElevenLabs, against a strict script of their protocol.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { elevenService, fakeSocket, HOST, type Script } from "../../tests/support/elevenlabs";
import { elevenSpeaker, speakerWithFallback } from "./elevenlabs-voice";
import { SOUND_RATE, type Sound } from "./sound";
import { type Speaker, type Trouble, VoiceTrouble } from "./types";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] }));
afterEach(() => void vi.useRealTimers());

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
function setUp(script: Script = {}) {
  const service = elevenService(script);
  let end = 0;
  const t = { samples: 0, stops: 0, silenced: false };
  const now = () => (t.silenced ? 0 : Date.now() / 1000);
  const sound: Sound = {
    unlock() {},
    runs: () => !t.silenced,
    now,
    play(samples) {
      t.samples += samples.length;
      const from = Math.max(end, now());
      return (end = from + samples.length / SOUND_RATE);
    },
    whole: (sound) => (end = Math.max(end, now()) + sound.duration),
    stop: () => ((end = 0), void t.stops++),
  };
  /** What was reported must be what it was sent, and each pass once. */
  const reported: Record<string, number> = {};
  const used = (id: string, amount: number) => (expect(reported).not.toHaveProperty(id), void (reported[id] = amount));
  const speaker = elevenSpeaker({ host: HOST, sound, used, pass: async () => ({ ...service.state.pass("speak"), voice: "chosen", spare: "spare" }), Socket: fakeSocket(service) });
  return { state: service.state, speaker, t, reported };
}
/** Whether a promise is settled, and how. */
function watch(said: Promise<boolean>) {
  const seen = { is: "reading" as boolean | string };
  said.then((read) => (seen.is = read), (e) => (seen.is = e.code));
  return seen;
}

test("a reply is one connection, each sentence ends with its sound, and one is asked for ahead", async () => {
  const { state, speaker, t, reported } = setUp();
  speaker.prepare!();
  await wait(1000);
  expect(state, "it is open before there is something to read").toMatchObject({ open: 1, read: [[]] });
  const first = watch(speaker.say("One is no prime."));
  speaker.next!("It has one divisor.");
  speaker.next!("It has one divisor.");
  speaker.next!("Too early.");
  await wait(300);
  expect(first.is).toBe("reading");
  expect(state.read).toEqual([["One is no prime.", "It has one divisor."]]);
  await wait(250);
  expect(first.is).toBe(true);
  const second = watch(speaker.say("It has one divisor."));
  await wait(200);
  expect(second.is).toBe("reading");
  await wait(300);
  expect(second.is).toBe(true);
  expect(t.samples, "no half sample is lost").toBe(((17 + 20) * 20 * 24_000) / 1000);
  speaker.done!();
  expect(state).toMatchObject({ broken: [], open: 0, passes: 1 });
  expect(reported).toEqual({ "id-1": 17 + 20 });
  expect(state.amounts).toEqual(reported);
});

test("stopping is at once, and what comes after is not asked for", async () => {
  const { state, speaker, t, reported } = setUp();
  const said = watch(speaker.say("A long sentence that is stopped."));
  await wait(200);
  speaker.stop();
  await wait(0);
  expect(said.is).toBe(false);
  expect(t.stops).toBe(1);
  speaker.next!("Never read.");
  await wait(1000);
  expect(state).toMatchObject({ broken: [], open: 0, read: [["A long sentence that is stopped."]] });
  const later = watch(speaker.say("Interval [0, 1] and/or <b>."));
  await wait(1000);
  expect(later.is).toBe(true);
  expect(state.read[1], "brackets would be stage directions, slashes sounds").toEqual(["Interval (0, 1) and or  b ."]);
  expect(state.passes).toBe(2);
  speaker.stop();
  expect(reported, "what was sent is paid, also when nobody hears it").toEqual(state.amounts);
  // Stopped before there was a pass: it wasn't used.
  void speaker.say("Never sent.");
  speaker.stop();
  await wait(100);
  expect(reported["id-3"]).toBe(0);
});

test("it says when a sentence can be heard: the first after a moment, the next at once", async () => {
  const { speaker } = setUp();
  const heard: string[] = [];
  const first = speaker.say("One is no prime.", () => heard.push("first"));
  speaker.next!("It has one divisor.");
  await wait(100);
  expect(heard, "it is still being made").toEqual([]);
  await wait(200);
  expect(heard).toEqual(["first"]);
  await vi.waitFor(() => first);
  void speaker.say("It has one divisor.", () => heard.push("second"));
  await wait(50);
  expect(heard).toEqual(["first", "second"]);
  speaker.stop();
  void speaker.say("Never heard.", () => heard.push("third"));
  speaker.stop();
  await wait(1000);
  expect(heard).toEqual(["first", "second"]);
});

test("a model that thinks for long keeps the line, and nobody keeps it for ever", async () => {
  const { state, speaker } = setUp();
  void speaker.say("Hm.");
  await wait(30_000);
  expect(state.open).toBe(1);
  await wait(40_000);
  expect(state).toMatchObject({ broken: [], open: 0 });
});

test("without a word that its sound is complete a sentence ends when no more comes", async () => {
  const { speaker } = setUp({ final: false });
  const said = watch(speaker.say("Short one."));
  await wait(1000);
  expect(said.is).toBe("reading");
  await wait(3000);
  expect(said.is).toBe(true);
});

test("a refusal is tried once more, then it can't read", async () => {
  const { state, speaker, reported } = setUp();
  state.mute.push("rate_limited");
  const said = watch(speaker.say("At last."));
  await wait(1000);
  expect(said.is).toBe(true);
  expect(state.voices, "with the other voice").toEqual(["chosen", "spare"]);
  speaker.done!();
  state.mute.push("quota_exceeded", "quota_exceeded");
  const never = watch(speaker.say("Never."));
  await wait(1000);
  expect(never.is).toBe("down");
  expect(state).toMatchObject({ broken: [], open: 0 });
  expect(state.read).toHaveLength(4);
  expect(reported, "each try").toEqual(state.amounts);
});

test("a connection that breaks off while it reads is replaced once in a reply", async () => {
  const { state, speaker, reported } = setUp({ pace: 40 });
  const heard: string[] = [];
  const read = async (text: string, next?: string) => {
    const said = speaker.say(text);
    if (next) speaker.next!(next);
    const ok = await said;
    if (ok) heard.push(text);
  };
  const all = (async () => {
    await read("The first sentence.", "The second one.");
    await read("The second one.", "The third one.");
    await read("The third one.");
  })();
  await wait(1_200);
  expect(heard).toEqual(["The first sentence."]);
  state.cut();
  await wait(3_000);
  await all;
  expect(heard).toEqual(["The first sentence.", "The second one.", "The third one."]);
  expect(state.read, "from the sentence it was in").toEqual([["The first sentence.", "The second one.", "The third one."], ["The second one.", "The third one."]]);
  expect(state.voices, "still the chosen one").toEqual(["chosen", "chosen"]);
  // A second time in the same reply, and the other voice takes over.
  const last = watch(speaker.say("The fourth one."));
  await wait(400);
  state.cut();
  await wait(100);
  expect(last.is).toBe("down");
  speaker.stop();
  const next = watch(speaker.say("Another reply."));
  await wait(400);
  state.cut();
  await wait(2_000);
  expect(next.is, "each reply has one more try").toBe(true);
  speaker.done!();
  expect(state).toMatchObject({ broken: [], open: 0 });
  expect(reported, "each connection").toEqual(state.amounts);
});

test("where the page may play no sound it doesn't wait for ever", async () => {
  const { state, speaker, t } = setUp();
  t.silenced = true;
  const said = watch(speaker.say("Unheard."));
  await wait(5000);
  expect(said.is).toBe("down");
  expect(state.passes, "another connection wouldn't change that").toBe(1);
});

test("the browser's voice takes over from the sentence that failed, for this conversation", async () => {
  const said: string[] = [];
  let works = true;
  const make = (name: string, ok: () => boolean): Speaker => ({
    unlock() {},
    stop() {},
    async say(text) {
      if (!ok()) throw new VoiceTrouble("down");
      said.push(name + ": " + text);
      return true;
    },
  });
  const switched = vi.fn();
  const speaker = speakerWithFallback(make("service", () => works), make("browser", () => true), switched);
  await speaker.say("One.");
  works = false;
  await speaker.say("Two.");
  works = true;
  await speaker.say("Three.");
  speaker.unlock();
  await speaker.say("Four.");
  expect(said).toEqual(["service: One.", "browser: Two.", "browser: Three.", "service: Four."]);
  expect(switched).toHaveBeenCalledTimes(1);
});

test("a used up limit is not asked again for an hour, and told once", async () => {
  const said: string[] = [];
  const speak = (name: string, trouble?: Trouble): Speaker => ({
    unlock() {},
    stop() {},
    async say(text, sounds) {
      if (trouble) said.push("refused");
      if (trouble) throw new VoiceTrouble(trouble);
      said.push(name + ": " + text);
      sounds?.();
      return true;
    },
  });
  const switched = vi.fn();
  const sounds = vi.fn();
  const speaker = speakerWithFallback(speak("service", "budget"), speak("browser"), switched);
  await speaker.say("One.", sounds);
  expect(sounds, "of the voice that takes over").toHaveBeenCalledTimes(1);
  speaker.unlock();
  await speaker.say("Two.");
  await wait(61 * 60_000);
  speaker.unlock();
  await speaker.say("Three.");
  expect(said).toEqual(["refused", "browser: One.", "browser: Two.", "refused", "browser: Three."]);
  expect(switched.mock.calls).toEqual([["budget"], ["budget"]]);
});
