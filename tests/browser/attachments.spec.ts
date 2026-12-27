// Files and pictures with a message: chosen, dropped, pasted, read in the
// browser, sent, looked at again and put into the Library; and the menu they
// are in, with its submenu.
import type { Page } from "@playwright/test";
import { LIMITS } from "@/lib/server/attachments";
import { readJpeg } from "@/lib/server/jpeg";
import { noteOf, sourceId } from "../support/account";
import { expect, noOverflow, test } from "../support/app";
import { lines, makePdf, type PdfPage } from "../support/pdf";
import { png, square } from "../support/png";
import { ask, heavier } from "../support/questions";

test.skip(process.env.TEST_APP === "old");

const photo = (name = "cat.png", buffer = square("#cc3311", 2000)) => ({ name, mimeType: "image/png", buffer });
const notes = { name: "notes.md", mimeType: "", buffer: Buffer.from("# Rivers\r\n\r\nThey <b>carry</b> sand.") };
const page = (text: string): PdfPage => ({ marks: lines(Array.from({ length: 12 }, (_, i) => `${text} line ${i} about the river and the sand`), 60, 90) });
const scan: PdfPage = { images: [{ x: 20, y: 20, width: 555, height: 800 }] };
const pdf = (name: string, pages: PdfPage[]) => ({ name, mimeType: "application/pdf", buffer: makePdf({ pages }) });
const choose = (page: Page, ...files: { name: string; mimeType: string; buffer: Buffer }[]) => page.getByLabel("Files and images", { exact: true }).setInputFiles(files);
const cards = (within: { getByRole: Page["getByRole"] }) => within.getByRole("list", { name: "Attached files" }).getByRole("listitem");
/** Gives the page files as another program does. */
const hand = (page: Page, event: "drop" | "paste" | "dragover", files: { name: string; mimeType: string; buffer: Buffer }[], words: Record<string, string> = {}) =>
  page.getByRole("textbox", { name: "Message", exact: true }).evaluate(
    (el, { event, files, words }) => {
      const data = new DataTransfer();
      for (const f of files) data.items.add(new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: f.mimeType }));
      for (const [type, text] of Object.entries(words)) data.setData(type, text);
      const init = { bubbles: true, cancelable: true };
      return !el.dispatchEvent(event === "paste" ? new ClipboardEvent("paste", { ...init, clipboardData: data }) : new DragEvent(event, { ...init, dataTransfer: data }));
    },
    { event, words, files: files.map((f) => ({ name: f.name, mimeType: f.mimeType, data: f.buffer.toString("base64") })) },
  );

test("a picture is made smaller, goes with the message and opens large", async ({ open }) => {
  const { page, ui, db } = await open();
  db.slowUploads = 400;
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("option", { name: "Files and images" }).click();
  await (await chooser).setFiles([photo(), notes]);
  const waiting = cards(ui.composer);
  await expect(waiting).toHaveCount(2);
  await ui.message.fill("What is this?");
  await expect(ui.send, "not before the files are up").toBeDisabled();
  await expect(waiting).toHaveText([/cat\.png.*Picture/, /notes\.md.*Text/]);
  const sent = Buffer.from((Object.values(db.files)[0] as any).picture, "base64");
  expect(readJpeg(sent, LIMITS.side)).toMatchObject({ w: 1568, h: 1568 });
  await waiting.first().getByRole("button", { name: "Open cat.png" }).click();
  await expect(page.getByRole("dialog", { name: "cat.png" }).getByRole("img", { name: "cat.png" })).toBeVisible();
  await page.keyboard.press("Escape");
  await ui.send.click();
  await ui.replies.getByText("Euclid proved").waitFor();
  expect(db.turns[0]).toMatchObject({ text: "What is this?", files: [{ name: "cat.png" }, { name: "notes.md" }] });
  await expect(cards(ui.composer)).toHaveCount(0);
  // From the server, as after coming back another day.
  await page.reload();
  const there = cards(ui.sent);
  await expect(there).toHaveCount(2);
  await expect(there.first().locator("img")).toBeVisible();
  await there.last().getByRole("button", { name: "Open notes.md" }).click();
  await expect(page.getByRole("region", { name: "Text of notes.md" })).toHaveText(/They <b>carry<\/b> sand\./);
});

test("files are dropped and pasted, taken off again, and refused in a sentence", async ({ open }) => {
  const { page, ui, db } = await open({ at: "/c/c_PrimeSeed001" });
  await hand(page, "dragover", [photo()]);
  await expect(page.getByText("Drop files to attach them")).toBeVisible();
  expect(await hand(page, "drop", [photo("dropped.png", png())])).toBe(true);
  await expect(page.getByText("Drop files to attach them")).toHaveCount(0);
  expect(await hand(page, "paste", [photo("image.png", png())])).toBe(true);
  await expect(cards(ui.composer)).toHaveText([/dropped\.png.*Picture/, /Picture\.png.*Picture/]);
  expect(await hand(page, "paste", [photo("image.png", png())], { "text/plain": "words", "text/html": "<p>words</p>" }), "words stay words").toBe(false);
  await ui.composer.getByRole("button", { name: "Remove dropped.png" }).click();
  await expect(cards(ui.composer)).toHaveCount(1);
  await expect.poll(() => Object.keys(db.files)).toHaveLength(1);
  await choose(page, { name: "app.zip", mimeType: "application/zip", buffer: Buffer.from([80, 75, 3, 4, 0, 0, 1]) });
  await page.getByText("“app.zip” can’t be attached. Pictures, PDFs and text files can.").waitFor();
  await choose(page, { name: "IMG_1.heic", mimeType: "image/heic", buffer: Buffer.from("\0\0\0\x18ftypheic\0\0\0\0more", "latin1") });
  await page.getByText("This browser can’t open “IMG_1.heic”. Save it as a JPEG or PNG and attach that.").waitFor();
  await expect(cards(ui.composer)).toHaveCount(1);
  // By itself, without a word.
  await ui.message.press("Enter");
  await expect.poll(() => db.turns).toMatchObject([{ text: "", files: [{ name: "Picture.png" }] }]);
});

test("of a PDF the text goes along, and pictures of the pages without any", async ({ open }) => {
  const { page: tab, ui, db } = await open();
  await choose(tab, pdf("Rivers.pdf", [page("First"), scan, page("Third")]));
  const card = cards(ui.composer);
  await expect(card).toHaveText(/Rivers\.pdf.*PDF · 3 pages/, { timeout: 20_000 });
  const [{ text, file, ...pages }] = Object.values<any>(db.files);
  expect(text).toMatch(/<!-- page 1 -->[^]*First line 0[^]*<!-- page 2 -->\s*<!-- page 3 -->[^]*Third/);
  expect(file).toMatchObject({ kind: "pdf", pdf: { pages: 3, lost: [2] }, scans: [2] });
  expect(Math.max(...Object.values(readJpeg(Buffer.from(pages[2], "base64"), LIMITS.side)!).slice(1).map(Number))).toBe(1568);
  await card.getByRole("button", { name: "Open Rivers.pdf" }).click();
  await expect(tab.getByRole("region", { name: "Page 1" })).toContainText("First line 3");
  await expect(tab.getByRole("region", { name: "Page 2" }).getByRole("img", { name: "Page 2" })).toBeVisible();
  await tab.keyboard.press("Escape");
  // Only when asked does it go into the Library.
  expect(db.imports).toEqual([]);
  await card.getByRole("button", { name: "Add to Library: Rivers.pdf" }).click();
  await tab.getByText("Added “Rivers.pdf” to your Library.").waitFor();
  expect(db.imports).toMatchObject([{ path: "Rivers.pdf", text, pdf: file.pdf }]);
  expect(db.sources.some((s: any) => s.id === sourceId("Rivers.pdf"))).toBe(true);
  await expect(card.getByRole("button", { name: "In your Library: Rivers.pdf" })).toBeVisible();
});

test("a file whose name the Library has already replaces that note only when asked to", async ({ open }) => {
  const { page, ui, db } = await open();
  const now = () => noteOf(db, sourceId("notes.md"))?.text;
  await choose(page, notes);
  await cards(ui.composer).getByRole("button", { name: "Add to Library: notes.md" }).click();
  await expect(cards(ui.composer).getByRole("button", { name: "In your Library: notes.md" })).toBeVisible();
  const first = now();
  // Another file of that name. The note wasn’t edited, and still it asks.
  await choose(page, { ...notes, buffer: Buffer.from("Other words.") });
  const add = page.getByRole("button", { name: "Add to Library: notes.md" });
  const dialog = page.getByRole("alertdialog", { name: "Replace “notes.md”?" });
  await add.click();
  await dialog.getByRole("button", { name: "Keep mine" }).click();
  await expect(dialog).toHaveCount(0);
  expect(now()).toBe(first);
  await add.click();
  await dialog.getByRole("button", { name: "Replace" }).click();
  await expect.poll(now).toBe("Other words.");
  expect(db.imports.map((i: any) => i.path)).toEqual(["notes.md", "notes.md"]);
});

test("of a long PDF the pages are chosen, and leaving the question leaves the file", async ({ open }) => {
  const { page: tab, ui, db } = await open();
  const long = pdf("Book.pdf", Array.from({ length: 45 }, (_, i) => page("Part " + (i + 1))));
  await choose(tab, long);
  const dialog = tab.getByRole("dialog", { name: "Attach “Book.pdf”?" });
  await dialog.waitFor({ timeout: 20_000 });
  await tab.keyboard.press("Escape");
  await expect(cards(ui.composer)).toHaveCount(0);
  await choose(tab, long);
  await dialog.getByLabel("Pages").fill("2, 44");
  await dialog.getByRole("button", { name: "Attach 2 pages" }).click();
  await expect(cards(ui.composer)).toHaveText(/45 pages/, { timeout: 20_000 });
  expect((Object.values(db.files)[0] as any).text.match(/<!-- page \d+/g)).toEqual(["<!-- page 2", "<!-- page 44"]);
});

test("a file goes along with an answer, and comes back when the answer wasn’t taken", async ({ open }) => {
  const { page, ui, db, form, submit } = (await ask(open, heavier)) as any;
  await choose(page, photo("work.png", png()));
  await expect(form.getByText("Your file goes with it.")).toBeVisible();
  await form.getByRole("textbox", { name: "Your answer" }).fill("Both the same");
  await form.getByRole("slider").fill("70").catch(() => {});
  db.answerMode = "limit";
  await submit.click();
  await page.getByText("The monthly AI budget is used up.").waitFor();
  await expect(cards(ui.composer)).toHaveText(/work\.png/);
  await form.getByRole("textbox", { name: "Your answer" }).fill("Both the same");
  await form.getByRole("slider").fill("70").catch(() => {});
  await submit.click();
  await ui.replies.getByText("Right, and your reason holds").waitFor();
  expect(db.turns.at(-1)).toMatchObject({ answer: { text: "Both the same" }, files: [{ name: "work.png" }] });
  await expect(cards(page.getByRole("log"))).toHaveText(/work\.png/);
  await expect(cards(ui.composer)).toHaveCount(0);
});

test("a message that failed is sent again with its files", async ({ open }) => {
  const { page, ui, db } = await open();
  await choose(page, notes);
  await expect(cards(ui.composer)).toHaveText(/Text/);
  await ui.message.fill("Please fail");
  await ui.send.click();
  await page.getByRole("button", { name: "Edit message" }).click();
  await expect(cards(ui.composer)).toHaveText(/notes\.md/);
  await ui.send.click();
  await ui.replies.getByText("Reply 2").or(ui.replies.getByText("Euclid proved")).waitFor();
  expect(db.turns.map((t: any) => t.files)).toEqual([db.turns[0].files, db.turns[0].files]);
});

test("Propositions opens by pointing, and moving across the menu towards it keeps it", async ({ open }) => {
  const { page, ui } = await open({ at: "/c/c_PrimeSeed001" });
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  const files = page.getByRole("option", { name: "Files and images" });
  const row = page.getByRole("option", { name: "Propositions", exact: true });
  const submenu = page.getByRole("listbox", { name: "Propositions" });
  const search = page.getByRole("combobox", { name: "Search propositions to attach" });
  await row.hover();
  await submenu.waitFor();
  await expect(search).toBeFocused();
  await expect(files, "the menu stays beside it").toBeVisible();
  // Up and to the right, over the row above, slower than the submenu waits.
  const [from, over] = [(await row.boundingBox())!, (await files.boundingBox())!];
  for (let i = 0; i <= 8; i++) {
    await page.mouse.move(from.x + 40 + i * 12, over.y + over.height - 2 - i);
    await page.waitForTimeout(70);
  }
  const target = (await submenu.getByRole("option").first().boundingBox())!;
  await page.mouse.move(target.x + 20, target.y + 10);
  await page.waitForTimeout(400);
  await expect(submenu).toBeVisible();
  // Resting on another row closes it.
  await files.hover();
  await expect(submenu).toHaveCount(0);
  // The keyboard: right opens, left closes, Escape leaves it all.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  await expect(search).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(submenu).toHaveCount(0);
  await page.keyboard.press("Enter");
  await search.fill("twin");
  await page.keyboard.press("Enter");
  await ui.composer.getByRole("list", { name: "Attached propositions" }).getByText("Twin primes").waitFor();
  await expect(ui.message).toBeFocused();
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  await row.click();
  await submenu.waitFor();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("option")).toHaveCount(0);
});

test("on a phone there is the camera too, and Propositions takes the menu’s place", async ({ open }) => {
  const { page, ui } = await open({ phone: true, width: 320, at: "/c/c_PrimeSeed001" });
  await page.getByRole("button", { name: "Attach", exact: true }).tap();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("option", { name: "Take a photo" }).tap();
  await (await chooser).setFiles([photo("IMG_0001.png", png())]);
  await choose(page, notes);
  await expect(cards(ui.composer)).toHaveCount(2);
  await noOverflow(page);
  await page.getByRole("button", { name: "Attach", exact: true }).tap();
  await page.getByRole("option", { name: "Propositions" }).tap();
  await page.getByRole("option", { name: "Twin primes" }).waitFor();
  await expect(page.getByRole("option", { name: "Files and images" })).toHaveCount(0);
  await page.getByRole("button", { name: "Back" }).tap();
  await page.getByRole("option", { name: "Files and images" }).waitFor();
});
