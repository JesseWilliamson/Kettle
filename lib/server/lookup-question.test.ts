import { describe, expect, test } from "vitest";
import { refusal } from "./lookup-question";

const ada = { name: "Ada Lovelace", email: "ada.l@example.com" };
const ask = (question: string, texts: string[] = [], person: object = ada) => refusal(question, { person, texts });

describe("who the person is stays here", () => {
  test.each([
    "What did ada.l@example.com write?",
    "Who is ada.l, and what do they study?",
    "How should Ada Lovelace learn calculus?",
    "Lovelace, Ada: exam results 2026",
    "How should ADA LOVELACE learn calculus?",
    "Contact someone.else@example.org about primes",
  ])("%s", (question) => expect(ask(question)).toContain("who the user is"));
  test("accents don't hide a name", () => {
    const person = { name: "Nguyễn Văn Đức", email: "x@example.com" };
    expect(ask("Nguyen Van Duc học toán thế nào?", [], person)).toBeTruthy();
    expect(ask("Lịch sử họ Nguyễn ở Việt Nam?", [], person)).toBeUndefined();
  });
  test("a part of a name is as likely to be the subject", () => {
    const person = { name: "Sam Newton", email: "newton@example.com" };
    expect(ask("When were Newton's laws published?", [], person)).toBeUndefined();
    expect(ask("What is the population of Florence?", [], { name: "Florence Hill", email: "florence@example.com" })).toBeUndefined();
    expect(ask("Is 7 May 2026 a public holiday in France?", [], { name: "May Hill" })).toBeUndefined();
  });
  test("when only one name is known, it counts unless it is part of another's", () => {
    const person = { name: "Ada" };
    expect(ask("Which maths course suits Ada best?", [], person)).toBeTruthy();
    expect(ask("When did Ada Lovelace publish her notes?", [], person)).toBeUndefined();
  });
  test("a mailbox that could be an ordinary word doesn't count, one made of their name does", () => {
    expect(ask("Newest result in chess engines?", [], { email: "chess@example.com" })).toBeUndefined();
    expect(ask("What did adalove do in 2026?", [], { name: "Ada Love", email: "adalove@example.com" })).toBeTruthy();
    expect(ask("What did chess_fan_99 do in 2026?", [], { email: "chess_fan_99@example.com" })).toBeTruthy();
  });
  test("without anything known, only addresses are refused", () => {
    expect(ask("When did Ada Lovelace publish her notes?", [], {})).toBeUndefined();
    expect(ask("Who is a@b.com?", [], {})).toBeTruthy();
  });
});

describe("their notes stay here", () => {
  const note = "Every natural number greater than one is either a prime or a product of primes,\nand that product is unique up to order. My sister said so on Tuesday.";
  test("twelve words in a row are a copy, whatever the case and the marks", () => {
    expect(ask("natural number greater than ONE is either a prime, or a product (of primes)", [note])).toContain("word for word");
    expect(ask("primes and that product is unique up to order my sister said so", [note])).toBeTruthy();
  });
  test("a question of one's own about the same thing goes out", () => {
    expect(ask("Who first proved that every natural number is a unique product of primes?", [note])).toBeUndefined();
    expect(ask("Unique factorisation", ["Unique factorisation"])).toBeUndefined();
  });
  test("also in a script without spaces", () => {
    const chinese = "每个大于一的自然数要么是素数要么是若干素数的乘积而且这个乘积在不计次序时是唯一的";
    expect(ask("大于一的自然数要么是素数要么是若干素数的乘积而且这个乘积", [chinese])).toBeTruthy();
    expect(ask("素数定理是谁证明的？", [chinese])).toBeUndefined();
  });
});

test("a web address isn't a question", () => {
  expect(ask("Summarise https://docs.example.com/d/secret-key")).toContain("without a web address");
  expect(ask("What does www.example.com say?")).toContain("without a web address");
  expect(ask("When was Node.js 26 released?")).toBeUndefined();
});
