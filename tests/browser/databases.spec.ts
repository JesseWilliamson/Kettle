// Databases: cells and keys, the five views, rows that open as notes, and
// changes that outlive a lost connection.
import type { Page } from "@playwright/test";
import { seed } from "../support/account";
import { at, expect, noOverflow, test, type OpenOptions } from "../support/app";
import { due, listNote, pages, readingList, rowId, rowNote, status, topic } from "../support/databases";

const id = "db_ReadingList1";
const now = Date.parse("2026-07-20T02:00:00Z");
type Open = (options?: OpenOptions) => Promise<{ page: Page; db: any; ui: any }>;
async function database(open: Open, more: OpenOptions = {}, view = "Table") {
  const db = more.db ?? seed();
  db.databases[id] = readingList("2026-07-20");
  db.notes.push(structuredClone(rowNote), structuredClone(listNote));
  const opened = await open({ db, at: "/note/" + listNote.id, clock: "flow", now, ...more });
  const { page } = opened;
  await page.getByRole("grid").waitFor();
  // The one that is chosen would open its settings.
  if (view !== "Table") await page.getByRole("tab", { name: view, exact: true }).click();
  const cell = (row: number, field: string) => page.locator(`[data-row="${rowId(row)}"] [data-field="${field}"]`);
  const line = (name: string) => page.locator("[data-row]").filter({ hasText: name });
  /** As the server has it. */
  const row = (n: number) => db.databases[id].rows.find((r: any) => r.id === rowId(n));
  const press = async (...keys: string[]) => {
    for (const key of keys) await page.keyboard.press(key);
  };
  const names = () => page.locator("[data-row]").evaluateAll((rows) => rows.map((r) => (r.querySelector("[data-field=title], button span") as HTMLElement).innerText.split("\n")[0]));
  return { ...opened, cell, line, row, press, names, table: () => db.databases[id] };
}

test("cells are changed in place, with the pointer and the keys", async ({ open }) => {
  const { page, cell, row, press, table } = await database(open);
  await cell(1, "title").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Friendly");
  await press("Enter");
  // Enter goes on below.
  await expect(cell(2, "title")).toBeFocused();
  await expect.poll(() => row(1).title).toBe("Friendly");
  // Typing replaces, Tab goes along, Escape leaves the field.
  await press("ArrowRight", "ArrowRight", "ArrowRight");
  await expect(cell(2, pages)).toBeFocused();
  await page.keyboard.type("1200");
  await press("Tab");
  await expect(cell(2, due)).toBeFocused();
  await expect(cell(2, pages)).toHaveText("1,200");
  await press("Backspace");
  await expect(cell(2, due)).toHaveText("");
  await press("Control+z");
  await expect(cell(2, due)).toHaveText("29 July");
  await expect.poll(() => row(2).values).toMatchObject({ [pages]: 1200, [due]: "2026-07-29" });
  // Words are no number.
  await press("ArrowLeft");
  await page.keyboard.type("many");
  await expect(page.getByRole("textbox", { name: "Pages" })).toHaveAttribute("aria-invalid", "true");
  await press("Escape");
  await expect(cell(2, pages)).toHaveText("1,200");
  // A date as one writes it.
  await press("ArrowRight", "Enter");
  await page.keyboard.type("5 Aug 2026");
  await press("Enter");
  await expect(cell(2, due)).toHaveText("5 Aug");
  // An option from the keyboard, and a new one.
  await cell(6, status).click();
  await page.keyboard.type("read");
  await press("ArrowDown", "Enter");
  await expect(cell(6, status)).toHaveText("Reading");
  await cell(6, topic).click();
  await page.keyboard.type("Rings");
  await press("Enter", "Escape");
  await expect(cell(6, topic)).toHaveText("AlgebraRings");
  await expect.poll(() => table().properties.find((p: any) => p.id === topic).options.map((o: any) => o.name)).toContain("Rings");
});

test("rows are added, moved, duplicated and deleted, and Undo brings one back", async ({ open }) => {
  const { page, press, names, line, table } = await database(open);
  await page.getByRole("button", { name: "New", exact: true }).last().click();
  await page.keyboard.type("Primes and Programming");
  await press("Escape");
  expect((await names()).at(-1)).toBe("Primes and Programming");
  await line("Primes and Programming").hover();
  const grip = page.getByRole("button", { name: "Options for Primes and Programming" });
  const [from, to] = [(await grip.boundingBox())!, (await line("Prime Obsession").boundingBox())!];
  await page.mouse.move(from.x + 8, from.y + 8);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y - 30, { steps: 4 });
  await page.mouse.move(to.x + 80, to.y + 4, { steps: 6 });
  await page.waitForTimeout(100);
  await page.mouse.up();
  await expect.poll(async () => (await names()).slice(0, 3)).toEqual(["A Friendly Introduction to Number Theory", "Primes and Programming", "Prime Obsession"]);
  await expect.poll(() => table().rows[1].title).toBe("Primes and Programming");
  // A row with text takes it along.
  await line("A Friendly").hover();
  await page.getByRole("button", { name: "Options for A Friendly" }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(line("A Friendly")).toHaveCount(2);
  await line("Fermat’s Enigma").hover();
  await page.getByRole("button", { name: "Options for Fermat’s Enigma" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(line("Fermat’s Enigma")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(line("Fermat’s Enigma")).toHaveCount(1);
  expect(table().rows.map((r: any) => r.title)).toContain("Fermat’s Enigma");
});

test("properties are added, renamed, changed into another kind and deleted", async ({ open }) => {
  const { page, cell, table } = await database(open);
  const head = (name: string) => page.getByRole("columnheader", { name, exact: true }).getByRole("button");
  await page.getByRole("button", { name: "Add a property" }).click();
  await page.getByRole("textbox", { name: "Name of the property" }).fill("Author");
  await page.getByRole("group", { name: "Kind of property" }).getByRole("button", { name: "Text" }).click();
  await expect(head("Author")).toBeVisible();
  await head("Pages").click();
  await page.getByRole("textbox", { name: "Name" }).fill("Length");
  await page.keyboard.press("Enter");
  await expect(head("Length")).toBeVisible();
  // As text and back, the numbers are the same.
  await head("Length").click();
  await page.getByRole("button", { name: "Number", exact: true }).click();
  await page.getByRole("button", { name: "Text", exact: true }).click();
  await expect(page.locator(`[data-row="${rowId(1)}"]`)).toContainText("432");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(cell(1, pages)).toHaveText("432");
  await head("Topics").click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(head("Topics")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).last().click();
  await expect(cell(1, topic)).toHaveText("Number theory");
  await expect.poll(() => table().properties.map((p: any) => p.name)).toEqual(expect.arrayContaining(["Status", "Topics", "Length", "Author"]));
});

test("a view has its own filters and order, and one that is chosen is still chosen after a reload", async ({ open }) => {
  const { page, names, table } = await database(open, {}, "To do");
  expect(await names()).toEqual(["Visual Group Theory", expect.stringContaining("Why"), "A Friendly Introduction to Number Theory", "Prime Obsession", "Abstract Algebra"]);
  await page.getByRole("button", { name: "1 filter" }).click();
  await page.getByRole("button", { name: "Add a filter" }).click();
  await page.getByRole("menuitem", { name: "Pages" }).click();
  await page.getByRole("button", { name: /^Condition: is$/ }).last().click();
  await page.getByRole("menuitem", { name: "is more than" }).click();
  await page.getByRole("textbox", { name: "Value" }).fill("400");
  await expect.poll(names).toEqual(["A Friendly Introduction to Number Theory", "Prime Obsession", "Abstract Algebra"]);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Sorted by Finish by" }).click();
  await page.getByRole("button", { name: "Ascending" }).click();
  await expect.poll(names).toEqual(["Prime Obsession", "A Friendly Introduction to Number Theory", "Abstract Algebra"]);
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.getByRole("tab", { name: "To do" })).toHaveAttribute("aria-selected", "true");
  await expect.poll(names).toEqual(["Prime Obsession", "A Friendly Introduction to Number Theory", "Abstract Algebra"]);
  // The table still shows them all, and the note's text is as it was.
  await page.getByRole("tab", { name: "Table" }).click();
  await expect(page.locator("[data-row]")).toHaveCount(6);
  expect(table().views[0].filters).toEqual([]);
});

test("a view is added, renamed and removed", async ({ open }) => {
  const { page, table } = await database(open);
  await page.getByRole("button", { name: "Add a view" }).click();
  await page.getByRole("button", { name: "Board" }).click();
  await expect(page.getByRole("tab", { name: "Board" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("region", { name: "Reading" }).first()).toBeVisible();
  await page.getByRole("tab", { name: "Board" }).click();
  await page.getByRole("textbox", { name: "Name of the view" }).fill("Shelves");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { name: "Shelves" })).toBeVisible();
  await expect(page.getByRole("region", { name: "To read" })).toContainText("422");
  await page.getByRole("button", { name: "Hide Pages" }).click();
  await expect(page.getByRole("region", { name: "To read" })).not.toContainText("422");
  await page.getByRole("button", { name: "Delete view" }).click();
  await expect(page.getByRole("tab")).toHaveCount(5);
  await expect.poll(() => table().views.length).toBe(5);
});

test("on the board a card that is dragged gets the status of its column", async ({ open }) => {
  const { page, row } = await database(open, {}, "By status");
  const column = (name: string) => page.getByRole("region", { name, exact: true });
  const [from, to] = [(await column("To read").getByText("Prime Obsession").boundingBox())!, (await column("Finished").boundingBox())!];
  await page.mouse.move(from.x + 10, from.y + 8);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + 20, { steps: 4 });
  await page.mouse.move(to.x + 100, to.y + 60, { steps: 8 });
  await page.waitForTimeout(100);
  await page.mouse.up();
  await expect(column("Finished")).toContainText("Prime Obsession");
  await expect.poll(() => row(2).values[status]).toBe("o_done0000");
  // It was dragged and not clicked.
  await expect(page.getByRole("complementary", { name: "Row" })).toHaveCount(0);
});

test("the calendar shows rows on their days, and one is moved to another", async ({ open }) => {
  const { page, row, table } = await database(open, {}, "Calendar");
  const day = (name: string) => page.getByRole("group", { name });
  await expect(day("Friday 24 July")).toContainText("A Friendly Introduction");
  await expect(day("Tuesday 21 July").getByRole("listitem")).toHaveCount(2);
  const [from, to] = [(await day("Friday 24 July").getByRole("listitem").boundingBox())!, (await day("Wednesday 8 July").boundingBox())!];
  await page.mouse.move(from.x + 10, from.y + 8);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y - 30, { steps: 4 });
  await page.mouse.move(to.x + 40, to.y + 50, { steps: 8 });
  await page.waitForTimeout(100);
  await page.mouse.up();
  await expect(day("Wednesday 8 July")).toContainText("A Friendly Introduction");
  await expect.poll(() => row(1).values[due]).toBe("2026-07-08");
  // A new one on a day has that date, and opens.
  await day("Thursday 16 July").hover();
  await day("Thursday 16 July").getByRole("button", { name: /^New on/ }).click();
  const beside = page.getByRole("complementary", { name: "Row" });
  await beside.getByRole("textbox", { name: "Title" }).fill("Talk");
  await expect(day("Thursday 16 July")).toContainText("Talk");
  await expect.poll(() => table().rows.find((r: any) => r.title === "Talk")?.values[due]).toBe("2026-07-16");
});

test("a row opens beside the table, with its properties above its text", async ({ open }) => {
  const { page, db, cell, row } = await database(open);
  await cell(2, "title").hover();
  await cell(2, "title").getByRole("button", { name: "Open" }).click();
  const beside = page.getByRole("complementary", { name: "Row" });
  await expect(beside.getByRole("textbox", { name: "Title" })).toHaveValue("Prime Obsession");
  // Nothing is stored for a row until something is written in it.
  const text = beside.locator(".ne").first();
  await expect(text).toHaveAttribute("contenteditable", "true");
  expect(db.notes.some((n: any) => n.id === rowId(2))).toBe(false);
  await text.click();
  await page.keyboard.type("About **Riemann**");
  await expect.poll(() => db.notes.find((n: any) => n.id === rowId(2))).toMatchObject({ text: expect.stringContaining("Riemann"), database: id, title: "Prime Obsession" });
  await beside.getByRole("button", { name: "Change Status" }).click();
  await page.getByRole("option", { name: "Finished" }).click();
  await expect(cell(2, status)).toHaveText("Finished");
  await beside.getByRole("textbox", { name: "Title" }).fill("Prime Obsession, again");
  await expect(cell(2, "title")).toContainText("Prime Obsession, again");
  await expect.poll(() => row(2).title).toBe("Prime Obsession, again");
  // As a page, and back to the database.
  await beside.getByRole("button", { name: "Open as a page" }).click();
  await at(page, "/note/" + rowId(2));
  await expect(page.getByRole("complementary", { name: "Row" })).toHaveCount(0);
  await expect(page.locator(".ne strong")).toHaveText("Riemann");
  await page.getByRole("link", { name: "Reading list" }).first().click();
  await at(page, "/note/" + listNote.id);
});

test("on a phone a row opens as a page, and everything fits", async ({ open }) => {
  const { page, cell, row } = await database(open, { phone: true });
  await noOverflow(page);
  await cell(1, status).tap();
  await page.getByRole("option", { name: "Finished" }).tap();
  await expect(cell(1, status)).toHaveText("Finished");
  await expect.poll(() => row(1).values[status]).toBe("o_done0000");
  await cell(1, "title").tap();
  await at(page, "/note/" + rowId(1));
  await expect(page.getByRole("checkbox", { name: "Owned" })).toBeChecked();
  await page.getByRole("checkbox", { name: "Owned" }).tap();
  await expect(page.getByRole("checkbox", { name: "Owned" })).not.toBeChecked();
  await noOverflow(page);
  await page.getByRole("link", { name: "Reading list" }).tap();
  for (const view of ["By status", "To do", "Calendar", "Gallery"]) {
    await page.getByRole("tab", { name: view }).tap();
    await noOverflow(page);
  }
  await page.getByRole("tab", { name: "Calendar" }).tap();
  await page.getByRole("button", { name: "Tuesday 21 July, 2" }).tap();
  await expect(page.getByRole("button", { name: "Visual Group Theory" })).toBeVisible();
});

test("what was changed without a connection is sent when it is back, also after a reload", async ({ open }) => {
  let down = true;
  const { page, cell, row, press } = await database(open, {
    allowErrors: [/Failed to load resource/, /503/],
    routes: {},
  });
  await page.route("**/v2/databases/change", (route) => (down ? route.fulfill({ status: 503, json: { error: "Down." } }) : route.fallback()));
  await cell(3, "title").click();
  await press("Control+a");
  await page.keyboard.type("Kept");
  await press("Enter");
  await page.clock.runFor(6000);
  await expect(page.getByText("Not saved yet")).toBeVisible();
  expect(row(3).title).toBe("Fermat’s Enigma");
  await page.reload();
  await expect(cell(3, "title")).toContainText("Kept");
  down = false;
  await page.clock.runFor(8000);
  await expect.poll(() => row(3).title).toBe("Kept");
  await expect(page.getByText("Not saved yet")).toHaveCount(0);
});

test("a change made elsewhere meanwhile shows, and nothing is lost", async ({ open }) => {
  const { page, table, cell, press } = await database(open);
  // Another device has renamed a row and added one.
  const elsewhere = table();
  elsewhere.rows = [...elsewhere.rows.map((r: any) => (r.id === rowId(2) ? { ...r, title: "Renamed there" } : r)), { id: "note_FromPhone001", title: "Added there", values: {}, createdAt: "2026-07-20T00:00:00.000Z", updatedAt: "2026-07-20T00:00:00.000Z" }];
  elsewhere.rev = 2;
  await cell(1, "title").click();
  await press("Control+a");
  await page.keyboard.type("Renamed here");
  await press("Enter");
  await expect(page.locator("[data-row]").last()).toContainText("Added there");
  await expect(cell(2, "title")).toContainText("Renamed there");
  await expect(cell(1, "title")).toContainText("Renamed here");
  expect(table().rows.map((r: any) => r.title)).toEqual(expect.arrayContaining(["Renamed here", "Renamed there", "Added there"]));
});

test("a database is made in a note, from a table, as a page, and shown in another note", async ({ open }) => {
  const db = seed();
  const noteId = "note_Seed00000001";
  db.notes.push({ ...structuredClone(listNote), id: noteId, title: "Plans", text: "Words\n\n| Task | Hours | Done |\n| --- | --- | --- |\n| Read $x^2$ | 3 | yes |\n| Write | 4 | no |\n" });
  const { page, ui } = await open({ db, at: "/note/" + noteId });
  await ui.noteText.getByText("Task").hover();
  await page.locator(".ne-table-tool[aria-label=Row]").click();
  await page.getByRole("menuitem", { name: "Turn into a database" }).click();
  const [made] = await expect.poll(() => Object.values(db.databases)).toHaveLength(1).then(() => Object.values<any>(db.databases));
  expect(made).toMatchObject({ label: "Task", properties: [{ name: "Hours", type: "number" }, { name: "Done", type: "checkbox" }] });
  expect(made.rows.map((r: any) => r.title)).toEqual(["Read $x^2$", "Write"]);
  await expect(page.getByRole("grid").locator(".katex")).toHaveCount(1);
  await expect.poll(() => db.notes.find((n: any) => n.id === noteId).text).toBe(`Words\n\n![[${made.id}]]\n`);
  // Empty, from the menu.
  await ui.noteText.getByText("Words").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/database");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("grid")).toHaveCount(2);
  // As a page of its own.
  await page.getByRole("link", { name: "Library" }).first().click();
  await page.getByRole("button", { name: "New database" }).click();
  await page.keyboard.type("Experiments");
  await expect(page.getByRole("grid")).toBeVisible();
  await expect.poll(() => db.notes.map((n: any) => n.title)).toContain("Experiments");
  // The same one in another note, chosen by its name.
  await page.getByRole("button", { name: "New note" }).first().click();
  await ui.noteText.click();
  await page.keyboard.type("/existing");
  await page.keyboard.press("Enter");
  await page.getByRole("option", { name: "Experiments" }).click();
  await expect(page.getByRole("grid")).toBeVisible();
  await expect.poll(() => db.notes.filter((n: any) => n.text.includes("db_")).length).toBe(3);
});

test("CSV goes in and out", async ({ open }) => {
  const { page, table } = await database(open);
  const more = () => page.getByRole("button", { name: "Database options" });
  await page.getByLabel("Choose a CSV file").setInputFiles({ name: "books.csv", mimeType: "text/csv", buffer: Buffer.from('Title,Pages,Author\n"Gödel, Escher, Bach",777,Hofstadter\nFlatland,96,Abbott\n') });
  await expect(page.getByText("2 rows added.")).toBeVisible();
  await expect(page.locator("[data-row]")).toHaveCount(8);
  await expect.poll(() => table().rows.at(-2)).toMatchObject({ title: "Gödel, Escher, Bach", values: { [pages]: 777 } });
  await more().click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Export CSV" }).click()]);
  expect(download.suggestedFilename()).toBe("Reading list.csv");
  const text = await (await import("node:fs/promises")).readFile((await download.path())!, "utf8");
  expect(text.split("\r\n")[0]).toBe("﻿Title,Status,Topics,Pages,Finish by,Owned,Link,Author");
  expect(text).toContain('"Gödel, Escher, Bach",,,777,,');
});

test("in the Library rows are found by name and are not listed otherwise", async ({ open }) => {
  const { page } = await database(open);
  await page.getByRole("link", { name: "Library" }).first().click();
  await expect(page.getByRole("main").getByRole("link", { name: /Reading list/ })).toBeVisible();
  await expect(page.getByRole("main").getByText("A Friendly Introduction")).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Filter library" }).fill("friendly");
  await expect(page.getByRole("main").getByText("A Friendly Introduction")).toBeVisible();
});
