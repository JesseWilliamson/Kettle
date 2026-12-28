// Reading aloud with the browser's voices: which one says what.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { browserSpeaker } from "./browser-voice";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => void vi.useRealTimers());

const voice = (name: string, lang: string) => ({ name, lang, localService: true, default: false });
function setUp(voices: () => ReturnType<typeof voice>[]) {
  const said: string[] = [];
  class Utterance {
    voice?: { name: string };
    lang = "";
    onstart?: () => void;
    onend?: () => void;
    constructor(readonly text: string) {}
  }
  const synth = {
    getVoices: voices,
    cancel() {},
    speak(u: Utterance) {
      said.push(`${u.voice?.name ?? "any"} (${u.lang}): ${u.text}`);
      queueMicrotask(() => (u.onstart?.(), u.onend?.()));
    },
  };
  return { said, speaker: browserSpeaker(synth as unknown as SpeechSynthesis, Utterance as unknown as typeof SpeechSynthesisUtterance, "en-GB") };
}

test("a phrase is said by the best voice of its language, and by the usual one where there is none", async () => {
  const { said, speaker } = setUp(() => [voice("Daniel", "en-GB"), voice("Linh compact", "vi-VN"), voice("Linh Premium", "vi_VN")]);
  await speaker.say("The word");
  await speaker.say("xin chào", undefined, "vi");
  await speaker.say("means hello.");
  await speaker.say("bonjour", undefined, "fr");
  expect(said).toEqual(["Daniel (en-GB): The word", "Linh Premium (vi_VN): xin chào", "Daniel (en-GB): means hello.", "Daniel (en-GB): bonjour"]);
});

test("the first sentence has its voice too, though browsers list theirs only a moment after they are asked", async () => {
  let listed: ReturnType<typeof voice>[] = [];
  const { said, speaker } = setUp(() => (setTimeout(() => (listed = [voice("Daniel", "en-GB")]), 30), listed));
  await vi.advanceTimersByTimeAsync(100);
  await speaker.say("One.");
  expect(said).toEqual(["Daniel (en-GB): One."]);
});

test("without any voice it still says which language that is", async () => {
  const { said, speaker } = setUp(() => []);
  await speaker.say("The word");
  await speaker.say("xin chào", undefined, "vi");
  expect(said).toEqual(["any (en-GB): The word", "any (vi): xin chào"]);
});
