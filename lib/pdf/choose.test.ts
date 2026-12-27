// Which pages of a long PDF are read, what that costs, and whether a page that
// was written down is the page.
import { expect, test } from "vitest";
import { about, parsePages, partsOf, readingCost, writePages } from "./choose";
import { faithful } from "./import";

test("pages are read as people write them, and written the same way", () => {
  expect(parsePages("1–3, 7", 20)).toEqual([1, 2, 3, 7]);
  expect(parsePages(" 5 - 6;2 9", 20)).toEqual([2, 5, 6, 9]);
  expect(parsePages("18-", 20)).toEqual([18, 19, 20]);
  expect(parsePages("-2", 20)).toEqual([1, 2]);
  expect(parsePages("3-3,3", 20)).toEqual([3]);
  expect(parsePages("15-40", 20), "to the end at most").toEqual([15, 16, 17, 18, 19, 20]);
  expect(parsePages("", 20)).toEqual([]);
  for (const wrong of ["0", "21", "7-3", "one", "1-2-3", "-", "1.5"]) expect(parsePages(wrong, 20), wrong).toBeNull();
  expect(writePages([9, 1, 2, 3, 5])).toBe("1–3, 5, 9");
  expect(parsePages(writePages([1, 2, 3, 5, 9]), 20)).toEqual([1, 2, 3, 5, 9]);
});

test("chapters are the top of the outline, each up to the next one", () => {
  const book = [
    { title: "Rings", page: 5, level: 1 },
    { title: "Ideals", page: 7, level: 2 },
    { title: "Fields", page: 12, level: 1 },
  ];
  expect(partsOf(book, 20)).toEqual([
    { title: "Before the first chapter", from: 1, to: 4 },
    { title: "Rings", from: 5, to: 11 },
    { title: "Fields", from: 12, to: 20 },
  ]);
  // A single title over everything isn't a chapter: those below it are.
  expect(partsOf([{ title: "The book", page: 1, level: 1 }, { title: "Rings", page: 1, level: 2 }, { title: "Fields", page: 9, level: 2 }], 20).map((p) => p.title)).toEqual(["Rings", "Fields"]);
  expect(partsOf([], 20)).toEqual([]);
});

test("the price is the one agreed: 7 cents for 15 pages, 13 with the facts checked", () => {
  const page = { chars: 15 * 3000, pictures: 0 };
  expect(readingCost({ ...page, facts: false })).toBeCloseTo(0.07, 5);
  expect(readingCost({ ...page, facts: true })).toBeCloseTo(0.13, 5);
  expect(about(readingCost({ chars: 300 * 3000, pictures: 300, facts: true }))).toBe("about $2.90");
  expect(about(0.001)).toBe("less than 1¢");
  expect(about(0.42)).toBe("about 40¢");
});

test("a page that says something else than its letters isn't taken", () => {
  const letters = "The quotient of a ring by an ideal is again a ring, whose elements are cosets. Every homomorphism factors through the quotient by its kernel, uniquely, and this property determines the quotient completely among commutative rings with unity.";
  expect(faithful("# Quotients\n\n" + letters + "\n\n$$R/I$$", letters)).toBe(true);
  expect(faithful("I can't read this page.", letters)).toBe(false);
  expect(faithful("Anything", "")).toBe(true);
});
