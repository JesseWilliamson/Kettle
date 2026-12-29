// The sidebar: its icons and what they say, and its lists, folded and unfolded.
import { iso, seed, server, sourceId, written } from "../support/account";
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
  const key = await page.evaluate(() => Object.keys(localStorage).find((k) => k.endsWith("learnbetter:sidebar-folded")));
  expect(key, "kept for this account").toMatch(/^slate-user-[0-9a-f]{64}:/);
  // Its "View all" still works, and so does unfolding.
  await chats.getByRole("link", { name: "View all chats" }).click();
  await at(page, "/library/chats");
  await fold.click();
  await chats.getByRole("link", { name: "Prime numbers" }).waitFor();
});

test("all lists fold and unfold at once", async ({ open }) => {
  const { page, ui } = await open();
  const lists = ["Recents", "Chats", "Notes"] as const;
  const folded = async () => {
    const open = await Promise.all(lists.map((name) => ui.section(name).getByRole("button", { name, exact: true }).getAttribute("aria-expanded")));
    return lists.filter((_, i) => open[i] === "false");
  };
  await ui.section("Recents").getByRole("link", { name: "Prime numbers" }).waitFor();
  await ui.section("Chats").getByRole("button", { name: "Chats", exact: true }).click();
  // While one is open there is something to fold.
  await ui.button("Fold all").focus();
  await page.keyboard.press("Enter");
  await expect.poll(folded).toEqual([...lists]);
  await expect(ui.button("Unfold all")).toBeFocused();
  await expect(ui.nav.getByRole("link", { name: "Prime numbers" })).toHaveCount(0);
  await page.reload();
  await ui.section("Recents").waitFor();
  expect(await folded()).toEqual([...lists]);
  await ui.button("Unfold all").click();
  await expect.poll(folded).toEqual([]);
  await expect(ui.nav.getByRole("link", { name: "Prime numbers" })).toHaveCount(2);
  await expect(ui.button("Fold all")).toBeVisible();
});

test("an icon says what it is beside it, from the keyboard and under the pointer", async ({ open }) => {
  const { page, ui } = await open({ clock: "flow" });
  await ui.nav.getByRole("link", { name: "Library 3 items" }).waitFor();
  // One that goes fades out.
  const tip = page.locator("[role=tooltip]:not([data-state=closed])");
  const next = async (role: "button" | "link", name: string, says?: string) => {
    await page.keyboard.press("Tab");
    await expect(ui.nav.getByRole(role, { name, exact: true })).toBeFocused();
    await (says ? expect(tip).toHaveText(says) : expect(tip).toHaveCount(0));
  };
  await page.getByRole("link", { name: "Skip to content" }).focus();
  await next("button", "Hide sidebar", "Hide sidebar Ctrl+Shift+S");
  await next("link", "Learnbetter");
  await next("link", "Library 3 items", "Library 3 items");
  await next("link", "Graph 6 propositions", "Graph 6 propositions");
  await next("button", "Review: 6 of 10 done today", "Review 4 left 6 of 10 done today · 3 days in a row");
  await next("button", "Ada, account menu", "Ada");
  // The ring has its card, which a link to more is in.
  await next("button", "Usage: $1.23 of $5.00 used this month");
  await next("link", "See usage and limits");
  await next("button", "New chat", "New chat Ctrl+Shift+O");
  await next("button", "New note", "New note");
  await next("button", "Fold all", "Fold all");
  await next("button", "Recents");
  // Under the pointer it is beside the icon, and gone once that leaves.
  const library = ui.nav.getByRole("link", { name: /^Library/ });
  await library.hover();
  await page.clock.runFor(400);
  await expect(tip).toHaveText("Library 3 items");
  const [icon, box] = [(await library.boundingBox())!, (await tip.boundingBox())!];
  expect(box.x).toBeGreaterThanOrEqual(icon.x + icon.width);
  expect(Math.abs(box.y + box.height / 2 - icon.y - icon.height / 2)).toBeLessThan(2);
  await page.mouse.move(700, 300);
  await expect(tip).toHaveCount(0);
  // A click goes there, and says nothing more.
  await library.click();
  await at(page, "/library");
  await page.clock.runFor(1000);
  await expect(tip).toHaveCount(0);
  await expect(library).toHaveAttribute("aria-current", "page");
});

test("a file that was a PDF says so in its row", async ({ open }) => {
  const db = seed();
  db.sources.push({ id: sourceId("Maths/Thesis.pdf"), name: "Thesis.pdf", path: "Maths/Thesis.pdf", chars: 900, importedAt: iso(), status: "done" } as any);
  const { ui } = await open({ db });
  await expect(ui.section("Notes").getByRole("listitem").getByRole("link")).toHaveText(["Thesis PDF", "Primes"]);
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
  // A note can be brought back, whether it was written here or imported.
  for (const name of ["Primes", "Why I like primes"]) {
    const link = ui.nav.getByRole("link", { name, exact: true });
    await expect(link).toHaveCount(2);
    await ui.section("Notes").getByRole("button", { name: "Options for " + name, exact: true }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(link).toHaveCount(0);
    await page.getByRole("status").getByRole("button", { name: "Undo" }).last().click();
    await expect(link).toHaveCount(2);
  }
});

test("a list that didn't load can be tried again without losing the other", async ({ open }) => {
  const db = seed();
  Object.assign(db.fail, { "/v2/notes": { status: 500, error: "Notes are away." } });
  const { ui } = await open({ db, allowErrors: [/500/] });
  const notes = ui.section("Notes");
  await notes.getByText("Notes are away.").waitFor();
  await ui.section("Chats").getByRole("link", { name: "Prime numbers" }).waitFor();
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
  // Names are in sight, with room for a finger on each.
  for (const name of ["New chat", "New note", "Library", "Graph", "Review"]) await expect(ui.menu.getByText(name, { exact: true })).toBeVisible();
  await expect(ui.nav.getByRole("button", { name: /^Review:/ })).toHaveText("Review4 left");
  const small = await ui.nav.locator("a, button").evaluateAll((all: HTMLElement[]) =>
    all.filter((el) => el.offsetWidth < 40 || el.offsetHeight < 40).map((el) => `${el.ariaLabel || el.textContent}: ${el.offsetWidth} by ${el.offsetHeight}`),
  );
  expect(small, "too small to tap").toEqual([]);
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
