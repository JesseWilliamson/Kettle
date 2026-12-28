// Phrases to say, readings of them as Pronunciada gives them, and a chat that
// asks for one. The ear is scripted: it gives these readings and judges nothing.
import { expect } from "@playwright/test";
import type { Reading, SpokenWord } from "../../lib/schema/speech";
import { elevenService } from "./elevenlabs";
import { iso, seed, server } from "./account";
import type { Opened, OpenOptions } from "./app";
import { ask } from "./questions";
import { talk } from "./speech";

type Sounds = [ipa: string, prob: number][];
/** Words one after the other from `at`, each sound `pace` seconds. */
function reading(judge: string, prob: number, words: [text: string, prob: number, sounds: Sounds][], { at = 0.45, pace = 0.07, more = {} as Partial<Reading> } = {}): Reading {
  const said = words.map(([text, prob, sounds]): SpokenWord => {
    const start = at;
    const parts = sounds.map(([ipa, prob]) => ({ ipa, prob, start: at, end: (at = Math.round((at + pace) * 100) / 100) }));
    const word = { text, prob, start, end: at, sounds: parts };
    at = Math.round((at + pace) * 100) / 100;
    return word;
  });
  return { prob, seconds: Math.round((at + 1.2) * 100) / 100, words: said, judge: "pronunciada 1.6.0 · " + judge, ...more };
}

export const greeting = { lang: "vi", text: "Xin chào anh", meaning: "Hello, to a man a little older than you" };
/** "chào" isn't clear. */
export const greeted = reading("vi", 0.62, [
  ["Xin", 0.84, [["s", 0.91], ["i", 0.88], ["n", 0.79]]],
  ["chào", 0.41, [["tɕ", 0.38], ["aː", 0.83], ["w", 0.66]]],
  ["anh", 0.77, [["a", 0.81], ["ɲ", 0.72]]],
]);
export const greetedWell = reading("vi", 0.81, [
  ["Xin", 0.88, [["s", 0.92], ["i", 0.9], ["n", 0.84]]],
  ["chào", 0.72, [["tɕ", 0.68], ["aː", 0.86], ["w", 0.74]]],
  ["anh", 0.79, [["a", 0.83], ["ɲ", 0.75]]],
]);
/** Pronunciada takes the recording for something else, and lowers everything. */
export const mismatched: Reading = { ...greeted, prob: 0.02, words: greeted.words.map((w) => ({ ...w, prob: 0.03 })), warnings: ["the recording does not seem to be a reading of this text"] };
export const bonjour = { lang: "fr", text: "Bonjour, comment allez-vous ?", meaning: "Hello, how are you?" };
export const bonjourSaid = reading("fr", 0.52, [
  ["Bonjour", 0.21, [["b", 0.99], ["ɔ̃", 0.29], ["ʒ", 0.96], ["u", 0.94], ["ʁ", 0.58]]],
  ["comment", 0.69, [["k", 0.95], ["ɔ", 0.81], ["m", 0.9], ["ɑ̃", 0.62]]],
  ["allez-vous", 0.32, [["a", 0.88], ["l", 0.91], ["e", 0.44], ["v", 0.72], ["u", 0.35]]],
]);
export const oneWord = { lang: "vi", text: "nghiêng", meaning: "leaning, tilted" };
export const oneWordSaid = reading("vi", 0.58, [["nghiêng", 0.58, [["ŋ", 0.61], ["iə", 0.7], ["ŋ", 0.55]]]]);
export const longPhrase = {
  lang: "vi",
  text: "Hôm nay trời đẹp quá nên chúng mình đi uống cà phê ở gần Hồ Gươm nhé",
  meaning: "The weather is so lovely today, let’s go for a coffee near Hoàn Kiếm Lake",
};
export const longSaid = reading(
  "vi",
  0.47,
  longPhrase.text.split(" ").map((w, i): [string, number, Sounds] => {
    const prob = [0.8, 0.9, 0.44, 0.71, 0.83, 0.9, 0.76, 0.88, 0.91, 0.36, 0.82, 0.87, 0.66, 0.9, 0.73, 0.31, 0.79][i];
    return [w, prob, [["t", Math.min(0.99, prob + 0.08)], ["ə", prob - 0.04], ["n", Math.min(0.99, prob + 0.15)]]];
  }),
  { pace: 0.03 },
);
export const arabic = { lang: "ar", text: "صباح الخير يا أستاذ", meaning: "Good morning, sir" };
export const arabicSaid = reading("ar", 0.7, [
  ["صباح", 0.76, [["sˤ", 0.7], ["a", 0.9], ["b", 0.95], ["aː", 0.88], ["ħ", 0.6]]],
  ["الخير", 0.42, [["a", 0.9], ["l", 0.92], ["x", 0.39], ["a", 0.87], ["j", 0.8], ["r", 0.71]]],
  ["يا", 0.9, [["j", 0.94], ["aː", 0.92]]],
  ["أستاذ", 0.66, [["ʔ", 0.71], ["u", 0.82], ["s", 0.93], ["t", 0.9], ["aː", 0.85], ["ð", 0.52]]],
]);
export const japanese = { lang: "ja", text: "お元気ですか。", meaning: "How are you?" };
export const japaneseSaid = reading("ja", 0.66, [
  ["お", 0.8, [["o", 0.85]]],
  ["元気", 0.45, [["ɡ", 0.8], ["e", 0.83], ["ŋ", 0.41], ["k", 0.88], ["i", 0.79]]],
  ["です", 0.85, [["d", 0.9], ["e", 0.88], ["s", 0.86]]],
  ["か", 0.9, [["k", 0.93], ["a", 0.91]]],
]);

export const sayHello = { id: "q_SayHello0001", kind: "say", question: "You meet your neighbour, who is a little older than you. **Greet him.**", phrase: greeting };

/** The same reading from the first moment of the recording, so that its times don't hang on when the voice began. */
export function early(reading: Reading): Reading {
  const by = reading.words[0].start - 0.05;
  const move = <T extends { start: number; end: number }>(part: T): T => ({ ...part, start: part.start - by, end: part.end - by });
  return { ...reading, words: reading.words.map((w) => ({ ...move(w), sounds: w.sounds.map(move) })) };
}

type Script = { readings?: Reading[]; state?: { at: "ready" } | { at: "loading"; share: number; bytes: number } | { at: "failed"; why: "offline" | "browser" | "other" }; ms?: number };
/** What the ear answers, reading by reading, and how far it is. */
export const ear = (script: Script = {}) => `window.__ear = ${JSON.stringify({ state: { at: "ready" }, ms: 150, ...script })};`;
/** Pronunciada's worker (lib/speech/ear.worker.ts), which follows the script and
    loads nothing. Everything around it is the app's own. */
function fakeEar() {
  const real = window.Worker;
  window.Worker = function (address: string | URL, options?: WorkerOptions) {
    if (options?.name !== "Ear") return new real(address, options);
    let gone = false;
    const worker: any = {
      terminate: () => void (gone = true),
      postMessage(message: any) {
        const script = (window as any).__ear;
        const say = (data: object) => gone || worker.onmessage?.({ data });
        if ("load" in message) {
          const look = () => {
            const { state } = (window as any).__ear;
            if (gone) return;
            if (state.at === "failed") return say({ why: state.why, reason: "as the test says" });
            if (state.at === "ready") return say({ done: null });
            say({ loaded: state.share * state.bytes, bytes: state.bytes });
            setTimeout(look, 50);
          };
          setTimeout(look, 0);
        } else {
          const reading = script.readings.length > 1 ? script.readings.shift() : script.readings[0];
          const words = reading.words.map(({ sounds, tone, ...word }: any) => ({ syllables: [], ...word, phones: sounds, ...(tone && { tone_prob: tone.prob }) }));
          setTimeout(() => say({ done: { ...reading, warnings: reading.warnings ?? [], words } }), script.ms);
        }
      },
    };
    return worker;
  } as any;
}

/** Every sound the page starts, by its length and where in it it starts. */
export const listenIn = `(() => {
  const { start } = AudioBufferSourceNode.prototype;
  window.__played = [];
  AudioBufferSourceNode.prototype.start = function (when = 0, from = 0, length = undefined) {
    if (this.context instanceof AudioContext && this.buffer?.length > 1) window.__played.push({ seconds: this.buffer.duration, from, length: length ?? this.buffer.duration - from });
    return length === undefined ? start.call(this, when, from) : start.call(this, when, from, length);
  };
})();`;
export const played = (page: any): Promise<{ seconds: number; from: number; length: number }[]> => page.evaluate(() => (window as any).__played);

/** An account that has chosen its Vietnamese voice. */
export function learner(voice = "v_hien") {
  const db = seed();
  db.learning = [{ lang: "vi", accent: "Hanoi", ...(voice && { voice }) }];
  return db;
}
/** A page whose phrases have a voice, with a microphone and a scripted ear. */
export const speaking = (script?: Script): OpenOptions => ({ speech: "ok", service: elevenService(), init: ear({ readings: [greeted], ...script }) + `(${fakeEar})()`, db: learner() });

/** A chat that ends with something to say. */
export async function askToSay(open: (o?: OpenOptions) => Promise<Opened>, { phrase = greeting as object, question = sayHello.question, ...options }: OpenOptions & { phrase?: object; question?: string; answer?: any; typed?: string } = {}) {
  const asked = await ask(open, { ...sayHello, question, phrase }, options);
  return { ...asked, card: card(asked.form), page: asked.page };
}
/** What is in the card, in a question or in practice. */
export const card = (root: any) => ({
  root,
  record: root.getByRole("button", { name: "Record", exact: true }),
  stop: root.getByRole("button", { name: "Stop recording" }),
  cancel: root.getByRole("button", { name: "Cancel recording" }),
  play: root.getByRole("button", { name: "Play your recording" }),
  listen: root.getByRole("button", { name: "Listen" }),
  again: root.getByRole("button", { name: "Try again" }),
  send: root.getByRole("button", { name: "Send" }),
  later: root.getByRole("button", { name: "Not now" }),
  close: root.getByRole("button", { name: "Close" }),
  playWord: root.getByRole("button", { name: "Play word" }),
  yours: root.getByRole("button", { name: "Play your word" }),
  details: root.getByRole("button", { name: "Score details" }),
  word: (text: string) => root.getByRole("radio", { name: new RegExp("^" + text + ",") }),
  /** Hook: the picture of the recording. */
  picture: root.locator("[data-recording]"),
});
/** Says something into the microphone, and is then quiet, so that the recording ends by itself. */
export async function speak(page: any, ms = 900) {
  await page.waitForTimeout(250);
  await talk(page, true);
  await page.waitForTimeout(ms);
  await talk(page, false);
}

/** Says something while the page's clock is paused, presses stop, and waits for the result. */
export async function speakStill(page: any, { stop, play }: { stop: any; play: any }) {
  await page.waitForTimeout(600);
  await talk(page, true);
  for (let i = 0; i < 17; i++) {
    await page.waitForTimeout(100);
    await page.clock.runFor(100);
  }
  await talk(page, false);
  await stop.click();
  // The clock doesn't wait for what the server is asked in between.
  await expect(async () => {
    await page.clock.runFor(200);
    expect(await play.isVisible()).toBe(true);
  }).toPass();
}
/** The same recording in every picture, also when the page draws it once more. */
export const still = (page: any) =>
  page.locator("[data-recording]").evaluateAll((all: HTMLElement[]) =>
    all.forEach((box) => {
      const [rest, mine] = box.querySelectorAll("path");
      const redrawn = new MutationObserver(() => draw());
      const draw = () => {
        const [d, own]: string[][] = [[], []];
        const count = Math.floor(box.clientWidth / 5);
        for (let i = 0; i < count; i++) {
          const at = i / count;
          const h = Math.max(0.5, 35 * Math.abs(Math.sin(at * 9.4)) * (0.55 + 0.45 * Math.sin(i * 1.7)) * Math.min(1, at * 9, (1 - at) * 9));
          (mine.getAttribute("d") && at > 0.36 && at < 0.62 ? own : d).push(`M${i * 5 + 1.5} ${((38 - h) / 2).toFixed(1)}v${h.toFixed(1)}`);
        }
        // Called twice on a page, two of these watch: writing the same again would wake the other for ever.
        if (rest.getAttribute("d") !== d.join("")) rest.setAttribute("d", d.join(""));
        if (mine.getAttribute("d") !== own.join("")) mine.setAttribute("d", own.join(""));
        box.nextElementSibling!.textContent = "2.3 s";
        redrawn.takeRecords();
      };
      for (const path of [rest, mine]) redrawn.observe(path, { attributes: true });
      draw();
    }),
  );

/** A reply that teaches phrases. */
export const taught = [
  "In Hanoi you greet people by their age and not by the time of day. To a man who is a little older than you, you say [xin chào anh](say:vi \"Hello, to a man a little older than you\"), and to a woman [xin chào chị](say:vi \"Hello, to a woman a little older than you\").",
  "- Among friends, [chào](say:vi \"hi\") alone is enough.\n- In French it’s [Bonjour, comment allez-vous ?](say:fr \"Hello, how are you?\") in both cases.",
  "Later we’ll look at what changes with children.",
].join("\n\n");
/** A chat with that reply in it. */
export async function teach(open: (o?: OpenOptions) => Promise<Opened>, { text = taught, ...options }: OpenOptions & { text?: string } = {}) {
  const db = options.db ?? seed();
  const at = iso(server.now() - 60_000);
  const messages = [
    { id: "m_say1", role: "user", text: "How do I greet people in Vietnamese?", at },
    { id: "m_say2", role: "assistant", text, at, usd: 0.01 },
  ];
  db.chats.push({ id: "c_Greeting0001", title: "Greetings", createdAt: at, updatedAt: at, messages });
  const opened = await open({ ...speaking(), ...options, db, at: "/c/c_Greeting0001" });
  const { page } = opened;
  return {
    ...opened,
    phrase: (text: string) => page.getByRole("log").getByRole("button", { name: text, exact: true }),
    about: page.getByRole("dialog"),
    practice: card(page.getByRole("region", { name: /^Practise/ })),
  };
}
