// A lesson over the app's own chat, from the first message to the list of words:
// only the teacher's replies are written here.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Reading } from "@/lib/schema/speech";
import { createAi } from "./ai";
import { createChats } from "./chats";
import { fakeS3 } from "./fakes";
import { createKnowledge } from "./knowledge";
import { accentCalled } from "@/lib/speech/languages";
import { lessonFeature, LESSON_PROMPT } from "./lesson-feature";
import { languageNote, wordsNote } from "./lesson-notes";
import { createPathways } from "./pathway-feature";
import { drawingFeature } from "./drawing-feature";
import { sayFeature } from "./say-feature";
import { createUsage } from "./usage";
import { createVoices } from "./voices";
import { createWords, introduce, NO_WORDS, wordsModel } from "./words";

const model = await wordsModel();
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
  expect(result).toContain("Now ask them, in one short message: what they want it for, who they want to talk with, because that decides the accent (Hanoi, Saigon or Huế) and, if they have had some Vietnamese before, to write whatever comes back to them.");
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
    const l = await start([write("Tôi uống sữa.", "I drink milk.", { new: [n("sữa", "milk")] }), write("Sữa, tôi uống.", "Milk, I drink it."), says("Good.")]);
    await known(l, "tôi", "uống");
    await l.turn({ text: "Go on with my Vietnamese" });
    const events = await l.answer({ text: "Tôi uống sửa" });
    expect(events.map((e) => e.type)).toEqual(["chat", "checked", "text", "words", "question", "done"]);
    expect(events[1].answer).toMatchObject({ text: "Tôi uống sửa", check: { how: "marks", right: "Tôi uống sữa." } });
    expect(events[3].words.map((w: any) => w.word), "what was new on the card says nothing yet").toEqual(["tôi", "uống"]);
    expect((await l.stored()).sữa.p![4]).toBe(0);
    await l.answer({ text: "Sửa, tôi uống" });
    expect((await l.list()).sữa).toMatchObject({ status: "learning", slip: "wrote Sửa" });
    expect((await l.stored()).tôi.p![4]).toBe(3);
  });

  test("that only the teacher can judge is counted with its next question", async () => {
    const l = await start([
      write("Tôi uống nước.", "I drink water."),
      write("Nước, tôi uống.", "Water, I drink it.", { last_answer: { went: "partly", missed: [{ word: "nước", went: "wrong", note: "took trà" }], knows: ["trà = tea"] } }),
    ]);
    await known(l, "tôi", "uống", "nước");
    await l.turn({ text: "Vietnamese, please" });
    const before = await l.stored();
    const events = await l.answer({ text: "Tôi uống trà" });
    expect(l.read()).toContain("So judge it now");
    expect((await l.list()).nước).toMatchObject({ slip: "took trà", status: "learning" });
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
    const l = await start([write("Tôi uống nước.", "I drink water."), write("Tôi uống.", "I drink.", { message: "" }), write("Nước, tôi uống.", "Water, I drink it.", { message: "" }), write("Nước, tôi uống.", "Water, I drink it.", { message: "No, trà is tea." })]);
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
    const l = await start([write("Nước, tôi uống.", "Water, I drink it.", { new: [n("nước", "water")] }), card, write("Tôi uống.", "I drink.", { task: "dictation" }), write("Uống nước.", "Drink water.")]);
    await known(l, "tôi", "uống");
    await l.turn({ text: "Vietnamese, please" });
    await l.answer({ text: "Nước, tôi uống" });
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
    const l = await start([write("Tôi uống nước.", "I drink water."), write("Tôi uống.", "I drink.", right), write("Tôi.", "I.", { last_answer: { went: "right" } }), write("Uống.", "Drink."), says("So.")], { more: [{ standsAlone: (input: any) => !!input.drawn }] });
    await known(l, "tôi", "uống", "nước");
    const times = async () => Object.values(await l.stored()).map((w) => w.p![4]);
    await l.turn({ text: "Vietnamese, please" });
    expect(await times()).toEqual([1, 1, 1]);
    await l.answer({}, { drawn: true });
    expect(await times()).toEqual([2, 2, 2]);
    await l.turn({ text: "Tôi uống" });
    expect(l.read()).toContain("in the chat instead of answering");
    expect(await times()).toEqual([3, 3, 2]);
    // From a lesson: a question about a word was counted as a right use of it.
    await l.turn({ text: "When do I say tôi?" });
    expect(await times(), "nobody said how it went").toEqual([3, 3, 2]);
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
    expect(logged).toEqual(['words refused vi {"unmet":1,"fresh":0}', 'lesson vi {"task":"translate","sentBack":1,"fresh":0,"went":"none"}']);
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
  test("is let through where it finds out what somebody knows, and what they understood goes on the list", async () => {
    const reads = (sentence: string, meaning: string, more: object = {}) => write(sentence, meaning, { task: "understand", ...more });
    const l = await start(
      [
        reads("Tôi uống trà đá.", "I drink iced tea."),
        reads("Tôi ăn phở, không ăn thịt bò.", "I eat pho, not beef.", { message: "Right." }),
        reads("Tôi thích cà phê sữa.", "I like coffee with milk.", { message: "Nearly.", last_answer: { knows: ["ăn = to eat", "không = not"] } }),
        reads("Tôi mua cá.", "I buy fish.", { message: "So.", last_answer: { went: "partly" } }),
        says("Good."),
      ],
      "some",
    );
    await l.turn({ text: "My Vietnamese, please" });
    expect(l.sent, "nothing is sent back").toHaveLength(1);
    expect(l.read()).toContain("So find out what they know: sentences to understand, each clearly harder than the last until some go wrong, with nothing in new.");
    const events = await l.answer({ text: "I drink iced tea" });
    expect(l.read()).toContain('Not on their list yet: trà đá. Put those they knew in last_answer.knows of your next question, each as "word = meaning", and the others in new when a sentence uses them again.');
    // The teacher forgot to say so. Two syllables are a word.
    expect((await l.list())["trà đá"]).toEqual({ word: "trà đá", status: "known" });
    expect((await l.stored())["trà đá"]).toMatchObject({ o: 1, u: expect.any(Array) });
    expect((await l.stored())["trà đá"].p, "it still has to be used").toBeUndefined();
    expect(events.find((e) => e.type === "words").words.map((w: any) => w.word)).toContain("trà đá");
    // Now it says which, and it is one more word than nobody can take apart.
    await l.answer({ text: "I eat pho, not beef" });
    expect(l.read()).toContain("Not on their list yet: ăn phở, không ăn thịt bò.");
    expect(await l.list()).toMatchObject({ ăn: { meaning: "to eat", status: "known" }, không: { meaning: "not" }, phở: { status: "known" }, "thịt bò": { status: "known" } });
    // Wrong, and asking for the answer, show nothing.
    const before = Object.keys(await l.list());
    await l.answer({ text: "I like tea" });
    await l.answer({ pass: "show" });
    expect(l.read()).not.toContain("Not on their list yet");
    expect(Object.keys(await l.list())).toEqual(before);
  });
  test("that they have had already goes back once, and so does one that the message gives away", async () => {
    const last = "They have just had this sentence and still see its answer. Write another one.";
    const had = "They have had this sentence and got it right. Make another one with the same words.";
    const shown = "Your message shows this sentence, and so the answer. Ask for another one.";
    const sent = (l: any) => l.sent.map((_: any, i: number) => l.read(i)).flatMap((text: string) => [last, had, shown].filter((why) => text.startsWith(why)));
    const [a, b, c] = [write("Tôi uống.", "I drink."), write("Uống, tôi uống.", "Drink, I do drink."), write("Uống.", "Drink.")];
    const say = use("ask_to_say", { message: "", instruction: "Say it.", phrase: "Tôi uống", language: "vi", meaning: "I drink", last_answer: { went: "none" }, new: [] });
    const l = await start([
      a, write("Tôi  uống!", "I drink!", { task: "listen" }), b,
      c, write("Tôi uống.", "I drink.", { task: "copy" }),
      a, b, says("So."),
      says("Fine."),
    ]);
    await l.turn({ text: "My Vietnamese, please" });
    await l.answer({ text: "Tôi uống" });
    expect(sent(l), "the last one, in another task").toEqual([last]);
    await l.answer({ text: "Uống tôi" });
    await l.answer({ text: "Uống" });
    expect(l.card(), "copying it is another thing").toMatchObject({ task: "copy" });
    await l.answer({ text: "Tôi uống" });
    expect(sent(l)).toEqual([last, last]);
    expect(l.card(), "b wasn’t right, so it can come again").toMatchObject({ task: "translate", shown: "Drink, I do drink." });

    const far = await start([a, b, c, a, write("Uống, tôi.", "Drink, me."), say, a, c, says("So.")]);
    await far.turn({ text: "My Vietnamese, please" });
    await far.answer({ text: "Tôi uống" });
    await far.answer({ text: "Uống, tôi uống" });
    await far.answer({ text: "Uống" });
    expect(sent(far)).toEqual([had]);
    await far.answer({ text: "Uống tôi" });
    expect(far.card(), "saying it is another thing").toMatchObject({ kind: "say" });

    // From a lesson: "Happy new year" is one entry on the list, and the note asked for it back.
    const thanks = (task: string) => write("Cảm ơn!", "Thank you!", { task, new: task === "copy" ? [n("cảm ơn", "thank you")] : [] });
    const phrase = await start([thanks("copy"), a, thanks("translate"), b, thanks("dictation"), thanks("translate"), a]);
    await phrase.turn({ text: "My Vietnamese, please" });
    for (const text of ["Cảm ơn", "Tôi uống", "Cảm ơn", "Uống, tôi uống"]) await phrase.answer({ text });
    expect(phrase.card()).toMatchObject({ task: "dictation" });
    expect(sent(phrase), "it may come back").toEqual([]);
    await phrase.answer({ text: "Cảm ơn" });
    expect(sent(phrase), "but not while its answer is on the screen").toEqual([last]);

    // Whoever couldn't listen has it still before them.
    const later = await start([write("Tôi uống.", "I drink.", { task: "listen" }), a, says("So.")]);
    await later.turn({ text: "My Vietnamese, please" });
    await later.answer({ pass: "later" });
    expect(later.card()).toMatchObject({ task: "translate" });

    const gives = (more: object) => write("Tôi uống.", "I drink.", { message: "It goes like this: [tôi uống](say:vi \"I drink\").", ...more });
    const told = await start([gives({}), gives({ task: "understand" }), says("So.")]);
    const events = await told.turn({ text: "My Vietnamese, please" });
    expect(sent(told)).toEqual([shown]);
    expect(events.find((e) => e.type === "question").question.task).toBe("understand");
    // What is new stands on the card anyway.
    const fresh = await start([write("Cảm ơn!", "Thank you!", { message: "[Cảm ơn](say:vi \"thank you\") is thanks.", new: [n("cảm ơn", "thank you")] })]);
    await fresh.turn({ text: "My Vietnamese, please" });
    expect(sent(fresh)).toEqual([]);
  });
  test("that is one new word isn’t asked for its meaning, which the card shows", async () => {
    const why = "It is all in new, so the card shows what it means";
    for (const task of ["understand", "listen"]) {
      const l = await start([write("Xin chào!", "Hello!", { task, new: [n("xin chào", "hello")] }), write("Xin chào!", "Hello!", { task: "copy", new: [n("xin chào", "hello")] })]);
      const events = await l.turn({ text: "Vietnamese, please" });
      expect(l.read()).toContain(why);
      expect(events.filter((e) => e.type === "question").map((e) => e.question.task), "copying it is how to begin").toEqual(["copy"]);
    }
    // Two that they put together themselves are something to find out, and so is one among known words.
    for (const [sentence, fresh] of [["Cảm ơn bác.", [n("cảm ơn", "thank you"), n("bác", "older than their parents")]], ["Tôi uống trà.", [n("trà", "tea")]]] as const) {
      const l = await start([write(sentence, "x", { task: "understand", new: [...fresh] })]);
      const events = await l.turn({ text: "Vietnamese, please" });
      expect(events.some((e) => e.type === "question"), sentence).toBe(true);
      expect(l.sent).toHaveLength(1);
    }
  });
  test("is dropped where it is only another answer", async () => {
    const l = await start([write("Tôi uống.", "I drink.", { also: ["Uống tôi.", "Em uống."] }), says("So.")]);
    await l.turn({ text: "My Vietnamese, please" });
    expect(l.sent).toHaveLength(1);
    expect((await l.chat()).messages.at(-1)!.hidden).toMatchObject({ write: { sentence: "Tôi uống.", also: ["Uống tôi."] } });
  });
  test("shows only the slips of this very answer on its words", async () => {
    const l = await start([write("Tôi uống.", "I drink."), write("Uống tôi.", "Drink me."), write("Uống.", "Drink.", { message: "No.", last_answer: { went: "wrong" } })]);
    await l.turn({ text: "My Vietnamese, please" });
    const slipsOf = (events: any[]) => events.find((e) => e.type === "words")?.words.map((w: any) => [w.word, w.slip]);
    expect(slipsOf(await l.answer({ text: "Tôi uông" }))).toEqual([["tôi", undefined], ["uống", "wrote uông"]]);
    // From a lesson: the card of a word that wasn't touched showed its old slip.
    expect(slipsOf(await l.answer({ text: "Tôi thích trà đá" }))?.find(([word]: string[]) => word === "uống")?.[1]).toBeUndefined();
    expect((await l.list()).uống.slip, "the list keeps it until it is right").toBe("wrote uông");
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
    expect(l.read().slice(l.read().indexOf("<language "), l.read().indexOf("</language>") + 11).split("\n")).toEqual(
      [
        '<language name="Vietnamese" code="vi" accent="Saigon">',
        "They knew words and simple sentences before they began here, so their list has gaps.",
        expect.stringMatching(/^Words for people say how the two stand to each other/),
        expect.stringMatching(/^The judge of pronunciation marks down v said as y/),
        "They want it for this: travelling.",
        "Words they have met (2): tôi, trà",
        expect.stringMatching(/^So find out what they know/),
        'These have no meaning yet: trà. Give it in knows of your next question, as "word = meaning".',
        "New words today: 0 of 8.",
        "</language>",
      ],
    );
    await l.turn({ text: "Vietnamese is fun" });
    expect(l.read()).toContain('<words language="vi" goal="travelling">New words today: 0 of 8.</words>');
    expect(l.read()).not.toContain("<language ");
    await l.turn({ text: "Why is that?" });
    expect(l.read(), "the last reply had a phrase in it").toContain('<words language="vi" ');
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
  test("a goal in the middle of a lesson doesn’t begin it again", async () => {
    const reads = (sentence: string, more: object = {}) => write(sentence, "x", { task: "understand", ...more });
    const l = lesson([learn({ level: "some", goal: "travelling" }), reads("Tôi uống trà."), learn({ goal: "her parents", accent: "Saigon" }), reads("Tôi ăn phở.", { last_answer: { went: "right", knows: ["tôi = I"] } }), learn({ goal: "work" }), reads("Tôi thích cá."), says("So.")]);
    const find = /find out what they know/i;
    await l.turn({ text: "My Vietnamese, please" });
    expect(l.read()).toMatch(/First find out what they know/);
    // Nothing is found out yet, so that is still what comes next.
    await l.turn({ text: "It’s for her parents, in Saigon" });
    expect(l.read()).toMatch(/First find out what they know/);
    await l.turn({ text: "And for work" });
    expect(l.read()).toContain("Go on with the lesson: end this reply with ask_to_write or ask_to_say.");
    expect(l.read()).not.toMatch(find);
    // The new accent brings the long note once more.
    const note = l.sent.at(-1).messages.findLast((m: any) => m.role === "user" && JSON.stringify(m.content).includes("<language "));
    expect(JSON.stringify(note)).not.toMatch(find);
  });
  test("saved and then added to in one reply is saved, and asking for the words again is no news", async () => {
    const { l, news, results } = await run({ level: "some" }, { goal: "travelling" }, {});
    expect(news.map((x) => x.did)).toEqual(["saved", "saved"]);
    expect((await l.chat()).messages.at(-1)!.learning).toEqual([{ lang: "vi", did: "saved", accent: "Hanoi" }]);
    expect(results[2]).toMatch(/^First find out what they know: end this reply with ask_to_write, task understand, with nothing in new\./);
    // Whoever knows some of it isn't taught from nothing.
    expect(results[2]).toContain("Their list is still empty.");
  });
  test("words they know go on the list as known", async () => {
    const { l, results } = await run({ level: "some", knows: ["một = one", "hai", 3, "… = x"] });
    expect(await l.list()).toEqual({ một: { word: "một", meaning: "one", status: "known" }, hai: { word: "hai", status: "known" } });
    expect(results[0]).toContain("Words they have met (2): ");
  });
  test("an accent can be called by what people call it", () => {
    const calls = { Hanoi: ["northern", "the north", "Hà Nội", "miền Bắc"], Saigon: ["Southern Vietnamese", "the south", "Sài Gòn", "TP.HCM", "Ho Chi Minh City", "miền Nam"], Huế: ["hue", "central", "miền Trung"] };
    for (const [name, texts] of Object.entries(calls)) for (const text of texts) expect(accentCalled("vi", text), text).toBe(name);
    expect([accentCalled("es", "Spain"), accentCalled("es", "Latin America"), accentCalled("vi", "Paris"), accentCalled("fr", "south")]).toEqual(["European", "Latin American", undefined, undefined]);
  });
  test("when the day’s new words are used up, the note says what to do", () => {
    const doc = introduce(NO_WORDS, "vi", Array.from({ length: 9 }, (_, i) => n(`từ${i}`, "x")), 100, model);
    const learner = { lang: "vi", since: "", goal: "talking with my girlfriend’s parents at the new year, and later perhaps about \"work\" and other things" };
    const note = wordsNote(learner, doc, 101, model);
    expect(note).toBe(
      '<words language="vi" goal="talking with my girlfriend’s parents at the new year, and later perhaps about …">Today\'s new words are used up. Make harder sentences from what they know, and after six to eight tasks end the lesson or offer two more words. If they want something harder before that, begin with the first of the two now.</words>',
    );
    const more = introduce(doc, "vi", [n("thêm", "x"), n("nữa", "x")], 101, model);
    expect(wordsNote(learner, more, 102, model), "offered once").toMatch(/and so are the two more\. .*Bring in another word only if they ask for one\./);
    expect(languageNote(learner, doc, 101, model)).not.toMatch(/9 of 8/);
  });
  test("an accent or a language there isn’t is explained", async () => {
    const { l, news, results } = await run({ accent: "Da Nang" }, { language: "la" }, { language: "Vietnamese (Saigon)", accent: "Da Lat" });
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
