// Something to say in a chat, from the teacher's call to what it reads afterwards.
import { expect, test, vi } from "vitest";
import type { Reading } from "@/lib/schema/speech";
import { createAi } from "./ai";
import { createChats, titleFrom } from "./chats";
import { drawingFeature } from "./drawing-feature";
import { Invalid, Unavailable } from "./errors";
import { fakeS3 } from "./fakes";
import { createKnowledge } from "./knowledge";
import { createPathways } from "./pathway-feature";
import { publicChat } from "./public";
import { LANGUAGE_PROMPT, sayFeature } from "./say-feature";
import { checkReading, saidSummary, saidText, sayFromTool, type SayQuestion } from "./saying";
import { answeredExchanges, checkAnswer, publicQuestion } from "./teacher";
import { createUsage } from "./usage";

const account = "ab".repeat(32);
const call = { message: "“Hello” is [xin chào](say:vi \"hello\").", instruction: "Let your voice fall gently on chào.", phrase: "xin chào", language: "vi", meaning: "hello" };
const asks = (input: object = {}, name = "ask_to_say") => ({ stop_reason: "tool_use", usage: {}, content: [{ type: "tool_use", id: "toolu_say", name, input: { ...call, ...input } }] });
const says = (text: string) => ({ stop_reason: "end_turn", usage: {}, content: [{ type: "text", text }] });
const sound = (ipa: string, prob: number) => ({ ipa, prob, start: 0.1, end: 0.2 });
const word = (text: string, prob: number, sounds: Reading["words"][number]["sounds"], more = {}) => ({ text, prob, start: 0, end: 0.4, sounds, ...more });
const reading: Reading = {
  prob: 0.561234,
  seconds: 1.4,
  words: [word("xin", 0.91234, [sound("s", 0.93), sound("i", 0.9), sound("n", 0.88)]), word("chào", 0.31, [sound("tɕ", 0.22), sound("aː", 0.71), sound("w", 0.44)])],
  judge: "pronunciada 1.6.0 · vi",
};
const question = (input: object = {}) => sayFromTool({ ...call, ...input }, "q_000000000001");

function lesson(replies: any[], { sounds = async () => undefined, learning = [], more = [] }: { sounds?: any; learning?: any[]; more?: any[] } = {}) {
  const sent: any[] = [];
  const client = { beta: { messages: { stream: (params: any) => (sent.push(structuredClone(params)), { on() {}, finalMessage: async () => replies.shift() }) } } } as any;
  const s3 = fakeS3() as any;
  const chats = createChats({ s3, bucket: "b" });
  const voices = { learning: async () => learning, accentFor: async () => learning[0]?.accent ?? "Hanoi" };
  const feature = sayFeature({ voices, sounds });
  const ai = createAi({ client, chats, graph: { read: async () => ({ nodes: {} }) } as any, usage: createUsage({ s3, bucket: "b" }), features: [...more, feature] });
  let chatId: string | undefined;
  return {
    sent,
    voices,
    async turn(input: object) {
      const events: any[] = [];
      await ai.run(account, { text: "", ...(chatId && { chatId }), ...input }, (e) => events.push(e));
      chatId ??= events[0].id;
      return events;
    },
    chat: async () => (await chats.get(account, chatId!))!,
  };
}

test("a phrase is asked for, said, and read by the teacher, the same each time", async () => {
  const { turn, chat, sent } = lesson([asks(), says("The ch- wasn't clear yet."), says("And now something else.")]);
  const events = await turn({ text: "How do I say hello in Vietnamese?" });
  const asked = events.find((e) => e.type === "question").question;
  expect(asked).toEqual({ id: expect.stringMatching(/^q_/), kind: "say", question: call.instruction, phrase: { lang: "vi", text: "xin chào", meaning: "hello" } });
  await turn({ answer: { questionId: asked.id, reading, tries: 3 } });
  const result = sent[1].messages.at(-1).content[0];
  expect(result).toMatchObject({ type: "tool_result", tool_use_id: "toolu_say" });
  expect(result.content.replace(asked.id, "q_1")).toBe(
    [
      'The user said "xin chào" (Vietnamese) for q_1 and sent it after 3 tries.',
      "A program judged the recording. The chance that a listener would accept each word: xin 91 %, chào 31 %.",
      "Weakest sounds: [tɕ] in chào 22 %, [w] in chào 44 %.",
      "The program can't tell what was said instead of a weak sound, and it didn't judge the tones: a wrong tone scores as well as a right one.",
    ].join("\n"),
  );
  expect(sent[1].messages.at(-2).content[0]).toMatchObject({ type: "tool_use", name: "ask_to_say", input: call });
  await turn({ text: "Go on." });
  expect(sent[2].messages.slice(0, 2)).toEqual(sent[1].messages.slice(0, 2));
  expect(sent[2].messages[2].content[0].content, "for the prompt cache").toBe(result.content);
  const stored = await chat();
  expect(stored.title).toBe("How do I say hello in Vietnamese?");
  expect(stored.messages[2]).toMatchObject({ text: "Said “xin chào” · 1 of 2 words clear", answer: { tries: 3, reading: { prob: 0.561, words: [{ prob: 0.912 }, {}] } } });
  expect(publicChat(stored).messages[2].answer!.reading!.words).toHaveLength(2);
  // How it sounded says nothing about what is known.
  expect(answeredExchanges(stored.messages)).toEqual([]);
});

test("“not now” and a typed message are neither a mistake nor a gap", async () => {
  const { turn, chat, sent } = lesson([asks(), asks(), says("Fine.")]);
  const [first] = (await turn({ text: "Teach me to say hello" })).filter((e) => e.type === "question");
  const [second] = (await turn({ answer: { questionId: first.question.id } })).filter((e) => e.type === "question");
  expect(sent[1].messages.at(-1).content[0].content).toMatch(/chose "Not now".*shows nothing about them.*don't ask them to say anything again/s);
  await turn({ text: "What does it mean word by word?" });
  expect(sent[2].messages.at(-1).content[0].content).toMatch(new RegExp(`instead of saying the phrase of ${second.question.id}.*nothing was judged`, "s"));
  const { messages } = await chat();
  expect(messages[2].text).toBe("Not now");
  expect(answeredExchanges(messages)).toEqual([]);
});

test("a phrase without sounds goes back to the teacher, who isn't shown to have tried", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const heard: unknown[] = [];
  const sounds = async (...phrase: unknown[]) => {
    heard.push(phrase);
    if (phrase[2] === "xin chào") throw new Invalid("“xin chào” has no sounds.");
    if (phrase[2] === "cảm ơn") throw Error("no program");
  };
  const { turn, sent } = lesson([asks(), asks({ phrase: "cảm ơn" }), asks({ phrase: "tạm biệt" })], { sounds, learning: [{ lang: "vi", accent: "Saigon" }] });
  const events = await turn({ text: "Hi" });
  expect(events.filter((e) => e.type === "question").map((e) => e.question.phrase.text)).toEqual(["tạm biệt"]);
  expect(heard).toEqual([["vi", "Saigon", "xin chào"], ["vi", "Saigon", "cảm ơn"], ["vi", "Saigon", "tạm biệt"]]);
  const results = [sent[1], sent[2]].map((p) => p.messages.at(-1).content[0]);
  expect(results[0]).toMatchObject({ is_error: true, content: expect.stringMatching(/“xin chào” has no sounds\. Choose another one\. The question was not shown/) });
  expect(results[1]).toMatchObject({ is_error: true, content: expect.stringMatching(/can't be judged at the moment.*Go on without it/) });
  expect(JSON.stringify(sent)).not.toContain("no program");
});

test("while the sounds can't be found out, the phrase is asked for all the same", async () => {
  const sounds = async () => {
    throw new Unavailable("Judging how something is said isn’t set up here yet.");
  };
  const { turn } = lesson([asks()], { sounds });
  const events = await turn({ text: "Hi" });
  expect(events.filter((e) => e.type === "question")).toHaveLength(1);
});

test("the teacher hears of an accent once, when it isn't the usual one", async () => {
  const learning = [{ lang: "vi", accent: "Saigon" }];
  const { turn, chat } = lesson([says("A"), says("B"), says("C"), says("D")], { learning });
  const told = async () => (await chat()).messages.findLast((m) => m.role === "user")!.context!.match(/accent="\w+"/g);
  await turn({ text: "How many sides has a triangle?" });
  expect(await told(), "nothing in a chat about something else").toBeNull();
  await turn({ text: "Now teach me Vietnamese" });
  expect(await told()).toEqual(['accent="Saigon"']);
  await turn({ text: "More tiếng Việt" });
  expect(await told()).toBeNull();
  learning[0].accent = "Hanoi";
  await turn({ text: "More Vietnamese" });
  expect(await told()).toEqual(['accent="Hanoi"']);
});

test("the section and the tool are the same in every chat, and fit the others", async () => {
  const pathways = createPathways({ chats: {} as any, graph: {} as any });
  const knowledge = createKnowledge({ graph: {} as any, memory: {} as any, checks: {} as any });
  const { turn, sent } = lesson([says("Three."), says("Xin chào.")], { more: [{ ...pathways.feature, begin: undefined }, drawingFeature({} as any), { ...knowledge.feature, begin: undefined }] });
  await turn({ text: "How many sides has a triangle?" });
  await turn({ text: "And hello in Vietnamese?" });
  expect(sent[1].system).toEqual(sent[0].system);
  expect(sent[1].tools).toEqual(sent[0].tools);
  expect(sent[0].system[0].text.endsWith(LANGUAGE_PROMPT)).toBe(true);
  expect(LANGUAGE_PROMPT).toContain("Vietnamese Hanoi");
  const [choice, , say] = sent[0].tools.slice(-3);
  expect(Object.keys(choice.input_schema.properties)).toEqual(expect.arrayContaining(["tests", "sketch"]));
  // How something sounded tests no proposition, and nobody draws it.
  expect(Object.keys(say.input_schema.properties)).toEqual(["message", "instruction", "phrase", "language", "meaning", "piece", "shown"]);
  expect(say.strict, "older models take no more fields that may be left out").toBeUndefined();
});

test.each([
  [{ phrase: "một hai ba bốn năm sáu bảy tám chín mười mười một mười hai" }, /too long/],
  [{ phrase: "…" }, /Write the phrase/],
  [{ language: "la" }, /language must be the code/],
  [{ meaning: " " }, /meaning/],
  [{ instruction: "" }, /instruction/],
  [{ instruction: "x".repeat(700) }, /700 characters/],
])("a call the card couldn't show is refused in words for the teacher: %j", (input, message) => {
  expect(() => question(input)).toThrow(message);
});

test("titles hold only the words of a marked phrase", () => {
  expect(titleFrom('What is [xin chào](say:vi "hello") again?')).toBe("What is xin chào again?");
});

test("codes and Markdown that slip into a call are put right", () => {
  expect(question({ language: "vi-VN", phrase: "**Xin  chào!**" }).phrase).toEqual({ lang: "vi", text: "Xin chào!", meaning: "hello" });
  expect(question({ language: "no", phrase: "God dag" }).phrase.lang).toBe("nb");
});

test("a reading is checked and rounded, and nothing else is stored", () => {
  const asked = question();
  expect(checkAnswer(asked, { questionId: asked.id, reading: { ...reading, recording: "AAAA", words: reading.words.map((w) => ({ ...w, extra: 1 })) }, tries: 2.5, confidence: 3 })).toEqual({
    questionId: asked.id,
    tries: 1,
    reading: { ...reading, prob: 0.561, words: [{ ...reading.words[0], prob: 0.912 }, reading.words[1]] },
  });
  expect(checkAnswer(asked, { questionId: asked.id, tries: 4 })).toEqual({ questionId: asked.id });
  for (const wrong of ["loud", {}, { ...reading, prob: 1.2 }, { ...reading, words: [] }, { ...reading, seconds: 900 }, { ...reading, words: Array(40).fill(word("a", 1, Array(30).fill(sound("a", 1)))) }])
    expect(() => checkReading(wrong)).toThrow("Say it once more");
  expect(publicQuestion({ ...asked, hidden: "x" } as any)).toEqual(asked);
});

test("what the teacher reads of a long phrase, words left out, tones that were judged, and clear ones", () => {
  const asked: SayQuestion = question({ phrase: "tôi muốn học tiếng Việt" });
  const words = asked.phrase.text.split(" ").map((text) => word(text, 0.8, [sound("a", 0.7)]));
  const text = (more: Partial<Reading>, tries = 1) => saidText(asked, { questionId: asked.id, tries, reading: { ...reading, words, ...more } });
  expect(text({ prob: 0.64 })).toMatch(/on the first try.*The whole phrase: 64 %\.\nNo sound is below 50 %\. The weakest is \[a\] in tôi 70 %/s);
  expect(text({ words: [words[0], { ...words[1], omitted: true, sounds: [] }, words[2]] })).toMatch(/tôi 80 %, học 80 %\.\nNot said: muốn\./);
  expect(text({ words: words.map((w) => ({ ...w, omitted: true })) })).toContain("heard none of the words");
  const toned = text({ words: words.map((w, i) => ({ ...w, tone: { prob: i ? 0.9 : 0.2 } })) });
  expect(toned).toMatch(/Tones: tôi 20 %, muốn 90 %/);
  expect(toned).not.toContain("didn't judge the tones");
  expect(saidText(question({ language: "fr", phrase: "bonjour tout le monde" }), { questionId: "", reading })).not.toContain("tones");
  expect(text({ warnings: ["<b>too quiet</b>"] })).toContain('"&lt;b&gt;too quiet&lt;/b&gt;"');
});

test("a recording that couldn't be matched is nobody's mistake, and has no numbers", () => {
  const asked = question({ phrase: "xin chào" });
  const reading: Reading = { prob: 0.01, seconds: 1, words: [{ text: "xin", prob: 0.02, start: 0, end: 1, sounds: [] }], judge: "pronunciada 1.6.0 · vi", warnings: ["the recording does not seem to be a reading of this text"] };
  const text = saidText(asked, { questionId: asked.id, reading, tries: 3 });
  expect(text).toMatch(/after 3 tries\.[\s\S]*couldn't match[\s\S]*Don't say or suggest that they said it wrong/);
  expect(text).not.toMatch(/\d %/);
  expect(saidSummary(asked, { questionId: asked.id, reading, tries: 3 })).toBe("Said “xin chào” · couldn’t be matched");
});
