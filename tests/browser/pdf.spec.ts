// PDFs in the Library: their text is taken out in the browser by the real
// pdf.js, from files made in ../support/pdf.ts.
import type { Page } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
import { pagesOf } from "../../lib/pdf/pages";
import { sourceId } from "../support/account";
import { expect, noOverflow, test } from "../support/app";
import { lines, makePdf, type PdfOptions, type PdfPage } from "../support/pdf";

const prose = ["The river carries sand from the hills to the wide flat coast", "and leaves it there when the water slows near the open sea.", "Every spring the banks move a little and the fields are wet."];
const text = (n: number, from = 0) => Array.from({ length: n }, (_, i) => prose[(i + from) % 3]);
/** Pages that begin alike would have a running head. */
const plain = (heading: string, from = 0): PdfPage => ({ marks: [{ text: heading, x: 60, y: 60, size: 16, font: "Test-Bold" }, ...lines(text(12, from), 60, 90)] });
/** Letters of the fonts TeX sets formulas in. */
const formulas = (): PdfPage => ({
  marks: [
    ...lines(text(6), 60, 60),
    ...[200, 240, 280].flatMap((y) => [..."xαωλ∂"].map((c, i) => ({ text: c, x: 200 + i * 12, y, font: i % 2 ? "CMMI10" : "CMSY10" }))),
  ],
});
const scan: PdfPage = { images: [{ x: 20, y: 20, width: 555, height: 800 }] };
const pdf = (name: string, what: PdfOptions | PdfPage[]) => ({ name, mimeType: "application/pdf", buffer: makePdf(Array.isArray(what) ? { pages: what } : what) });
const choose = (page: Page, ...files: { name: string; mimeType: string; buffer: Buffer }[]) => page.getByLabel("Choose files to import").setInputFiles(files);
/** The agents at work, in the sidebar. */
const activity = (page: Page) => page.getByRole("region", { name: "Activity" });
const here = (db: any) => pagesOf(db.imports.at(-1).text).map((p) => p.page);
const book = (n = 60): PdfOptions => ({
  pages: Array.from({ length: n }, (_, i) => plain(`Section ${i + 1}`, i)),
  outline: [{ title: "Springs", page: 3 }, { title: "Deltas", page: 21 }, { title: "Seas", page: 41 }],
});

test("a PDF is read page by page, and what it says leads to its page", async ({ open }) => {
  const asked: string[] = [];
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  const { page, ui, db } = await open({
    at: "/library",
    clock: "flow",
    routes: {
      "/v2/pdf/page": async (db: any, input: any) => {
        db.pages.push(input);
        await held;
        return [200, { text: (input.letters ?? "From the scan.") + "\n\n$$e^{i\\pi} + 1 = 0$$", done: true }];
      },
    },
  });
  page.on("request", (r) => asked.push(new URL(r.url()).pathname));
  await page.getByRole("heading", { level: 1, name: "Library" }).waitFor();
  await choose(page, { name: "Notes.md", mimeType: "", buffer: Buffer.from("- Water is wet.") });
  await page.getByRole("heading", { name: "1 file imported" }).waitFor();
  expect(asked.filter((p) => p.includes("pdf")), "nothing of it is loaded before the first PDF").toEqual([]);
  await page.getByRole("button", { name: "Done" }).click();

  await choose(page, pdf("Rivers.pdf", [plain("Rivers"), formulas(), plain("Deltas", 1), scan]));
  const queue = page.getByRole("region", { name: "Importing 1 of 1" });
  await queue.getByText("Formulas and pictures, 1 of 2").waitFor();
  await page.clock.runFor(1000);
  await expect(activity(page).getByRole("link", { name: "PDF reader" })).toContainText("writing down 1 of 2");
  release();
  await page.getByRole("heading", { name: "1 file imported" }).waitFor();
  expect(asked.filter((p) => /pdf\.(worker\.)?min\.mjs$/.test(p)).length).toBeGreaterThanOrEqual(2);

  const { path, text, pdf: about } = db.imports.at(-1);
  expect([path, about.pages, about.lost]).toEqual(["Rivers.pdf", 4, undefined]);
  expect(about.hash).toMatch(/^[0-9a-f]{64}$/);
  expect(text).toMatch(/^<!-- page 1 -->\n\n# Rivers\n\nThe river carries sand from the hills to the wide flat coast and leaves it there/);
  expect(text).toContain("<!-- page 2, from the picture -->");
  expect(pagesOf(text).map((p) => [p.page, p.fromPicture])).toEqual([[1, false], [2, true], [3, false], [4, true]]);
  // The formulas' page goes with its letters; a scan has none to send.
  expect(db.pages.map((p: any) => !!p.letters).sort()).toEqual([false, true]);
  for (const { picture } of db.pages) expect(Buffer.from(picture, "base64").subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));

  // The graph builder goes on from there.
  await expect(async () => {
    await page.clock.runFor(3000);
    await expect(ui.row("Rivers.pdf").getByText("3 propositions")).toBeVisible({ timeout: 100 });
  }).toPass();
  await ui.row("Rivers.pdf").getByRole("link").first().click();
  const last = page.getByRole("region", { name: "Page 4" });
  await expect(last.getByText("Page 4 · written down from its picture")).toBeAttached();
  await expect(page.getByRole("region", { name: "Page 1" }).getByRole("heading", { name: "Rivers" })).toBeVisible();
  await expect(page.getByText("<!--")).toHaveCount(0);
  await expect(last.locator(".katex").first()).toBeAttached();
  const link = page.getByRole("region", { name: "In your graph" }).getByRole("link", { name: "Page 2" });
  await expect(link).toHaveText("p. 2");
  const top = () => page.getByRole("region", { name: "Page 2" }).evaluate((el) => el.getBoundingClientRect().top);
  expect(await top()).toBeGreaterThan(400);
  await link.click();
  await expect.poll(top).toBeLessThan(120);
  // Its address leads there as well, from anywhere.
  expect(new URL(page.url()).hash).toBe("#page-2");
  await page.reload();
  await expect.poll(top).toBeLessThan(120);
});

for (const phone of [false, true])
  test(`a long PDF asks how much of it to read${phone ? ", on a phone" : ""}`, async ({ open }) => {
    const { page, db } = await open({ at: "/library", phone });
    await choose(page, pdf("Water.pdf", book()));
    const dialog = page.getByRole("dialog", { name: "Read “Water.pdf”?" });
    await dialog.getByText(/^Reading all 60 pages costs about \d+¢\.$/).waitFor();
    expect(db.imports, "nothing is read before the answer").toEqual([]);
    await noOverflow(page);
    const pages = dialog.getByRole("textbox", { name: "Pages" });
    await expect(pages).toHaveValue("1–60");
    await expect(pages, "no keyboard before somebody wants to write").not.toBeFocused();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("heading", { name: "0 files imported, 1 cancelled" }).waitFor();
    await page.getByRole("button", { name: "Done" }).click();

    await choose(page, pdf("Water.pdf", book()));
    await pages.fill("2-");
    await expect(dialog.getByRole("checkbox", { name: /Before the first chapter/ })).toHaveJSProperty("indeterminate", true);
    await pages.fill("70");
    await expect(dialog.getByRole("alert")).toHaveText("Write pages from 1 to 60, such as 1–20, 35.");
    await expect(dialog.getByRole("button", { name: "Read" })).toBeDisabled();
    await pages.fill("");
    await dialog.getByRole("checkbox", { name: /Deltas/ }).check();
    await expect(pages).toHaveValue("21–40");
    await dialog.getByRole("button", { name: "Read 20 pages" }).click();
    await page.getByRole("heading", { name: "1 file imported" }).waitFor();
    expect(here(db)).toEqual(Array.from({ length: 20 }, (_, i) => 21 + i));
    expect(db.imports[0].text).toContain("<!-- page 21 -->\n\n# Section 21");
    await page.getByRole("button", { name: "Done" }).click();

    // The rest can follow later, and is added to what is here.
    await choose(page, pdf("Water (1).pdf", book()));
    await page.getByRole("heading", { name: "1 file imported" }).waitFor();
    expect(db.imports.at(-1).path).toBe("Water.pdf");
    expect(here(db)).toEqual(Array.from({ length: 60 }, (_, i) => 1 + i));
    await page.getByRole("button", { name: "Done" }).click();
    await choose(page, pdf("Water.pdf", book()));
    await page.getByRole("heading", { name: "Nothing new to import" }).waitFor();
    await page.getByText("Already in your Library").waitFor();
    expect(db.imports).toHaveLength(2);
  });

test("several PDFs that are long together are asked about once", async ({ open }) => {
  const { page, db } = await open({ at: "/library" });
  const zip = zipSync({ "Course/One.pdf": makePdf(book(25)), "Course/Two.pdf": makePdf({ pages: book(24).pages }), "Course/Read me.md": strToU8("Read me.") });
  await choose(page, { name: "Course.zip", mimeType: "application/zip", buffer: Buffer.from(zip) });
  const dialog = page.getByRole("dialog", { name: "Read these 2 PDFs?" });
  await dialog.getByText(/^Reading 49 pages costs about/).waitFor();
  await dialog.getByRole("checkbox", { name: /One\.pdf/ }).uncheck();
  await dialog.getByRole("button", { name: "Read 24 pages" }).click();
  await page.getByRole("heading", { name: "2 files imported, 1 cancelled" }).waitFor();
  expect(db.imports.map((i: any) => i.path)).toEqual(["Read me.md", "Two.pdf"]);
});

test("a password opens a protected PDF and stays in the browser", async ({ open }) => {
  const sent: string[] = [];
  const { page, db } = await open({ at: "/library" });
  page.on("request", (r) => sent.push(r.url() + (r.postData() ?? "")));
  const secret = pdf("Secret.pdf", { pages: [plain("Hidden springs")], password: "sandstone" });
  await choose(page, secret);
  const dialog = page.getByRole("dialog", { name: "“Secret.pdf” is protected" });
  const field = dialog.getByLabel("Password of the PDF");
  await expect(field).toBeFocused();
  await field.fill("mudstone");
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("alert")).toHaveText("That password didn’t open it.");
  await field.fill("sandstone");
  await dialog.getByRole("button", { name: "Open" }).click();
  await page.getByRole("heading", { name: "1 file imported" }).waitFor();
  expect(db.imports[0].text).toContain("# Hidden springs");
  expect(sent.join("\n")).not.toMatch(/sandstone|mudstone/);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("stone");
  // Without the password it is left alone.
  await page.getByRole("button", { name: "Done" }).click();
  await choose(page, { ...secret, buffer: makePdf({ pages: [plain("Other")], password: "sandstone" }) });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("heading", { name: "0 files imported, 1 cancelled" }).waitFor();
});

test("a PDF that is damaged or empty says so, and the others are read", async ({ open }) => {
  const { page, db } = await open({ at: "/library", clock: "flow" });
  const whole = makePdf({ pages: [plain("Rivers")] });
  await choose(page, { name: "Broken.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 and nothing else") }, { name: "Nothing.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(0) }, pdf("Blank.pdf", [{}]), { name: "Rivers.PDF", mimeType: "", buffer: whole });
  await page.getByRole("heading", { name: "1 file imported, 2 failed" }).waitFor();
  const queue = page.getByRole("region", { name: "1 file imported, 2 failed" });
  await queue.getByText("This PDF is damaged and couldn’t be opened.").waitFor();
  await queue.getByText("There’s nothing to read in this PDF.").waitFor();
  await queue.getByText("Skipped 1 file").click();
  await queue.getByText("Empty", { exact: true }).waitFor();
  expect(db.imports.map((i: any) => i.path)).toEqual(["Rivers.PDF"]);
  // It is said in the sidebar too, until it is put away.
  await page.clock.runFor(1000);
  await activity(page).getByRole("button", { name: "Dismiss: Blank.pdf" }).click();
  await page.clock.runFor(1000);
  await expect(activity(page).getByText("PDF reader")).toHaveCount(0);
});

test("what was written down before the connection went, or the tab was closed, isn't asked for again", async ({ open }) => {
  let working = 1;
  const asked: string[] = [];
  const { page, db } = await open({
    at: "/library",
    clock: "flow",
    allowErrors: [/ERR_/, /503/],
    routes: {
      "/v2/pdf/page": async (_: any, { letters, picture }: any) => {
        asked.push(picture);
        if (working-- <= 0) return [503, { error: "The model is busy." }];
        return [200, { text: letters, done: true }];
      },
    },
  });
  const paper = pdf("Waves.pdf", [formulas(), { marks: [...formulas().marks!, { text: "Second page", x: 60, y: 400 }] }]);
  await choose(page, paper);
  await expect(async () => {
    await page.clock.runFor(1000);
    await expect(page.getByRole("heading", { name: "1 file imported" })).toBeVisible({ timeout: 100 });
  }).toPass();
  // One page kept its letters, and says that something is missing.
  await page.getByText(/^Page \d has formulas or pictures that couldn’t be written down\. Import the file again/).waitFor();
  expect(db.imports[0].pdf.lost).toHaveLength(1);
  const before = asked.length;
  working = 9;
  await page.getByRole("button", { name: "Done" }).click();
  await choose(page, paper);
  await page.getByRole("heading", { name: "1 file imported" }).waitFor();
  expect(asked.length - before, "only the missing one").toBe(1);
  expect(db.imports.at(-1).pdf.lost).toBeUndefined();
});

test("closing the tab in the middle is remembered, and the file goes on from there", async ({ open }) => {
  let hold = true;
  let asked = 0;
  const { page, db } = await open({
    at: "/library",
    allowErrors: [/ERR_/],
    routes: {
      "/v2/pdf/page": async (_: any, { letters }: any) => {
        if (++asked > 1 && hold) await new Promise(() => {});
        return [200, { text: letters, done: true }];
      },
    },
  });
  const pages = [1, 2].map((n) => ({ marks: [...formulas().marks!, { text: `Page number ${n}`, x: 60, y: 400 }] }));
  await choose(page, pdf("Waves.pdf", pages));
  await page.getByText("Formulas and pictures, 2 of 2").waitFor();
  page.on("dialog", (d) => void d.accept());
  await page.reload();
  await page.getByText("Fillament was closed while it was reading a PDF. Choose the file again to go on.").waitFor();
  expect(db.imports).toEqual([]);
  hold = false;
  const before = asked;
  await choose(page, pdf("Waves.pdf", pages));
  await page.getByRole("heading", { name: "1 file imported" }).waitFor();
  expect(asked - before).toBe(1);
  expect(here(db)).toEqual([1, 2]);
});

test("with the budget used up the text comes in without its formulas, and says so", async ({ open }) => {
  const { page, db } = await open({
    at: "/library",
    allowErrors: [/429/],
    routes: { "/v2/pdf/page": () => [429, { error: "The monthly AI budget of $20.00 is used up.", limit: "budget" }] },
  });
  await choose(page, pdf("Waves.pdf", [formulas(), plain("Words"), formulas()]));
  await page.getByText("2 pages have formulas or pictures that couldn’t be written down, because this month’s budget is used up.").waitFor();
  expect(db.imports[0].pdf.lost).toEqual([1, 3]);
  expect(db.imports[0].text).toContain("# Words");
});

test("what goes wrong with a file shows on a phone, and stopping keeps nothing half done", async ({ open }) => {
  const { page, db } = await open({ at: "/library", phone: true, routes: { "/v2/pdf/page": () => new Promise(() => {}) } });
  await choose(page, pdf("Waves.pdf", [formulas()]));
  await page.getByText("Formulas and pictures, 1 of 1").waitFor();
  await noOverflow(page);
  await page.getByRole("button", { name: "Stop" }).click();
  await page.getByRole("heading", { name: "0 files imported, 1 cancelled" }).waitFor();
  expect(db.imports).toEqual([]);
  expect(await page.evaluate((id) => document.body.textContent!.includes(id), sourceId("Waves.pdf"))).toBe(false);
});
