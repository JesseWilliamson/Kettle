import { expect, test } from "vitest";
import { sayNumbers, year } from "./numbers";

test.each([
  ["It has 3 roots, not 21.", "It has three roots, not twenty-one."],
  ["About 1,000,000 people", "About one million people"],
  ["1,234,567", "one million two hundred and thirty-four thousand five hundred and sixty-seven"],
  ["1005", "one thousand and five"],
  ["Pi is 3.14159.", "Pi is three point one four one five nine."],
  ["at -5 or −2.5", "at minus five or minus two point five"],
  ["It costs $1,000,000.", "It costs one million dollars."],
  ["It costs $5 or $10.50.", "It costs five dollars or ten dollars and fifty cents."],
  ["$1, £0.99, €2.5 million, $3bn", "one dollar, ninety-nine pence, two point five million euros, three billion dollars"],
  ["In 1905 he wrote it.", "In nineteen oh five he wrote it."],
  ["from 1914–1918", "from nineteen fourteen to nineteen eighteen"],
  ["the 1990s and 2000s", "the nineteen nineties and two thousands"],
  ["1984 people", "one thousand nine hundred and eighty-four people"],
  ["on 26 December 2026", "on the twenty-sixth of December, twenty twenty-six"],
  ["on December 26, 2026.", "on December twenty-sixth, twenty twenty-six."],
  ["by 2026-12-03", "by December third, twenty twenty-six"],
  ["at 3:30, 10:05 or 9:00", "at three thirty, ten oh five or nine o’clock"],
  ["mixed 2:1", "mixed two to one"],
  ["the 1st, 2nd, 12th and 20th", "the first, second, twelfth and twentieth"],
  ["1/2 of it, 3/4 or 7/12", "one half of it, three quarters or seven over twelve"],
  ["5% of 1 km", "five percent of one kilometre"],
  ["9.81 m/s² at 60 km/h", "nine point eight one metres per second squared at sixty kilometres per hour"],
  ["20 °C is 68°F", "twenty degrees Celsius is sixty-eight degrees Fahrenheit"],
  ["12 m² and 3 cm^3", "twelve square metres and three cubic centimetres"],
  ["about 3–5 kg", "about three to five kilograms"],
  ["H₂O is 2 H and 1 O", "H two O is two H and one O"],
  ["GPT-4, H2O, v4.2 and x1", "GPT-four, H2O, v4.2 and x1"],
  ["Use heat and/or light, e.g. a lamp, etc.", "Use heat and or light, for example, a lamp, et cetera."],
  ["See Fig. 3 and Eq. 2, cf. p. 12", "See figure three and equation two, compare page twelve"],
  ["It is Dr. Euler vs. Prof. Gauss", "It is Doctor Euler versus Professor Gauss"],
  ["~5 kg & more", "about five kilograms and more"],
  ["a 3-digit number", "a three-digit number"],
  ["Das sind 5 Äpfel und 3 Birnen.", "Das sind 5 Äpfel und 3 Birnen."],
  ["phone 0123", "phone zero one two three"],
])("in words: %s", (written, said) => expect(sayNumbers(written)).toBe(said));

test("years", () => {
  expect([1066, 1900, 2000, 2007, 2010, 2026].map(year)).toEqual(["one thousand and sixty-six", "nineteen hundred", "two thousand", "two thousand and seven", "twenty ten", "twenty twenty-six"]);
});

test("what it leaves has no slash a voice could take for a sound, and it never hangs", () => {
  for (const text of ["a/b/c", "/ˈpaɪ/", "1//2", "1/2/3", "https/x", "$", "$$5", "5:5:5", "1,2,3", "1.2.3.4", "--5", "9".repeat(40), "1,".repeat(500)]) expect(sayNumbers(text)).not.toContain("/");
});
