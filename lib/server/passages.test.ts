import { expect, test } from "vitest";
import { notePassages, sharedWith } from "./passages";

const sample =
  "# Light\n\nLight travels at 299,792 km/s.\nIt has *no* mass.\n\n## Colours\nRed has the longest waves.\n\n- one\n- two\n\n  more\n\n> [!tip] Remember\n> Blue scatters more.\n\n```js\nlet a = 1;\n\nlet b;\n```\n\n$$\nE = mc^2\n\nx\n$$\n\n---\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n1. First\n2. Second #tag\n\nSee [[Prisms|this note]].\r\n\r\nThe end";

test("passages have the fingerprints they had when notes were first read: others would all be read again, for money", () => {
  expect(notePassages(sample).map((p) => [p.fp, p.section, p.body.slice(0, 12)])).toEqual([
    ["7ed92372b26ed46d", "Light", "Light travel"],
    ["f0eae3aec7d0167b", "Light › Colours", "Red has the "],
    ["2086e2bdb07aa7a5", "Light › Colours", "- one\n- two"],
    ["187897ce0afcf20b", "Light › Colours", "more"],
    ["8057a27ceef3e721", "Light › Colours", "> [!tip] Rem"],
    ["2d6f4784a51e8a72", "Light › Colours", "```js\nlet a "],
    ["fda4b34737bd222d", "Light › Colours", "$$\nE = mc^2\n"],
    ["397252c92102f8ca", "Light › Colours", "| a | b |\n|-"],
    ["c278bcc110e46bd8", "Light › Colours", "1. First\n2. "],
    ["304edf9d45bd116a", "Light › Colours", "See [[Prisms"],
    ["9ed608538508dad5", "Light › Colours", "The end"],
  ]);
});

test("properties, pictures and arrangement are no words, and what is arranged reads as before", () => {
  const bodies = (text: string) => notePassages(text).map((p) => [p.section, p.body]);
  expect(bodies("---\ntags: [a]\nauthor: B\n---\n\nOne.\n\n![[pic_Abcdefgh1234.png|320]]\n\n[TOC]")).toEqual([["", "One."]]);
  const [plain] = notePassages("One.\n\nTwo.");
  const inside = notePassages("> [!columns]\n> > [!column]\n> > One.\n>\n> > [!column]\n> > Two.");
  expect(inside.map((p) => p.body)).toEqual(["One.", "Two."]);
  expect(inside[0].fp).toBe(plain.fp);
  expect(bodies("> [!toggle]- Why\n> Because.")).toEqual([["", "Why"], ["Why", "Because."]]);
  expect(notePassages("<!-- page 3 -->\n\nOne.\n\n<!-- page 4, from the picture -->\n\nTwo.").map((p) => p.page)).toEqual([3, 4]);
});

test("a copy is known from the note it was made of, but a short passage alone isn't", () => {
  const all = notePassages("One.\n\nTwo.\n\nThree.\n\n" + "Long words. ".repeat(30));
  const holds = (known: number[]) => (note: string, fp: string) => note === "a" && known.some((i) => all[i].fp === fp);
  expect([...sharedWith(all, all, ["a", "b"], holds([0, 1])).keys()]).toEqual([all[0].fp, all[1].fp]);
  expect(sharedWith(all, all, ["a", "b"], holds([0])).size).toBe(0);
  expect([...sharedWith(all, all, ["a", "b"], holds([3])).keys()]).toEqual([all[3].fp]);
});
