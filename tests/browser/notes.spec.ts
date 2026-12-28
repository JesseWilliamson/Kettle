// Notes: written ones, which must never lose a word, and imported ones.
import { noteOf, seed, sourceId, written } from "../support/account";
import { at, expect, noOverflow, stream, test } from "../support/app";

const id = "note_Seed00000001";
/** What is stored now. While all is well the page says nothing about it. */
const stored = (db: any, text: string, n = 0) => expect.poll(() => db.notes[n]?.text).toBe(text);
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
  await stored(db, "A set has **members**, like $x \\in A$.");
  await expect(page.getByRole("main").getByText(/saved/i)).toHaveCount(0);
  await expect(page).toHaveTitle("Sets · Learnbetter");
  await expect(ui.nav.getByRole("link", { name: "Sets" })).toHaveCount(2);
  await page.reload();
  await expect(ui.noteTitle).toHaveValue("Sets");
  await ui.noteText.locator("strong", { hasText: "members" }).waitFor();
  await ui.noteText.locator(".katex").waitFor();
  expect(db.notes[0].text, "opening it changes nothing").toBe("A set has **members**, like $x \\in A$.");
  expect(db.imports, "writing imports nothing").toEqual([]);
  expect(db.notes).toHaveLength(1);
  // The next new note is another one.
  await ui.nav.getByRole("button", { name: "New note" }).click();
  await expect(ui.noteTitle).toHaveValue("");
});

test("HTML in a note is shown as text", async ({ open }) => {
  const db = withNote();
  db.notes[0].text = `<img src=x onerror="window.bad=1"><script>window.bad=1</script> [x](javascript:window.bad=1)`;
  const { page, ui } = await open({ db, at: "/note/" + id });
  await ui.noteText.getByText("<script>").waitFor();
  await expect(ui.noteText.locator("img:not(.ProseMirror-separator), script, a[href]")).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).bad)).toBeUndefined();
});

test("a failed save is shown, kept through a reload, and made good", async ({ open }) => {
  const db = withNote();
  const { page, ui } = await open({ db, at: "/note/" + id, allowErrors: [/ERR_|500/] });
  await expect(ui.noteText).toContainText("atoms");
  await page.route("**/v2/notes/save", (route) => route.abort());
  await ui.noteText.fill("Written on a train.");
  const problem = page.getByRole("main").getByRole("alert");
  await expect(problem).toContainText("Your words are kept on this device.");
  await page.getByText("Not saved", { exact: true }).waitFor();
  // Going elsewhere in the app and back keeps them too.
  await ui.nav.getByRole("link", { name: /^Library/ }).click();
  await ui.row("Why I like primes").click();
  await expect(ui.noteText).toHaveText("Written on a train.");
  await page.reload();
  await expect(ui.noteText).toHaveText("Written on a train.");
  expect(db.notes[0].text).not.toContain("train");
  await page.unroute("**/v2/notes/save");
  await problem.getByRole("button", { name: "Try again" }).click();
  await stored(db, "Written on a train.");
  await expect(problem).toHaveCount(0);
  expect(db.notes[0].rev).toBe(4);
  // The message goes when saving starts, the draft when the answer is there.
  const left = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes("note-draft")));
  await expect.poll(left, "no draft stays behind").toEqual([]);
});

test("a save whose answer was lost isn't taken for someone else's", async ({ open }) => {
  const db = withNote();
  const { page, ui } = await open({ db, at: "/note/" + id, allowErrors: [/ERR_|409/] });
  await expect(ui.noteText).toContainText("atoms");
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
  await stored(db, "One two");
  expect(db.notes[0].rev).toBe(5);
  await expect(page.getByRole("button", { name: "Keep both" })).toHaveCount(0);
});

test("a change made elsewhere is never overwritten without asking", async ({ open }) => {
  const db = withNote();
  const { page, ui } = await open({ db, at: "/note/" + id, allowErrors: [/409/] });
  await expect(ui.noteText).toContainText("atoms");
  Object.assign(db.notes[0], { text: "From my phone.", rev: 4 });
  await ui.noteText.fill("From my laptop.");
  const problem = page.getByRole("main").getByRole("alert");
  await problem.getByText("changed somewhere else").waitFor();
  // What is typed meanwhile is part of our version, and survives a reload.
  await ui.noteText.press("End");
  await ui.noteText.pressSequentially(" More.");
  expect(db.notes[0].text).toBe("From my phone.");
  await page.reload();
  await expect(ui.noteText).toHaveText("From my laptop. More.");
  await problem.getByRole("button", { name: "Keep both" }).click();
  await expect(ui.noteText).toHaveText("From my phone.");
  await expect.poll(() => db.notes.map((n: any) => [n.title, n.text])).toEqual([
    ["Why I like primes", "From my phone."],
    ["Why I like primes (my version)", "From my laptop. More."],
  ]);
  await page.getByRole("button", { name: "Open" }).click();
  await expect(ui.noteText).toHaveText("From my laptop. More.");
  // Or ours can replace it.
  Object.assign(db.notes[1], { text: "Again from my phone.", rev: 7 });
  await ui.noteText.fill("Mine.");
  await problem.getByRole("button", { name: "Replace with mine" }).click();
  await stored(db, "Mine.", 1);
  expect(db.notes[1].rev).toBe(8);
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
  await expect(ui.noteText).toContainText("atoms");
  db.notes = [];
  await ui.noteText.fill("Still here.");
  await page.getByRole("button", { name: "Save as a new note" }).click();
  await expect.poll(() => db.notes.map((n: any) => n.text)).toEqual(["Still here."]);
  await expect(ui.noteText).toHaveText("Still here.");
  expect(db.notes[0].id).not.toBe(id);
  await at(page, "/note/" + db.notes[0].id);
});

test("an imported file is a note like any other", async ({ open }) => {
  const primes = sourceId("Maths/Primes.md");
  const { page, ui, db } = await open({ at: "/note/" + primes, clock: "flow" });
  await expect(ui.noteTitle).toHaveValue("Primes");
  await ui.noteText.getByRole("heading", { name: "Euclid’s argument" }).waitFor();
  await expect(page.getByRole("complementary", { name: "Details" }), "closed at first").toHaveCount(0);
  await page.getByRole("button", { name: "Details" }).click();
  await page.getByText("Maths/Primes.md").waitFor();
  const card = page.getByRole("region", { name: "In your graph" });
  await card.getByText("5 propositions · 3 chains").waitFor();
  await expect(card.getByRole("link")).toHaveCount(4);
  await card.getByRole("button", { name: "Show all 5" }).click();
  await expect(card.getByRole("link")).toHaveCount(5);
  // Written in: only that line is another.
  const before = noteOf(db, primes).text;
  await ui.noteText.getByText("So no finite list holds every prime.").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Ever.");
  await expect.poll(() => noteOf(db, primes).text).toBe(before.replace("every prime.", "every prime. Ever."));
  await card.getByRole("link", { name: /^Infinitely many primes/ }).click();
  await at(page, "/graph/n_InfPrimes001");
  await ui.details("Infinitely many primes").waitFor();
});

test("an earlier version can be looked at and gone back to", async ({ open }) => {
  const db = withNote();
  const { page, ui } = await open({ db, at: "/note/" + id });
  await expect(ui.noteText).toContainText("atoms");
  const before = db.notes[0].text;
  await ui.noteText.fill("All gone.");
  await stored(db, "All gone.");
  await page.getByRole("button", { name: "Details" }).click();
  await page.getByRole("region", { name: "Earlier versions" }).getByRole("button").first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("atoms").waitFor();
  await dialog.getByRole("button", { name: "Go back to this" }).click();
  await stored(db, before);
  await expect(ui.noteText).toContainText("atoms");
  await page.getByRole("button", { name: "Undo" }).click();
  await stored(db, "All gone.");
});

test("while the site can’t store for a moment, nothing is lost and nothing alarms", async ({ open }) => {
  const db = withNote();
  db.fail = { ...db.fail, "/v2/notes/save": { status: 503, error: "One moment." } };
  const { page, ui } = await open({ db, at: "/note/" + id, clock: "flow", allowErrors: [/503/] });
  await expect(ui.noteText).toContainText("atoms");
  await ui.noteText.fill("During an update.");
  await expect.poll(() => db.log.filter((p: string) => p === "/v2/notes/save").length).toBeGreaterThan(0);
  await page.clock.runFor(8000);
  await page.getByText("Not saved yet").waitFor();
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  delete db.fail["/v2/notes/save"];
  await page.clock.runFor(31_000);
  await stored(db, "During an update.");
  await expect(page.getByText("Not saved yet")).toHaveCount(0);
});

test("a reply goes on streaming while a note is written", async ({ open }) => {
  const { page, ui, db } = await open({ live: true });
  await ui.message.fill("Hello");
  await ui.send.click();
  await stream(page, { type: "chat", id: "c_Live00000001", title: "Hello" }, { type: "text", text: "First half" });
  await ui.nav.getByRole("button", { name: "New note" }).click();
  await ui.noteTitle.fill("Meanwhile");
  await stream(page, { type: "text", text: ", second half." }, { type: "done", messageId: "m_1", usd: 0 }, null);
  await expect.poll(() => db.notes[0]?.title).toBe("Meanwhile");
  await ui.section("Chats").getByRole("link", { name: "Hello" }).click();
  await ui.replies.getByText("First half, second half.").waitFor();
});

test("a note fits a phone", async ({ open }) => {
  const db = withNote();
  const { page, ui } = await open({ db, at: "/note/" + id, phone: true });
  await expect(ui.noteText).toContainText("atoms");
  await noOverflow(page);
  await page.getByRole("button", { name: "Details" }).tap();
  // It has slid in.
  await page.getByRole("button", { name: "Close details" }).tap({ trial: true });
  await page.getByRole("region", { name: "In your graph" }).waitFor();
  await noOverflow(page);
});
