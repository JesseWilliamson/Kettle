import { expect, test } from "vitest";
import { plain } from "./markdown";

test("a page on the web and a proposition can stand next to each other", () => {
  const listed = [{ id: "w_Source000001", title: "Greetings", url: "https://example.com/a", site: "example.com" }];
  expect(plain('Primes [[w_Source000001]] and [[n_Greeting0001]].', () => ({ name: "Greetings go by age" }) as any, { listed })).toBe(
    "Primes [1] and Greetings go by age.\n\nSources\n1. Greetings, https://example.com/a",
  );
});
