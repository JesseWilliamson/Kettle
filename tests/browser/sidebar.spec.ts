// What the sidebar lists, folded and unfolded.
import { iso, seed, server, written } from "../support/account";
import { at, expect, noOverflow, test } from "../support/app";

const hour = 3600e3;
const chat = (n: number, hoursAgo: number) => ({
  id: "c_" + ("Many" + n).padEnd(12, "0"),
  title: "Chat " + n,
  createdAt: iso(server.now() - hoursAgo * hour),
  updatedAt: iso(server.now() - hoursAgo * hour),
  messages: [],
});
const note = (n: number, hoursAgo: number) =>
  written({ id: "note_" + ("Many" + n).padEnd(12, "0"), title: "Note " + n, updatedAt: iso(server.now() - hoursAgo * hour) });

test("the sidebar lists recent chats and notes together, then each on its own", async ({ open }) => {
  const db = seed({ empty: true });
  db.chats = [1, 3, 5, 7, 9, 11].map((h, i) => chat(i + 1, h)) as any;
  db.notes = [2, 4, 6].map((h, i) => note(i + 1, h));
  const { page, ui } = await open({ db });
  const rows = (name: "Recents" | "Chats" | "Notes") => ui.section(name).getByRole("listitem").getByRole("link").allTextContents();
  await expect.poll(() => rows("Recents")).toEqual(["Chat 1", "Note 1", "Chat 2", "Note 2", "Chat 3"]);
  expect(await rows("Chats")).toEqual(["Chat 1", "Chat 2", "Chat 3", "Chat 4", "Chat 5"]);
  expect(await rows("Notes")).toEqual(["Note 1", "Note 2", "Note 3"]);
  await ui.nav.getByRole("link", { name: "Library 9 items" }).waitFor();
  await ui.section("Chats").getByRole("link", { name: "View all chats" }).click();
  await at(page, "/library/chats");
  await ui.section("Notes").getByRole("link", { name: "View all notes" }).click();
  await at(page, "/library/notes");
  await ui.section("Recents").getByRole("link", { name: "View all recents" }).click();
  await at(page, "/library");
  await ui.section("Recents").getByRole("link", { name: "Note 1" }).click();
  await at(page, "/note/note_Many10000000");
  // It is marked everywhere it is listed.
  await expect(ui.nav.locator('a[aria-current="page"]')).toHaveCount(2);
  // An edited note moves to the front.
  await ui.section("Notes").getByRole("link", { name: "Note 3" }).click();
  await ui.noteTitle.fill("Note three");
  await expect.poll(async () => (await rows("Recents"))[0]).toBe("Note three");
});

test("a list folds from the keyboard, and stays folded", async ({ open }) => {
  const { page, ui } = await open();
  const chats = ui.section("Chats");
  const fold = chats.getByRole("button", { name: "Chats", exact: true });
  await expect(ui.nav.getByRole("tab")).toHaveCount(0);
  await chats.getByRole("link", { name: "Prime numbers" }).waitFor();
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await fold.focus();
  await page.keyboard.press("Enter");
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect(fold).toBeFocused();
  await expect(chats.getByRole("link", { name: "Prime numbers" })).toHaveCount(0);
  await ui.section("Recents").getByRole("link", { name: "Prime numbers" }).waitFor();
  await page.reload();
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  const key = await page.evaluate(() => Object.keys(localStorage).find((k) => k.endsWith("fillament:sidebar-folded")));
  expect(key, "kept for this account").toMatch(/^slate-user-[0-9a-f]{64}:/);
  // Its "View all" still works, and so does unfolding.
  await chats.getByRole("link", { name: "View all chats" }).click();
  await at(page, "/library/chats");
  await fold.click();
  await chats.getByRole("link", { name: "Prime numbers" }).waitFor();
});

test("chats and notes have their menus", async ({ open }) => {
  const db = seed();
  db.notes.push(written());
  const { page, ui } = await open({ db, clock: "flow" });
  const chats = ui.section("Chats");
  await chats.getByRole("button", { name: "Options for Prime numbers" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await chats.getByRole("textbox", { name: "Chat name" }).fill("Euclid");
  await page.keyboard.press("Enter");
  await expect(ui.nav.getByRole("link", { name: "Euclid" })).toHaveCount(2);
  // An imported file asks first: it takes propositions with it.
  await ui.section("Notes").getByRole("button", { name: "Options for Primes.md" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Delete “Primes.md”?" });
  await dialog.getByText(/came only from this file and will be deleted/).waitFor();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  // A written one can be brought back.
  await ui.section("Notes").getByRole("button", { name: "Options for Why I like primes" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(ui.nav.getByRole("link", { name: "Why I like primes" })).toHaveCount(0);
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await expect(ui.nav.getByRole("link", { name: "Why I like primes" })).toHaveCount(2);
});

test("a list that didn't load can be tried again without losing the other", async ({ open }) => {
  const db = seed();
  Object.assign(db.fail, { "/v2/notes": { status: 500, error: "Notes are away." } });
  const { ui } = await open({ db, allowErrors: [/500/] });
  const notes = ui.section("Notes");
  await notes.getByText("Notes are away.").waitFor();
  await notes.getByRole("link", { name: "Primes.md" }).waitFor();
  db.fail = {};
  db.notes.push(written());
  await notes.getByRole("button", { name: "Try again" }).click();
  await notes.getByRole("link", { name: "Why I like primes" }).waitFor();
});

test("in the phone's drawer, choosing something closes it", async ({ open }) => {
  const db = seed();
  db.notes.push(written());
  const { page, ui } = await open({ db, phone: true });
  await ui.openMenu.tap();
  await noOverflow(page);
  await ui.section("Chats").getByRole("button", { name: "Chats", exact: true }).tap();
  await expect(ui.menu, "folding a list keeps it open").toBeVisible();
  await ui.section("Notes").getByRole("link", { name: "Why I like primes" }).tap();
  await ui.menu.waitFor({ state: "hidden" });
  await expect(ui.noteTitle).toHaveValue("Why I like primes");
  await ui.openMenu.tap();
  await ui.nav.getByRole("button", { name: "New note" }).tap();
  await ui.menu.waitFor({ state: "hidden" });
  await at(page, "/note");
});
