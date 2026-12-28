import { expect, test } from "vitest";
import { stillIn } from "./said";

const say = (text: string, at = 0) => text.split(" ").map((text, i) => ({ text, at: at + i * 300 }));
const told = (text: string, ...pieces: ReturnType<typeof say>[]) => stillIn(pieces, text)?.map((w) => w.text).join(" ");

test("what was dictated is told as it was sent, with when it was said", () => {
  const said = say("this bit here is where i got stuck");
  expect(stillIn([said], "This bit here is where I got stuck.")).toEqual(said.map((w, i) => ({ ...w, text: ["This", "bit", "here", "is", "where", "I", "got", "stuck."][i] })));
  expect(told("Look: this bit here (b) is where I got stuck, I think", said)).toBe("this bit here is where I got stuck,");
});

test("what somebody took out again isn't", () => {
  const said = say("this is stupid but this bit here is where I got stuck");
  const left = stillIn([said], "this bit here is where I got stuck")!;
  expect(left.map((w) => w.text).join(" ")).toBe("this bit here is where I got stuck");
  expect(left.at(-1)!.at).toBe(said.at(-1)!.at);
  expect(told("so this side is long", say("so this side um is is long"))).toBe("so this side is long");
  // A word that is gone here stands further on, and doesn't take the ones between with it.
  expect(told("angle at the bottom is what I mean by the angle", say("the angle at the bottom is what I mean"))).toBe("angle at the bottom is what I mean");
});

test("with most of it gone, or none, the text is typed", () => {
  const said = say("one two three four five six");
  expect(told("one two three", said)).toBe("one two three");
  expect(told("one two is all that I kept", said)).toBeUndefined();
  expect(told("", said)).toBeUndefined();
  expect(told("typed", [])).toBeUndefined();
  expect(stillIn([], "typed")).toBeUndefined();
});

test("two pieces, the second put in front of the first, in the order they were said", () => {
  expect(told("before that the slope is two", say("the slope is two"), say("before that", 9000))).toBe("the slope is two before that");
  expect(told("yes yes", say("yes"), say("yes", 9000))).toBe("yes yes");
});

test("a long text takes no time", () => {
  const long = Array.from({ length: 5000 }, (_, i) => "w" + (i % 700)).join(" ");
  const began = performance.now();
  expect(stillIn([say(long)], "First. " + long)).toHaveLength(1000);
  expect(performance.now() - began).toBeLessThan(1000);
});
