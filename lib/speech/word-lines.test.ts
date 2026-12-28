import { expect, test } from "vitest";
import { finds, readLines } from "./word-lines";

test("one a line, with what it means or without", () => {
  expect(readLines("cà phê = coffee\nphở\n\n  xin chào =  hello; hi  \n")).toEqual({
    words: [{ word: "cà phê", meaning: "coffee" }, { word: "phở" }, { word: "xin chào", meaning: "hello; hi" }],
    unread: [],
  });
});
test("lists as they come from elsewhere", () => {
  expect(readLines("1. sữa\tmilk\tnoun\r\n- nước – water\n• đường: sugar\n2) một - one\ntôi (I, me)\n你好：hello\nđi, đến; về").words).toEqual([
    { word: "sữa", meaning: "milk" },
    { word: "nước", meaning: "water" },
    { word: "đường", meaning: "sugar" },
    { word: "một", meaning: "one" },
    { word: "tôi", meaning: "I, me" },
    { word: "你好", meaning: "hello" },
    { word: "đi" },
    { word: "đến" },
    { word: "về" },
  ]);
  expect(readLines("sữa,milk\ncà phê, coffee").words).toEqual([{ word: "sữa", meaning: "milk" }, { word: "cà phê", meaning: "coffee" }]);
  // A dash inside a word is part of it.
  expect(readLines("tic-tac = tick-tock").words).toEqual([{ word: "tic-tac", meaning: "tick-tock" }]);
});
test("the same word twice counts once, with its meaning", () => {
  expect(readLines("Phở\nphở = noodle soup\nphở = soup").words).toEqual([{ word: "phở", meaning: "noodle soup" }]);
  expect(readLines("phở".normalize("NFD")).words).toEqual([{ word: "phở" }]);
});
test("lines that nothing can be made of are given back", () => {
  const story = "Hôm nay trời đẹp quá nên chúng mình đi uống cà phê ở gần Hồ Gươm rồi về nhà và đi ngủ";
  expect(readLines(`= coffee\n12\n sữa\n${story}\n???`)).toEqual({ words: [{ word: "sữa" }], unread: ["= coffee", "12", story, "???"] });
});
test("a search goes by the letters, and by the marks when it has some", () => {
  expect(["sữa", "sửa", "đường"].filter((word) => finds("sua")(word))).toEqual(["sữa", "sửa"]);
  expect(["sữa", "sửa"].filter((word) => finds("sữa")(word))).toEqual(["sữa"]);
  expect(finds("DUONG")("Đường", undefined)).toBe(true);
  expect(finds("coff")("cà phê", "Coffee")).toBe(true);
  expect(finds("한")("한국", "Korea")).toBe(true);
  expect(finds("")("anything")).toBe(true);
});
