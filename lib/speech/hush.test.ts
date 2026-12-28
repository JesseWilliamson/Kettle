// How long nothing is said by itself after "Can't listen now".
import { expect, test } from "vitest";
import type { Answer, ChatMessage, Question } from "@/lib/schema/chat";
import { hushed } from "./hush";

const start = Date.parse("2026-01-01T08:00:00Z");
const minutes = (n: number) => start + n * 60_000;
const at = (n: number) => new Date(minutes(n)).toISOString();
const write = (task: string) => ({ id: "q_" + task, kind: "write", task, lang: "vi", question: "", by: "keyboard" }) as Question;
const asks = (question: Question) => ({ at: at(0), question });
const answers = (answer: Partial<Answer>, when = 0, more: Partial<ChatMessage> = {}) => ({ at: at(when), answer: { questionId: "q_x", ...answer }, ...more });
const later = [asks(write("listen")), answers({ pass: "later" })];

test("for an hour from then", () => {
  expect(hushed([asks(write("listen"))], minutes(1), 0)).toBe(false);
  expect(hushed(later, minutes(59), 0)).toBe(true);
  expect(hushed(later, minutes(61), 0)).toBe(false);
});
test("until they press something to hear it, or talk", () => {
  expect(hushed(later, minutes(10), minutes(-5)), "that was before").toBe(true);
  expect(hushed(later, minutes(10), minutes(5))).toBe(false);
  expect(hushed([...later, answers({ pass: "later" }, 8)], minutes(10), minutes(5)), "and they said it again").toBe(true);
});
test("until they answer by ear or aloud", () => {
  const then = (question: Question, answer: Partial<Answer>, more?: Partial<ChatMessage>) => hushed([...later, asks(question), answers(answer, 3, more)], minutes(4), 0);
  expect(then(write("dictation"), { text: "xin chào" })).toBe(false);
  expect(then(write("dictation"), { pass: "show" }), "they only looked").toBe(true);
  expect(then(write("translate"), { text: "xin chào" })).toBe(true);
  expect(then(write("translate"), { text: "xin chào" }, { spoken: "xin chào" })).toBe(false);
  expect(then({ id: "q_say", kind: "say", question: "", phrase: { lang: "vi", text: "chào" } }, { reading: {} as Answer["reading"] })).toBe(false);
});
