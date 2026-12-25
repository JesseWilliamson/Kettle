// The sidebar's two modes, and what each lists.
import { iso, seed, server, written } from "../support/account";
import { at, expect, graphLink, noOverflow, test } from "../support/app";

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

test("Home lists recent chats and notes together, then each on its own", async ({ open }) => {
  const db = seed({ empty: true });
  db.chats = [1, 3, 5, 7, 9, 11].map((h, i) => chat(i + 1, h)) as any;
  db.notes = [2, 4, 6].map((h, i) => note(i + 1, h));
  const { page, ui } = await open({ db });
  const rows = (name: "Recents" | "Chats" | "Notes") => ui.section(name).getByRole("link").allTextContents();
  await expect.poll(() => rows("Recents")).toEqual(["Chat 1", "Note 1", "Chat 2", "Note 2", "Chat 3", " View all"]);
  expect(await rows("Chats")).toEqual(["Chat 1", "Chat 2", "Chat 3", "Chat 4", "Chat 5", " View all"]);
  expect(await rows("Notes"), "a short list has no View all").toEqual(["Note 1", "Note 2", "Note 3"]);
  await ui.nav.getByRole("link", { name: "Library 9 items" }).waitFor();
  await ui.section("Chats").getByRole("link", { name: "View all chats" }).click();
  await at(page, "/library/chats");
  await ui.section("Recents").getByRole("link", { name: "Note 1" }).click();
  await at(page, "/note/note_Many10000000");
  // It is marked everywhere it is listed.
  await expect(ui.nav.locator('a[aria-current="page"]')).toHaveCount(2);
  // An edited note moves to the front.
  await ui.section("Notes").getByRole("link", { name: "Note 3" }).click();
  await ui.noteTitle.fill("Note three");
  await expect.poll(async () => (await rows("Recents"))[0]).toBe("Note three");
});

test("the mode is chosen with the keyboard and remembered", async ({ open }) => {
  const { page, ui } = await open();
  const home = ui.nav.getByRole("tab", { name: "Home" });
  await expect(home).toHaveAttribute("aria-selected", "true");
  await home.focus();
  await page.keyboard.press("ArrowRight");
  await expect(ui.nav.getByRole("tab", { name: "Chats" })).toBeFocused();
  await ui.nav.getByRole("heading", { name: "Yesterday" }).waitFor();
  await expect(ui.nav.getByRole("link", { name: /^Library/ })).toHaveCount(0);
  await page.reload();
  await expect(ui.nav.getByRole("tab", { name: "Chats" })).toHaveAttribute("aria-selected", "true");
  await ui.nav.getByRole("heading", { name: "Yesterday" }).waitFor();
  const key = await page.evaluate(() => Object.keys(localStorage).find((k) => k.endsWith("fillament:sidebar-mode")));
  expect(key, "kept for this account").toMatch(/^slate-user-[0-9a-f]{64}:/);
  await ui.mode("Home");
  await ui.nav.getByRole("link", { name: graphLink }).waitFor();
});

test("chats and notes in Home have their menus", async ({ open }) => {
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
  await page.getByRole("button", { name: "Undo" }).click();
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
  await ui.mode("Chats");
  await ui.menu.getByRole("heading", { name: "Yesterday" }).waitFor();
  await ui.mode("Home");
  await ui.section("Notes").getByRole("link", { name: "Why I like primes" }).tap();
  await ui.menu.waitFor({ state: "hidden" });
  await expect(ui.noteTitle).toHaveValue("Why I like primes");
  await ui.openMenu.tap();
  await ui.nav.getByRole("button", { name: "New note" }).tap();
  await ui.menu.waitFor({ state: "hidden" });
  await at(page, "/note");
});
