import { expect, test } from "vitest";
import { createKept } from "./again";

const second = [new Int16Array(12_000), new Int16Array(12_000)];

test("the last reply is kept, also when it is heard in parts", () => {
  const kept = createKept();
  kept.put("One.", second);
  expect(kept.has("One."), "it plays from the connection now").toBe(false);
  kept.over();
  expect(kept.get("One.")).toBe(second);
  kept.put("Two.", second);
  kept.over();
  expect([kept.has("One."), kept.has("Two.")]).toEqual([true, true]);
  // Asked for and stopped before anything came: nothing is lost.
  kept.over();
  expect(kept.has("One.")).toBe(true);
  kept.put("Another reply.", second);
  kept.over();
  expect([kept.has("One."), kept.has("Another reply.")]).toEqual([false, true]);
});

test("a long one is kept only as far as there is room", () => {
  const kept = createKept(3 * 24_000);
  for (const text of ["1", "2", "3", "4", "5"]) kept.put(text, second);
  kept.over();
  expect(["1", "2", "3", "4", "5"].filter(kept.has)).toEqual(["1", "2", "3"]);
  kept.get("1");
  kept.put("4", second);
  kept.over();
  expect(["1", "2", "3", "4"].filter(kept.has), "its beginning is what is heard again first").toEqual(["1", "2", "3"]);
});
