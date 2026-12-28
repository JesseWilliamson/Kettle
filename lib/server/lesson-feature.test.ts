// A lesson over the app's own chat, from the first message to the list of words:
// only the teacher's replies are written here.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Reading } from "@/lib/schema/speech";
import { createAi } from "./ai";
import { createChats } from "./chats";
import { fakeS3 } from "./fakes";
import { createKnowledge } from "./knowledge";
import { lessonFeature, LESSON_PROMPT } from "./lesson-feature";
import { createPathways } from "./pathway-feature";
import { drawingFeature } from "./drawing-feature";
import { sayFeature } from "./say-feature";
import { createUsage } from "./usage";
import { createVoices } from "./voices";
import { createWords } from "./words";

const account = "ab".repeat(32);
const use = (name: string, input: object) => ({ stop_reason: "tool_use", usage: {}, content: [{ type: "tool_use", id: "toolu_" + Math.random().toString(36).slice(2, 12), name, input }] });
const says = (text: string) => ({ stop_reason: "end_turn", usage: {}, content: [{ type: "text", text }] });
const base = { message: "Now you.", language: "vi", last_answer: { went: "none" }, new: [], task: "translate" };
const write = (sentence: string, meaning: string, more: object = {}) => use("ask_to_write", { ...base, sentence, meaning, ...more });
const learn = (more: object = {}) => use("learn_language", { language: "vi", learning: "yes", ...more });
const n = (word: string, meaning: string, more: object = {}) => ({ word, meaning, ...more });

let now = 0;
let logged: string[];
beforeEach(() => {
  now = 29_000_000;
  logged = [];
  vi.spyOn(console, "log").mockImplementation((...parts) => void logged.push(parts.join(" ")));
});
afterEach(() => void vi.restoreAllMocks());

function lesson(replies: any[], { more = [], broken = () => false }: { more?: any[]; broken?: () => boolean } = {}) {
  const sent: any[] = [];
  const stream = (params: any) => {
    const heard: ((text: string) => void)[] = [];
    sent.push(structuredClone(params));
    return {
      on: (name: string, f: any) => void (name === "text" && heard.push(f)),
      finalMessage: async () => {
        const reply = replies.shift() ?? says("(nothing more)");
        for (const block of reply.content) if (block.type === "text") for (const f of heard) f(block.text);
        return reply;
      },
    };
  };
  const client = { beta: { messages: { stream } } } as any;
  const s3 = fakeS3() as any;
  const chats = createChats({ s3, bucket: "b" });
  const voices = createVoices({ s3, bucket: "b" });
  const words = createWords({ s3, bucket: "b", now: () => now });
  const fails = <T extends (...args: any[]) => Promise<any>>(f: T) => ((...args) => (broken() ? Promise.reject(Error("no storage")) : f(...args))) as T;
  const feature = lessonFeature({ voices, words: { read: fails(words.read), update: fails(words.update) }, now: () => now });
  const ai = createAi({ client, chats, graph: { read: async () => ({ nodes: {} }) } as any, usage: createUsage({ s3, bucket: "b" }), features: [...more, sayFeature({ voices, sounds: async () => undefined as any }), feature] });
  let chatId: string | undefined;
  let open: any;
  const texts = (content: any) => (Array.isArray(content) ? content.map((b: any) => b.text ?? b.content ?? "").join("\n") : content);
  return {
    sent, voices, words,
    async turn(input: object) {
      const events: any[] = [];
      now += 1;
      await ai.run(account, { text: "", ...(chatId && { chatId }), ...input }, (e) => events.push(e));
      chatId ??= events[0].id;
      open = events.find((e) => e.type === "question")?.question;
      return events;
    },
    async answer(answer: object, input: object = {}) {
      return this.turn({ answer: { questionId: open.id, ...answer }, ...input });
    },
    another: () => void (chatId = undefined),
    card: () => open,
    chat: async () => (await chats.get(account, chatId!))!,
    /** What the teacher read last. */
    read: (i = -1) => texts(sent.at(i).messages.at(-1).content),
    list: async () => Object.fromEntries((await words.list(account, "vi")).words.map((w) => [w.word, w])),
    stored: async () => (await words.read(account, "vi")).words,
  };
}
const kinds = (events: any[]) => events.map((e) => e.type).filter((type) => !["chat", "text", "done"].includes(type));

test("somebody begins a language: it is saved, they see that, and the words begin", async () => {
  const l = lesson([learn(), says("How much do you know, what for, and who with?"), learn({ level: "new", goal: "her parents", accent: "southern" }), write("Con chào ba.", "Hello, Dad.", { new: [n("con", "I"), n("chào", "to greet"), n("ba", "dad")] })]);
  const events = await l.turn({ text: "I want to learn Vietnamese" });
  expect(kinds(events)).toEqual(["learning", "tool"]);
  expect(events.find((e) => e.type === "learning")).toEqual({ type: "learning", learning: { lang: "vi", did: "saved", accent: "Hanoi" } });
  expect(events.find((e) => e.type === "tool")).toMatchObject({ label: "Saved to your languages", detail: "Vietnamese" });
  const result = l.read();
  expect(result).toMatch(/^Saved\. They see that it was/);
  expect(result).toContain("Now ask them, in one short message: how much Vietnamese they know, what they want it for and who they want to talk with, because that decides the accent (Hanoi, Saigon or Huế).");
  expect(result).toContain('<language name="Vietnamese" code="vi" accent="Hanoi">');
  expect((await l.chat()).messages.at(-1)).toMatchObject({ learning: [{ lang: "vi", did: "saved", accent: "Hanoi" }] });

  const second = await l.turn({ text: "Nothing. My girlfriend's parents are from Saigon" });
  expect(second.find((e) => e.type === "learning").learning).toEqual({ lang: "vi", did: "changed", accent: "Saigon" });
  expect(l.read()).toContain("Go on with the lesson: end this reply with ask_to_write or ask_to_say.");
  expect(await l.voices.lessons(account)).toEqual({ declined: [], learning: [{ lang: "vi", accent: "Saigon", level: "new", goal: "her parents", since: expect.any(String) }] });
  expect(kinds(second)).toEqual(["learning", "tool", "words", "question"]);
  expect(second.find((e) => e.type === "words")).toEqual({ type: "words", lang: "vi", words: [n("con", "I", { status: "new" }), n("chào", "to greet", { status: "new" }), n("ba", "dad", { status: "new" })] });
  expect(Object.keys(await l.list())).toHaveLength(3);
});

describe("an answer", () => {
  const start = async (replies: any[], options = {}) => {
    const l = lesson(replies, options);
    await l.voices.learn(account, { set: { lang: "vi", accent: "Saigon", level: "new" } });
    await l.words.update(account, "vi", (doc) => ({ ...doc, words: {} }));
    return l;
  };
  const known = async (l: ReturnType<typeof lesson>, ...list: string[]) => void (await l.words.change(account, "vi", { add: list.map((word) => ({ word, meaning: "x" })) }));

  test("that the app can judge is counted at once, and the page is told before the reply", async () => {
    const l = await start([write("Tôi uống sữa.", "I drink milk.", { new: [n("sữa", "milk")] }), write("Tôi uống sữa.", "I drink milk."), says("Good.")]);
    await known(l, "tôi", "uống");
    await l.turn({ text: "Go on with my Vietnamese" });
    const events = await l.answer({ text: "Tôi uống sửa" });
    expect(events.map((e) => e.type)).toEqual(["chat", "checked", "text", "words", "question", "done"]);
    expect(events[1].answer).toMatchObject({ text: "Tôi uống sửa", check: { how: "marks", right: "Tôi uống sữa." } });
    expect(events[3].words.map((w: any) => w.word), "what was new on the card says nothing yet").toEqual(["tôi", "uống"]);
    expect((await l.stored()).sữa.p![4]).toBe(0);
    await l.answer({ text: "Tôi uống sửa" });
    expect((await l.list()).sữa).toMatchObject({ status: "new", slip: "wrote sửa" });
    expect((await l.stored()).tôi.p![4]).toBe(3);
  });

  test("that only the teacher can judge is counted with its next question", async () => {
    const l = await start([
      write("Tôi uống nước.", "I drink water."),
      write("Tôi uống nước.", "I drink water.", { last_answer: { went: "partly", missed: [{ word: "nước", went: "wrong", note: "took trà" }], knows: ["trà = tea"] } }),
    ]);
    await known(l, "tôi", "uống", "nước");
    await l.turn({ text: "Vietnamese, please" });
    const before = await l.stored();
    const events = await l.answer({ text: "Tôi uống trà" });
    expect(l.read()).toContain("So judge it now");
    expect((await l.list()).nước).toMatchObject({ slip: "took trà", status: "new" });
    expect((await l.list()).trà).toMatchObject({ meaning: "tea", status: "known" });
    expect((await l.stored()).tôi.p![4]).toBe(before.tôi.p![4] + 1);
    expect(events.find((e) => e.type === "words").words.map((w: any) => w.word).sort()).toEqual(["nước", "trà", "tôi", "uống"].sort());
  });

  test("is judged once: what the teacher says of one that the app has judged changes nothing", async () => {
    const l = await start([write("Tôi uống nước.", "I drink water."), write("Tôi uống.", "I drink.", { last_answer: { went: "wrong", missed: [{ word: "nước", went: "wrong" }] } })]);
    await known(l, "tôi", "uống", "nước");
    await l.turn({ text: "Vietnamese, please" });
    await l.answer({ text: "Tôi uống nước" });
    expect((await l.list()).nước).toEqual({ word: "nước", meaning: "x", status: "known" });
  });

  test("a right one may be followed by a card without a word", async () => {
    const l = await start([write("Tôi uống nước.", "I drink water."), write("Tôi uống.", "I drink.", { message: "" }), write("Tôi uống nước.", "I drink water.", { message: "" }), write("Tôi uống nước.", "I drink water.", { message: "No, trà is tea." })]);
    await known(l, "tôi", "uống", "nước");
    await l.turn({ text: "Vietnamese, please" });
    expect(kinds(await l.answer({ text: "Tôi uống nước" }))).toContain("question");
    // This one the app can't judge, so the teacher has to say something.
    const events = await l.answer({ text: "Tôi thích trà" });
    expect(l.read()).toMatch(/message/);
    expect(events.find((e) => e.type === "question")).toBeTruthy();
    expect((await l.chat()).messages.at(-1)!.text).toBe("No, trà is tea.");
  });

  test("that they asked to see counts for what is still new to them, and one they can’t hear for nothing", async () => {
    const card = write("Tôi uống nước.", "I drink water.");
    const l = await start([write("Tôi uống nước.", "I drink water.", { new: [n("nước", "water")] }), card, write("Tôi uống nước.", "I drink water.", { task: "dictation" }), card, card]);
    await known(l, "tôi", "uống");
    await l.turn({ text: "Vietnamese, please" });
    await l.answer({ text: "Tôi uống nước" });
    const before = await l.stored();
    expect(kinds(await l.answer({ pass: "show" }))).toEqual(["checked", "words", "question"]);
    const after = await l.stored();
    expect(after.tôi, "what they have known for long isn't taken away").toEqual(before.tôi);
    expect(after.nước.p![5]).toBe(1);
    expect(kinds(await l.answer({ pass: "later" }))).toEqual(["question"]);
    expect(l.read()).toContain("can't listen now");
    expect(await l.stored()).toEqual(after);
  });

  test("by hand or typed in the chat is judged by the teacher, from what it copied or what they typed", async () => {
    const right = { last_answer: { went: "right", wrote: "Tôi uống nước" } };
    const l = await start([write("Tôi uống nước.", "I drink water."), write("Tôi uống.", "I drink.", right), write("Tôi uống.", "I drink.", { last_answer: { went: "right" } }), says("So.")], { more: [{ standsAlone: (input: any) => !!input.drawn }] });
    await known(l, "tôi", "uống", "nước");
    const times = async () => Object.values(await l.stored()).map((w) => w.p![4]);
    await l.turn({ text: "Vietnamese, please" });
    expect(await times()).toEqual([1, 1, 1]);
    await l.answer({}, { drawn: true });
    expect(await times()).toEqual([2, 2, 2]);
    await l.turn({ text: "Tôi uống" });
    expect(l.read()).toContain("in the chat instead of answering");
    expect(await times()).toEqual([3, 3, 2]);
  });

  test("said aloud shows how clear a word was, and nothing about knowing it", async () => {
    const reading: Reading = { prob: 0.5, seconds: 1, judge: "x", words: [{ text: "cảm", prob: 0.9, start: 0, end: 1, sounds: [] }, { text: "ơn", prob: 0.5, start: 0, end: 1, sounds: [] }] };
    const say = use("ask_to_say", { message: "", instruction: "Say it.", phrase: "cảm ơn", language: "vi", meaning: "thanks", last_answer: { went: "none" }, new: [n("cảm ơn", "thanks")] });
    const l = await start([say, says("Clear.")]);
    const events = await l.turn({ text: "Vietnamese, please" });
    expect(l.card()).toMatchObject({ kind: "say", fresh: [n("cảm ơn", "thanks")] });
    expect(kinds(events)).toEqual(["words", "question"]);
    const before = (await l.stored())["cảm ơn"];
    await l.answer({ reading });
    expect((await l.stored())["cảm ơn"]).toEqual({ ...before, s: [0.7, 1, now] });
  });
});

describe("a sentence with words they haven’t met", () => {
  const start = async (replies: any[], level = "new") => {
    const l = lesson(replies);
    await l.voices.learn(account, { set: { lang: "vi", level: level as any } });
    await l.words.change(account, "vi", { add: [{ word: "tôi" }, { word: "uống" }] });
    return l;
  };
  test("goes back once, then is shown, and the next note says so", async () => {
    const l = await start([write("Tôi uống sữa.", "I drink milk."), write("Tôi uống trà.", "I drink tea."), says("Tea is trà.")]);
    const events = await l.turn({ text: "My Vietnamese, please" });
    const [result] = l.sent[1].messages.at(-1).content;
    expect(result).toMatchObject({ type: "tool_result", is_error: true });
    expect(result.content).toMatch(/^They haven't met: sữa\. Do one of these: .*Words they have met: uống, tôi\. The question was not shown to the user\./);
    expect(kinds(events)).toEqual(["question"]);
    expect(l.card().shown).toBe("I drink tea.");
    expect(logged).toEqual(['words refused vi {"unmet":1,"words":["sữa"],"fresh":0}', 'lesson vi {"task":"translate","sentBack":1,"fresh":0,"went":"none"}']);
    await l.answer({ text: "Tôi uống trà" });
    expect(l.read()).toContain("Your last sentence had words they haven't met: trà. Explain them, or leave them out from now on.");
  });
  test("is let through for somebody who gets by, and when they wrote it themselves", async () => {
    const good = await start([write("Tôi thích uống trà đá với bạn.", "I like drinking iced tea with friends.")], "good");
    expect(kinds(await good.turn({ text: "My Vietnamese, please" }))).toEqual(["question"]);
    expect(good.sent).toHaveLength(1);
    const own = await start([write("Tôi thích trà đá.", "I like iced tea.", { task: "copy" })]);
    await own.turn({ text: "Is “tôi thích trà đá” right in Vietnamese?" });
    expect(own.sent).toHaveLength(1);
  });
  test("may have a word that the same call says they know", async () => {
    const l = await start([write("Tôi uống trà.", "I drink tea.", { last_answer: { went: "none", knows: ["trà = tea"] } })]);
    await l.turn({ text: "My Vietnamese: I know trà" });
    expect(l.sent).toHaveLength(1);
    expect((await l.list()).trà).toMatchObject({ meaning: "tea", status: "known" });
  });
  test("in a language that isn’t saved, the teacher is asked to save it or go on", async () => {
    const l = lesson([write("Tôi uống sữa.", "I drink milk."), says("Milk is sữa.")]);
    await l.turn({ text: "What is milk in Vietnamese?" });
    expect(l.read()).toMatch(/It isn't saved that they are learning Vietnamese.*save that with learn_language and then ask again\. Otherwise go on without this tool\./);
    expect((await l.words.list(account, "vi")).words).toEqual([]);
  });
});

describe("what the teacher reads", () => {
  test("all they know once, then only what to bring back, and all again for another accent", async () => {
    const l = lesson([says("Xin chào."), says("[Tôi](say:vi)…"), says("Yes."), says("Fine."), says("So.")]);
    await l.voices.learn(account, { set: { lang: "vi", accent: "Saigon", level: "some", goal: "travelling" } });
    await l.words.change(account, "vi", { add: [{ word: "tôi", meaning: "I" }, { word: "trà" }] });
    await l.turn({ text: "More tiếng Việt, please" });
    expect(l.read()).toContain(
      [
        '<language name="Vietnamese" code="vi" accent="Saigon">',
        "They knew words and simple sentences before they began here, so their list has gaps.",
        "They want it for this: travelling.",
        "Words they have met (2): tôi, trà",
        'They added these without a meaning: trà. Give it in knows of your next question, as "word = meaning".',
        "New words today: 0 of 8.",
        "</language>",
      ].join("\n"),
    );
    await l.turn({ text: "Vietnamese is fun" });
    expect(l.read()).toContain('<words language="vi">New words today: 0 of 8.</words>');
    expect(l.read()).not.toContain("<language ");
    await l.turn({ text: "Why is that?" });
    expect(l.read(), "the last reply had a phrase in it").toContain('<words language="vi">');
    await l.voices.learn(account, { set: { lang: "vi", accent: "Hanoi" } });
    await l.turn({ text: "And?" });
    expect(l.read()).toContain('accent="Hanoi"');
  });
  test("all they know again after many messages or half a day", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-28T08:00:00Z"), toFake: ["Date"] });
    const l = lesson([]);
    await l.voices.learn(account, { set: { lang: "vi", level: "new" } });
    const told = async () => (await l.turn({ text: "Vietnamese" }), (await l.chat()).messages.at(-2)!.context!.includes("<language "));
    expect([await told(), await told()]).toEqual([true, false]);
    vi.setSystemTime(Date.parse("2026-12-28T20:01:00Z"));
    expect([await told(), await told()]).toEqual([true, false]);
    const after: boolean[] = [];
    for (let i = 0; i < 32; i++) after.push(await told());
    expect(after.indexOf(true), "sixty messages after the last time").toBe(29);
    vi.useRealTimers();
  });
  test("both of two languages, each with its own words", async () => {
    const l = lesson([says("Hm."), write("Yo bebo.", "I drink.", { language: "es" }), write("Tôi uống.", "I drink.", { last_answer: { went: "partly", missed: [{ word: "beber", went: "slip", note: "wrote beve" }] } })]);
    for (const lang of ["vi", "es"]) await l.voices.learn(account, { set: { lang, level: "new" } });
    await l.words.change(account, "vi", { add: [{ word: "tôi" }, { word: "uống" }] });
    await l.words.change(account, "es", { add: [{ word: "yo" }, { word: "beber" }] });
    await l.words.update(account, "es", (doc) => ({ ...doc, words: { ...doc.words, beber: { ...doc.words.beber, f: ["bebo"] } } }));
    await l.turn({ text: "Is Vietnamese harder than Spanish?" });
    expect(l.read()).toMatch(/<language name="Spanish"[^]*<language name="Vietnamese"|<language name="Vietnamese"[^]*<language name="Spanish"/);
    await l.turn({ text: "Spanish then" });
    const events = await l.answer({ text: "Yo tomo" });
    // What it says of the last answer goes to that language, and the new card is of the other.
    expect(events.filter((e) => e.type === "words")).toEqual([{ type: "words", lang: "es", words: [expect.objectContaining({ word: "beber", slip: "wrote beve" }), expect.objectContaining({ word: "yo" })] }]);
    expect((await l.stored()).uống.n).toBeUndefined();
  });
  test("in a chat about something else, one line at the start, and nothing after it", async () => {
    const l = lesson([says("Three."), says("Yes.")]);
    await l.voices.learn(account, { set: { lang: "vi", accent: "Saigon", level: "new" } });
    await l.voices.learn(account, { set: { lang: "fr", level: "good" } });
    await l.turn({ text: "How many sides has a triangle?" });
    expect(l.read()).toContain("<languages>They are learning Vietnamese (Saigon) and French. This chat needn't be about it, so don't bring it up.");
    await l.turn({ text: "Sure?" });
    expect(l.read()).not.toMatch(/<lang|<words/);
  });
  test("nothing, for whoever learns none", async () => {
    const l = lesson([says("Merci."), says("Bitte.")]);
    await l.turn({ text: "What is thank you in French?" });
    expect(l.read()).not.toMatch(/<lang|<words/);
  });
  test("a language they don’t want isn’t offered again, and one they stop keeps its words", async () => {
    const l = lesson([use("learn_language", { language: "fr", learning: "no" }), says("Fine."), says("Merci."), use("learn_language", { language: "vi", learning: "stop" }), says("Done.")]);
    const events = await l.turn({ text: "No, don't teach me French" });
    expect(events.find((e) => e.type === "learning").learning).toEqual({ lang: "fr", did: "declined" });
    expect(l.read()).toBe("Saved: they don't want to be taught French. Don't offer it again. Go on with what they wanted.");
    await l.turn({ text: "What is thanks in French?" });
    expect(l.read()).toContain("<languages>They don't want to be taught French here, so answer what they ask and don't offer it.</languages>");
    await l.voices.learn(account, { set: { lang: "vi", level: "new" } });
    await l.words.change(account, "vi", { add: [{ word: "tôi" }] });
    await l.turn({ text: "I give up Vietnamese" });
    expect((await l.chat()).messages.at(-1)!.learning).toEqual([{ lang: "vi", did: "stopped" }]);
    expect(await l.voices.lessons(account)).toEqual({ learning: [], declined: ["fr", "vi"] });
    expect(Object.keys(await l.list())).toEqual(["tôi"]);
    await l.voices.learn(account, { set: { lang: "vi" } });
    expect((await l.voices.lessons(account)).declined, "they changed their mind").toEqual(["fr"]);
  });
  test("a chat goes on while the list can’t be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let broken = false;
    const l = lesson([learn({ level: "new" }), write("Tôi uống sữa.", "I drink milk."), says("Good.")], { broken: () => broken });
    broken = true;
    const events = await l.turn({ text: "I want to learn Vietnamese" });
    expect(kinds(events)).toEqual(["learning", "tool", "question"]);
    expect(kinds(await l.answer({ text: "Tôi uống sữa" }))).toEqual(["checked"]);
  });
});

describe("learn_language", () => {
  const run = async (...inputs: object[]) => {
    const l = lesson([...inputs.map((input) => learn(input)), says("So.")]);
    const events = await l.turn({ text: "Hello" });
    return { l, news: events.filter((e) => e.type === "learning").map((e) => e.learning), results: l.sent.slice(1).map((_, i) => l.read(i + 1)) };
  };
  test("saved and then added to in one reply is saved, and asking for the words again is no news", async () => {
    const { l, news, results } = await run({ level: "some" }, { goal: "travelling" }, {});
    expect(news.map((x) => x.did)).toEqual(["saved", "saved"]);
    expect((await l.chat()).messages.at(-1)!.learning).toEqual([{ lang: "vi", did: "saved", accent: "Hanoi" }]);
    expect(results[2]).toMatch(/^Go on with the lesson/);
    // Whoever knows some of it isn't taught from nothing.
    expect(results[2]).toContain("Their list is still empty. Give them sentences of their level");
  });
  test("words they know go on the list as known", async () => {
    const { l, results } = await run({ level: "some", knows: ["một = one", "hai", 3, "… = x"] });
    expect(await l.list()).toEqual({ một: { word: "một", meaning: "one", status: "known" }, hai: { word: "hai", status: "known" } });
    expect(results[0]).toContain("Words they have met (2): ");
  });
  test("an accent or a language there isn’t is explained", async () => {
    const { l, news, results } = await run({ accent: "Da Nang" }, { language: "la" }, { language: "Vietnamese (Saigon)", accent: "the south" });
    expect(results[0]).toBe('There is no voice with the accent "Da Nang". Call this again with accent as one of: Hanoi, Saigon or Huế. Leave it out if they didn\'t say.');
    expect(results[1]).toMatch(/^There are no cards and no voice for that language here.*Teach it without cards, in your replies\.$/);
    expect(news).toEqual([]);
    expect((await l.voices.lessons(account)).learning).toEqual([]);
  });
});

test("the section and the tools are the same in every chat, and fit the others", async () => {
  const pathways = createPathways({ chats: {} as any, graph: {} as any });
  const knowledge = createKnowledge({ graph: {} as any, memory: {} as any, checks: {} as any });
  const l = lesson([says("Three."), says("Xin chào."), says("Yes.")], { more: [{ ...pathways.feature, begin: undefined }, drawingFeature({} as any), { ...knowledge.feature, begin: undefined }] });
  await l.turn({ text: "How many sides has a triangle?" });
  await l.voices.learn(account, { set: { lang: "vi" } });
  await l.turn({ text: "And hello in Vietnamese?" });
  expect(l.sent[1].system).toEqual(l.sent[0].system);
  expect(l.sent[1].tools).toEqual(l.sent[0].tools);
  expect(l.sent[0].system[0].text.endsWith(LESSON_PROMPT)).toBe(true);
  const write = l.sent[0].tools.at(-1);
  expect(write.name).toBe("ask_to_write");
  // Nothing here tests a proposition or belongs to a pathway, and `by` says whether they draw.
  expect(Object.keys(write.input_schema.properties)).toEqual(["message", "language", "last_answer", "new", "task", "sentence", "meaning", "also", "gaps", "ask", "by", "grammar"]);
  expect(write.strict).toBeUndefined();
});
