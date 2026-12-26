// Notes: written ones, which must never lose a word, and imported ones.
import { seed, sourceId, written } from "../support/account";
import { at, expect, noOverflow, stream, test } from "../support/app";

const id = "note_Seed00000001";
const saved = (page: any) => page.getByRole("status").filter({ hasText: /^\s*Saved$/ });
const withNote = () => {
  const db = seed();
  db.notes.push(written());
  return db;
};

test("a new note is stored with its first words, saved as it grows, and there after a reload", async ({ open }) => {
  const { page, ui, db } = await open();
  await ui.nav.getByRole("button", { name: "New note" }).click();
  await at(page, "/note");
  await expect(ui.noteTitle).toBeFocused();
  expect(db.log, "nothing is stored yet").not.toContain("/v2/notes/save");
  await page.keyboard.type("Sets");
  await at(page, /^\/note\/note_\w{12}$/);
  await expect(ui.noteTitle, "typing goes on through the change of address").toBeFocused();
  await page.keyboard.press("Enter");
  await expect(ui.noteText).toBeFocused();
  await page.keyboard.type("A set has **members**, like $x \\in A$.");
  await saved(page).waitFor();
  await expect.poll(() => db.notes[0]?.text).toBe("A set has **members**, like $x \\in A$.");
  await expect(page).toHaveTitle("Sets · Fillament");
  await expect(ui.nav.getByRole("link", { name: "Sets" })).toHaveCount(2);
  await page.reload();
  await expect(ui.noteTitle).toHaveValue("Sets");
  await expect(ui.noteText).toHaveValue("A set has **members**, like $x \\in A$.");
  await page.getByRole("button", { name: "Preview" }).click();
  await page.locator(".fa-md strong", { hasText: "members" }).waitFor();
  await page.locator(".fa-md .katex").waitFor();
  await page.getByRole("button", { name: "Edit" }).click();
  await ui.noteText.waitFor();
  expect(db.imports, "writing imports nothing").toEqual([]);
  expect(db.notes).toHaveLength(1);
  // The next new note is another one.
  await ui.nav.getByRole("button", { name: "New note" }).click();
  await expect(ui.noteTitle).toHaveValue("");
});

test("HTML in a note is shown as text", async ({ open }) => {
  const db = withNote();
  db.notes[0].text = `<img src=x onerror="window.bad=1"><script>window.bad=1</script> [x](javascript:window.bad=1)`;
  const { page } = await open({ db, at: "/note/" + id });
  await page.getByRole("button", { name: "Preview" }).click();
  await page.locator(".fa-md").getByText("<script>").waitFor();
  await expect(page.locator(".fa-md img, .fa-md script, .fa-md a[href]")).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).bad)).toBeUndefined();
});

test("a failed save is shown, kept through a reload, and made good", async ({ open }) => {
  const db = withNote();
  const { page, ui } = await open({ db, at: "/note/" + id, allowErrors: [/ERR_|500/] });
  await expect(ui.noteText).toHaveValue(/atoms/);
  await page.route("**/v2/notes/save", (route) => route.abort());
  await ui.noteText.fill("Written on a train.");
  const problem = page.getByRole("main").getByRole("alert");
  await expect(problem).toContainText("Your words are kept on this device.");
  await page.getByText("Not saved", { exact: true }).waitFor();
  // Going elsewhere in the app and back keeps them too.
  await ui.nav.getByRole("link", { name: /^Library/ }).click();
  await ui.row("Why I like primes").click();
  await expect(ui.noteText).toHaveValue("Written on a train.");
  await page.reload();
  await expect(ui.noteText).toHaveValue("Written on a train.");
  expect(db.notes[0].text).not.toContain("train");
  await page.unroute("**/v2/notes/save");
  await problem.getByRole("button", { name: "Try again" }).click();
  await saved(page).waitFor();
  expect(db.notes[0]).toMatchObject({ text: "Written on a train.", rev: 4 });
  const left = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("note-draft")));
  expect(left, "no draft stays behind").toEqual([]);
});

test("a save whose answer was lost isn't taken for someone else's", async ({ open }) => {
  const db = withNote();
  const { page, ui } = await open({ db, at: "/note/" + id, allowErrors: [/ERR_|409/] });
  await expect(ui.noteText).toHaveValue(/atoms/);
  let lost = 0;
  await page.route("**/v2/notes/save", (route) => {
    if (lost++) return route.fallback();
    const { title, text } = route.request().postDataJSON();
    Object.assign(db.notes[0], { title, text, rev: 4 });
    return route.abort();
  });
  await ui.noteText.fill("One");
  await expect.poll(() => lost).toBe(1);
  await ui.noteText.fill("One two");
  await saved(page).waitFor();
  expect(db.notes[0]).toMatchObject({ text: "One two", rev: 5 });
  await expect(page.getByRole("button", { name: "Keep both" })).toHaveCount(0);
});

test("a change made elsewhere is never overwritten without asking", async ({ open }) => {
  const db = withNote();
  const { page, ui } = await open({ db, at: "/note/" + id, allowErrors: [/409/] });
  await expect(ui.noteText).toHaveValue(/atoms/);
  Object.assign(db.notes[0], { text: "From my phone.", rev: 4 });
  await ui.noteText.fill("From my laptop.");
  const problem = page.getByRole("main").getByRole("alert");
  await problem.getByText("changed somewhere else").waitFor();
  // What is typed meanwhile is part of our version, and survives a reload.
  await ui.noteText.press("End");
  await ui.noteText.pressSequentially(" More.");
  expect(db.notes[0].text).toBe("From my phone.");
  await page.reload();
  await expect(ui.noteText).toHaveValue("From my laptop. More.");
  await problem.getByRole("button", { name: "Keep both" }).click();
  await expect(ui.noteText).toHaveValue("From my phone.");
  await expect.poll(() => db.notes.map((n: any) => [n.title, n.text])).toEqual([
    ["Why I like primes", "From my phone."],
    ["Why I like primes (my version)", "From my laptop. More."],
  ]);
  await page.getByRole("button", { name: "Open" }).click();
  await expect(ui.noteText).toHaveValue("From my laptop. More.");
  // Or ours can replace it.
  Object.assign(db.notes[1], { text: "Again from my phone.", rev: 7 });
  await ui.noteText.fill("Mine.");
  await problem.getByRole("button", { name: "Replace with mine" }).click();
  await saved(page).waitFor();
  expect(db.notes[1]).toMatchObject({ text: "Mine.", rev: 8 });
});

test("a note is deleted after a chance to undo", async ({ open }) => {
  const db = withNote();
  const { page, ui } = await open({ db, at: "/note/" + id, clock: "flow", allowErrors: [/404/] });
  const remove = async () => {
    await page.getByRole("button", { name: "Note options" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await at(page, "/library");
    await expect(ui.row("Why I like primes")).toHaveCount(0);
  };
  await remove();
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await ui.row("Why I like primes").click();
  await ui.noteText.fill("Words typed just before deleting.");
  await remove();
  await page.clock.runFor(6500);
  await expect.poll(() => db.notes).toEqual([]);
  await page.goto(page.url().replace("/library", "/note/" + id));
  await page.getByRole("heading", { name: "This note isn’t here" }).waitFor();
});

test("words outlive a note that was deleted somewhere else", async ({ open }) => {
  const db = withNote();
  const { page, ui } = await open({ db, at: "/note/" + id, allowErrors: [/404/] });
  await expect(ui.noteText).toHaveValue(/atoms/);
  db.notes = [];
  await ui.noteText.fill("Still here.");
  await page.getByRole("button", { name: "Save as a new note" }).click();
  await expect.poll(() => db.notes.map((n: any) => n.text)).toEqual(["Still here."]);
  await expect(ui.noteText).toHaveValue("Still here.");
  expect(db.notes[0].id).not.toBe(id);
  await at(page, "/note/" + db.notes[0].id);
});

test("an imported file is read, not edited, beside what the graph has from it", async ({ open }) => {
  const { page, ui } = await open({ at: "/note/" + sourceId("Maths/Primes.md") });
  await page.getByRole("heading", { level: 1, name: "Primes.md" }).waitFor();
  await page.getByRole("heading", { name: "Euclid’s argument" }).waitFor();
  await page.getByRole("main").getByText("it can’t be edited here").waitFor();
  await expect(page.getByRole("main").getByRole("textbox")).toHaveCount(0);
  const card = page.getByRole("region", { name: "In your graph" });
  await card.getByText("5 propositions · 3 chains").waitFor();
  await expect(card.getByRole("link")).toHaveCount(4);
  await card.getByRole("button", { name: "Show all 5" }).click();
  await expect(card.getByRole("link")).toHaveCount(5);
  await card.getByRole("link", { name: /^Infinitely many primes/ }).click();
  await at(page, "/graph/n_InfPrimes001");
  // And back from the proposition to its source.
  await ui.details("Infinitely many primes").getByRole("link", { name: "Maths/Primes.md" }).click();
  await at(page, "/note/" + sourceId("Maths/Primes.md"));
});

test("a reply goes on streaming while a note is written", async ({ open }) => {
  const { page, ui } = await open({ live: true });
  await ui.message.fill("Hello");
  await ui.send.click();
  await stream(page, { type: "chat", id: "c_Live00000001", title: "Hello" }, { type: "text", text: "First half" });
  await ui.nav.getByRole("button", { name: "New note" }).click();
  await ui.noteTitle.fill("Meanwhile");
  await stream(page, { type: "text", text: ", second half." }, { type: "done", messageId: "m_1", usd: 0 }, null);
  await saved(page).waitFor();
  await ui.section("Chats").getByRole("link", { name: "Hello" }).click();
  await ui.replies.getByText("First half, second half.").waitFor();
});

test("a note fits a phone", async ({ open }) => {
  const db = withNote();
  const { page, ui } = await open({ db, at: "/note/" + id, phone: true });
  await expect(ui.noteText).toHaveValue(/atoms/);
  await noOverflow(page);
  await page.getByRole("button", { name: "Preview" }).tap();
  await page.locator(".fa-md").waitFor();
  await noOverflow(page);
});
