import { expect, test } from "vitest";
import { arriving, plain } from "./markdown";

test("a mark that is still arriving shows only its words, piece by piece", () => {
  const whole = 'You say [xin chào](say:vi "hello") to a friend.';
  const end = whole.indexOf(") to") + 1;
  for (let i = 1; i < end; i++) expect(arriving(whole.slice(0, i))).toBe("You say xin chào".slice(0, i > 8 ? i - 1 : i));
  expect(arriving(whole.slice(0, end))).toBe(whole.slice(0, end));
  expect(arriving(whole)).toBe(whole);
});

test("other brackets stay as they are", () => {
  for (const text of ["in [0, 1", "the list a[i", "- [ ", "`[a", "```\nx = [a", "a\\[b"]) expect(arriving(text)).toBe(text);
});

test("copied text has the words of a phrase and not its mark", () => {
  expect(plain('Say [xin chào](say:vi "hello"), not [this](https://example.com).', () => undefined)).toBe("Say xin chào, not [this](https://example.com).");
});

test("a phrase, a page on the web and a proposition can stand next to each other", () => {
  const listed = [{ id: "w_Source000001", title: "Greetings", url: "https://example.com/a", site: "example.com" }];
  expect(plain('Say [xin chào](say:vi "hello") [[w_Source000001]] and [[n_Greeting0001]].', () => ({ name: "Greetings go by age" }) as any, { listed })).toBe(
    "Say xin chào [1] and Greetings go by age.\n\nSources\n1. Greetings, https://example.com/a",
  );
});
