import { expect, test } from "vitest";
import { greeting } from "./greeting";

const at = (hour: number) => new Date(2026, 0, 5, hour, 59);

test("the greeting follows the clock and uses a first name", () => {
  expect([4, 5, 11, 12, 17, 18, 23].map((h) => greeting("Ada Lovelace", at(h)).split(",")[0].slice(5))).toEqual([
    "evening", "morning", "morning", "afternoon", "afternoon", "evening", "evening",
  ]);
  expect(greeting("Ada Lovelace", at(9))).toBe("Good morning, Ada");
  expect(greeting("josé", at(9))).toBe("Good morning, José");
});

test("the start of an address is no name", () => {
  for (const name of ["", "ada.lovelace", "ada99", "ada_l"]) expect(greeting(name, at(9))).toBe("Good morning");
});
