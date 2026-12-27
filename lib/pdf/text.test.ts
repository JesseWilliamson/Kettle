// What a PDF's pages say, from letters to Markdown, with small PDFs made in
// tests/support/pdf.ts and read by the real pdf.js.
import { expect, test } from "vitest";
import * as lib from "pdfjs-dist/legacy/build/pdf.mjs";
import { lines, makePdf, type Mark, type PdfOptions, type PdfPage } from "@/tests/support/pdf";
import { joinWords } from "./layout";
import { chapters, options, rawPage } from "./open";
import { joinPages, pageAt, pagesOf, withoutMarks } from "./pages";
import { textOf } from "./text";

const root = process.cwd() + "/node_modules/pdfjs-dist/";
const open = (pdf: Buffer, password?: string) => lib.getDocument({ data: new Uint8Array(pdf), password, verbosity: 0, ...options(root) }).promise;
async function read(what: PdfOptions | PdfPage[]) {
  const doc = await open(makePdf(Array.isArray(what) ? { pages: what } : what));
  const raw = [];
  for (let n = 1; n <= doc.numPages; n++) raw.push(await rawPage(lib as never, await doc.getPage(n)));
  return textOf(raw, await chapters(doc as never));
}
const page = async (...marks: (Mark | Mark[])[]) => (await read([{ marks: marks.flat() }]))[0];
// Sixty letters of ten points fill a line of 300.
const filler = (n: number) =>
  Array.from({ length: n }, (_, i) => ["The river carries sand from the hills to the wide flat coast", "and leaves it there when the water slows near the open sea.", "Every spring the banks move a little and the fields are wet"][i % 3]);

test("two columns are read one after the other, below a title over both", async () => {
  const left = ["Water runs downhill and takes what", "is loose with it. Sand travels far", "and stones stay near the mountains", "where they broke from the rock. The", "finest mud goes furthest of all and", "settles only where the water rests."];
  const right = ["A delta grows where a river meets a", "calm sea. Its arms change their way", "whenever one of them is filled with", "sand. People who live there build on", "ground that was water not long ago", "and that may be water once again."];
  const { text, why } = await page({ text: "Rivers and their sand", x: 190, y: 60, size: 18, font: "Test-Bold" }, lines(left, 60, 110), lines(right, 310, 110));
  expect(why).toBeUndefined();
  expect(text).toBe(
    "# Rivers and their sand\n\n" +
      "Water runs downhill and takes what is loose with it. Sand travels far and stones stay near the mountains where they broke from the rock. The finest mud goes furthest of all and settles only where the water rests.\n\n" +
      "A delta grows where a river meets a calm sea. Its arms change their way whenever one of them is filled with sand. People who live there build on ground that was water not long ago and that may be water once again.",
  );
});

test("formulas between the lines of two columns don't break them up, and are no headings", async () => {
  const row = (x: number, y: number) => [..."f=∂x∂y"].map((c, i) => ({ text: c, x: x + i * 16, y, size: 13, font: "CMMI10" }));
  const side = (x: number, name: string) => [...lines([`The ${name} column begins with some words`, "that go on over two lines of the page."], x, 100), ...row(x + 40, 140), ...row(x + 40, 160), ...row(x + 40, 180), ...lines(["Below its formula it says something else", `and then the ${name} column is at its end.`], x, 210)];
  const { text } = await page(side(60, "left"), side(310, "right"));
  expect(text.indexOf("left column is at its end")).toBeLessThan(text.indexOf("The right column begins"));
  expect(text).not.toContain("#");
});

test("a sentence that a column's end interrupts goes on", async () => {
  const left = ["Water runs downhill and takes what", "is loose with it. Sand travels far", "and stones stay near the mountains", "where they broke from the rock. The"];
  const right = ["finest mud goes furthest of all and", "settles only where the water rests.", "A delta grows where a river meets a", "calm sea. Its arms change their way."];
  expect((await page(lines(left, 60, 110), lines(right, 310, 110))).text).toContain("broke from the rock. The finest mud goes furthest");
});

test("divided words are one again, and hyphens of their own stay", async () => {
  const { text } = await page(lines(["Reading a page takes some under-", "standing. An interesting ques-", "tion is whether a well-", "known word keeps its long-", "term hyphen. Another is long and"], 60, 100), lines(["another term of understanding."], 60, 160));
  expect(text).toContain("some understanding. An interesting question is whether a well-known word keeps its long-term hyphen.");
  expect(joinWords("Kraft-", "Wärme")).toBe("Kraft-Wärme");
  expect(joinWords("soft\u00ad", "ware")).toBe("software");
  expect(joinWords("流れる水は", "低い所へ行く")).toBe("流れる水は低い所へ行く");
});

test("running heads and page numbers go, and what only looks like them stays", async () => {
  const pages = Array.from({ length: 6 }, (_, i): PdfPage => ({
    marks: [
      { text: i % 2 ? `Rivers of the north   ${i + 11}` : `${i + 11}   A. Example`, x: 60, y: 40, size: 9 },
      { text: `Exercise ${i + 1}`, x: 60, y: 80, size: 14, font: "Test-Bold" },
      ...lines(filler(4), 60, 110),
      { text: `In ${1900 + i} the river was measured.`, x: 60, y: 300 },
      { text: String(i + 11), x: 290, y: 810, size: 9 },
    ],
  }));
  const read1 = await read(pages);
  for (const [i, { text }] of read1.entries()) {
    expect(text).not.toMatch(/Rivers of the north|A\. Example/);
    expect(text).not.toMatch(new RegExp(`^${i + 11}$`, "m"));
    expect(text).toMatch(new RegExp(`^# Exercise ${i + 1}$`, "m"));
    expect(text).toContain(`In ${1900 + i} the river`);
  }
});

test("headings get their ranks from their size, their weight and the outline", async () => {
  const marks = [
    { text: "A short book", x: 60, y: 60, size: 20 },
    ...lines(filler(3), 60, 100),
    { text: "1 Beginnings", x: 60, y: 160, size: 14, font: "Test-Bold" },
    ...lines(filler(3), 60, 190),
    { text: "1.1 Details", x: 60, y: 250, font: "Test-Bold" },
    ...lines(filler(3), 60, 275),
  ];
  expect((await read([{ marks }]))[0].text.match(/^#.*$/gm)).toEqual(["# A short book", "## 1 Beginnings", "### 1.1 Details"]);
  const known = await read({ pages: [{ marks }], outline: [{ title: "1 Beginnings", page: 1 }] });
  expect(known[0].text.match(/^#.*$/gm)).toEqual(["# A short book", "# 1 Beginnings", "## 1.1 Details"]);
});

test("lists keep their marks, their depth and lines that go on", async () => {
  const { text } = await page(
    lines(["A list needs three things to be of use to anybody at all, so:"], 60, 100),
    { text: "•", x: 70, y: 116 },
    lines(["a mark in front of everything that is named in it, and room", "for lines that do not fit"], 85, 116),
    { text: "–", x: 90, y: 140 },
    { text: "a part of it,", x: 105, y: 140 },
    { text: "\uf0b7", x: 70, y: 152, font: "Symbol" },
    { text: "an end.", x: 85, y: 152 },
    lines(["1. First comes this.", "2. Then comes that."], 60, 180),
  );
  expect(text).toBe(
    "A list needs three things to be of use to anybody at all, so:\n\n- a mark in front of everything that is named in it, and room for lines that do not fit\n   - a part of it,\n- an end.\n\n1. First comes this.\n2. Then comes that.",
  );
});

test("a simple table becomes one", async () => {
  const row = (y: number, ...cells: string[]) => cells.map((text, i) => ({ text, x: 60 + i * 110, y }));
  const { text } = await page(lines(filler(3), 60, 60), { text: "Table 1: How strong things are", x: 60, y: 120 }, row(140, "Material", "Pull", "Press"), row(154, "Steel", "400", "400"), row(168, "Oak | wood", "90", "50"), lines(filler(3), 60, 200));
  expect(text).toContain("Table 1: How strong things are\n\n| Material | Pull | Press |\n| --- | --- | --- |\n| Steel | 400 | 400 |\n| Oak \\| wood | 90 | 50 |\n\nThe river");
});

test("code keeps its lines, and notes stand at the end of their page", async () => {
  const { text } = await page(
    lines(["The program below adds what it is given, one after the other", "and says how much it was."], 60, 100),
    { text: "1", x: 186, y: 108, size: 6 },
    lines(["for n in numbers:", "    total += n"], 60, 140, { font: "TestMono-Regular" }),
    lines(["Nothing else is needed to add as many numbers as you please."], 60, 190),
    { text: "1", x: 60, y: 757, size: 5 },
    lines(["In no unit."], 65, 760, { size: 8 }),
  );
  expect(text).toBe("The program below adds what it is given, one after the other and says how much it was.¹\n\n```\nfor n in numbers:\n    total += n\n```\n\nNothing else is needed to add as many numbers as you please.\n\n¹ In no unit.");
});

test("ligatures, accents and other scripts come out whole", async () => {
  const { text } = await page(
    lines(["The ﬁrst oﬃce ﬂoor has a caf´e."], 60, 100),
    lines(["Tiếng Việt: cầu Long Biên dài hơn hai ki-lô-mét."], 60, 130),
    lines(["Река течёт к морю и несёт песок."], 60, 160),
    lines(["河は海へ流れる。"], 60, 190),
    lines(["H", "2"].slice(0, 1), 60, 220),
    { text: "2", x: 65, y: 222, size: 6 },
    { text: "O boils at 100 °C at 10", x: 68, y: 220 },
    { text: "5", x: 183, y: 216, size: 6 },
    { text: "Pa.", x: 191, y: 220 },
  );
  for (const said of ["The first office floor has a café.", "Tiếng Việt: cầu Long Biên dài hơn hai ki-lô-mét.", "Река течёт к морю и несёт песок.", "河は海へ流れる。", "H₂O boils at 100 °C at 10⁵ Pa."]) expect(text).toContain(said);
});

test("what would mean something to Markdown is marked as text", async () => {
  const { text } = await page(lines(["1987. It cost $5 and then $7."], 60, 100), lines(["# not a heading"], 60, 130), lines(["*so* and `so`"], 60, 160));
  expect(text).toBe("1987\\. It cost \\$5 and then \\$7.\n\n\\# not a heading\n\n\\*so\\* and \\`so\\`");
});

test("a page that is turned on its side is read all the same", async () => {
  const said = filler(4);
  const { text } = await page(said.map((line, i) => ({ text: line, x: 100 + i * 12, y: 700, angle: 90 })));
  expect(text).toBe(said.join(" "));
});

test("only pages whose text loses something are read from their picture", async () => {
  const prose = lines(filler(12), 60, 100);
  const why = async (p: PdfPage) => (await read([p]))[0].why;
  expect(await why({ marks: prose })).toBeUndefined();
  expect(await why({})).toBeUndefined();
  // One letter that stands for a number is no formula.
  expect(await why({ marks: [...prose, { text: "n", x: 60, y: 300, font: "CMMI10" }] })).toBeUndefined();
  expect(await why({ marks: [...prose, { text: "f(x)=ax+bx+c", x: 60, y: 300, font: "CMMI10" }, { text: "∫∑", x: 160, y: 300, font: "CMEX10" }] })).toBe("formulas");
  expect(await why({ marks: [...prose, { text: "𝑎𝑥 + 𝑏𝑥 + 𝑐 = ∑ 𝑦 √ 𝑧", x: 60, y: 300, font: "CambriaMath" }] })).toBe("formulas");
  expect(await why({ images: [{ x: 0, y: 0, width: 595, height: 842 }] })).toBe("scan");
  // Letters a scanner laid over its picture, unseen.
  expect(await why({ images: [{ x: 0, y: 0, width: 595, height: 842 }], marks: prose.map((m) => ({ ...m, hidden: true })) })).toBe("scan");
  // A photograph beside text is no reason.
  expect(await why({ marks: prose, images: [{ x: 60, y: 400, width: 300, height: 200 }] })).toBeUndefined();
  expect(await why({ marks: lines(Array(8).fill("\ue012\ue013\ue014 \ue015\ue016\ue017\ue018 \ue019\ue01a"), 60, 100) })).toBe("unreadable");
  expect(await why({ marks: lines(Array(12).fill("Gkhs lzx nmvt hjklw qrst bcdf ghjk lmnp"), 60, 100) })).toBe("unreadable");
  const labels = ["Sun", "Earth", "Moon", "Mars", "Venus", "Orbit", "Axis", "Pole", "Shadow"].map((text, i) => ({ text, x: 80 + ((i * 137) % 400), y: 340 + i * 40 }));
  expect(await why({ marks: [...prose, ...labels], draw: Array.from({ length: 14 }, (_, i) => `${80 + i * 10} 100 m ${400 - i * 9} 400 l S`).join("\n") })).toBe("drawing");
});

test("a sentence stays on the page where it begins", async () => {
  const [one, two, three] = await read([
    { marks: lines([...filler(3), "Whoever builds near the water should know that it will rise"], 60, 100) },
    { marks: lines(["again one day. A wall helps only as long as nobody forgets it", "and somebody repairs it."], 60, 100) },
    { marks: lines(["Another page begins here."], 60, 100) },
  ]);
  expect(one.text).toMatch(/know that it will rise again one day\.$/);
  expect(two.text).toBe("A wall helps only as long as nobody forgets it and somebody repairs it.");
  expect(three.text).toBe("Another page begins here.");
});

test("the text says where its pages begin", () => {
  const text = joinPages([
    { page: 12, text: "Twelve.\n\n<!-- page 99 -->", fromPicture: true },
    { page: 3, text: "Three." },
    { page: 4, text: "" },
  ]);
  expect(text).toBe("<!-- page 3 -->\n\nThree.\n\n<!-- page 4 -->\n\n<!-- page 12, from the picture -->\n\nTwelve.\n\n<\\!-- page 99 -->\n");
  expect(pagesOf(text).map((p) => [p.page, p.fromPicture, text.slice(p.start, p.end).trim()])).toEqual([
    [3, false, "Three."],
    [4, false, ""],
    [12, true, "Twelve.\n\n<\\!-- page 99 -->"],
  ]);
  expect(pageAt(text, text.indexOf("Three"))).toBe(3);
  expect(pageAt(text, text.indexOf("Twelve"))).toBe(12);
  expect(pageAt("No pages here", 5)).toBeUndefined();
  expect(withoutMarks(text)).toBe("Three.\n\nTwelve.\n\n<\\!-- page 99 -->");
});

test("a file's table of contents and its password", async () => {
  const pages = [{ marks: lines("One", 60, 100) }, { marks: lines("Two", 60, 100) }];
  const doc = await open(makePdf({ pages, outline: [{ title: "First, ünd", page: 1 }, { title: "Second", page: 2 }] }));
  expect(await chapters(doc as never)).toEqual([
    { title: "First, ünd", page: 1, level: 1 },
    { title: "Second", page: 2, level: 1 },
  ]);
  const locked = makePdf({ pages, password: "open me" });
  await expect(open(locked)).rejects.toMatchObject({ name: "PasswordException", code: 1 });
  await expect(open(locked, "wrong")).rejects.toMatchObject({ name: "PasswordException", code: 2 });
  expect((await open(locked, "open me")).numPages).toBe(2);
});
