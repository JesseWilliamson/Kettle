// Notes in the graph, where propositions come from, how well they're known, and fact checks.
import { iso, seed, sourceId, written } from "../support/account";
import { at, expect, noOverflow, place, test } from "../support/app";
import { locate } from "../support/graph";
import { openGraph } from "../support/graph-view";

const id = "note_Seed00000001";
const file = sourceId("Maths/Primes.md");
const atoms = "They are the **atoms** of arithmetic.";
const proposition = (id: string, name: string, statement: string, provenance: object[]) => ({
  id,
  name,
  statement,
  aliases: [],
  createdAt: iso(Date.now() - 86400e3),
  provenance,
});
const claim = (o = {}) => ({
  id: "cl_1",
  quote: "Every number is a product of primes",
  verdict: "disputed",
  reason: "1 isn’t a product of primes, and neither is 0.",
  correction: "Every whole number above 1 is a product of primes",
  evidence: [{ title: "Fundamental theorem of arithmetic", url: "https://example.org/fta" }],
  checkedAt: iso(),
  propositions: ["n_Factoring001"],
  ...o,
});
/** A written note with two propositions, one of them also shown in a chat, and checked facts. */
function known(claims = [claim()]) {
  const db = seed();
  const note = { source: "note:" + id };
  db.notes.push(written());
  db.nodes.push(proposition("n_Factoring001", "Products of primes", "Every number is a product of primes.", [note]));
  db.nodes.find((n) => n.id === "n_PrimeFactor1").provenance.push(note);
  db.checks[id] = { read: { state: "done", at: iso(), rev: 3 }, check: { state: "done", at: iso() }, claims };
  db.still = true;
  return db;
}

test("notes are drawn beside the propositions they hold, open when clicked, and can be hidden", async ({ open }) => {
  const data = known();
  const { page, ui, trace, soon, rest, moveTo } = await openGraph(
    open,
    { nodes: data.nodes, chains: data.chains, sources: data.sources, notes: data.notes, checks: data.checks },
    { settings: { notes: true, labels: 1 } },
  );
  await expect(ui.graph).toHaveAccessibleName(/^Knowledge graph with 7 propositions, 2 notes and 3 chains/);
  await soon((f) => f.labels.length === 9, "every label is drawn");
  const names = (await rest()).labels.map((l) => l.name);
  expect(names).toContain("▤ Why I like primes · 1 disputed");
  expect(names).toContain("▤ Primes.md");
  expect(names).toContain("Products of primes · disputed");
  const frame = await trace();
  const note = locate(frame, "▤ Why I like primes · 1 disputed");
  expect(note.color, "a note has its own colour").not.toBe(locate(frame, "Twin primes").color);
  // Three joints of two premises each make one line per premise and one out, or a plain link; notes add seven.
  await ui.button("Graph settings").click();
  await page.getByRole("switch", { name: "Notes" }).click();
  await expect(ui.graph).toHaveAttribute("data-notes", "0");
  await expect(ui.graph).toHaveAttribute("data-nodes", "7");
  await soon((f) => !f.labels.some((l) => l.name.startsWith("▤")), "the notes are gone");
  await page.getByRole("switch", { name: "Notes" }).click();
  await soon((f) => f.labels.length === 9, "they are back");
  await ui.button("Graph settings").click();
  await moveTo(locate(await rest(), "▤ Why I like primes · 1 disputed"));
  await page.mouse.down();
  await page.mouse.up();
  await at(page, "/note/" + id);
});

test("a filter keeps the notes of what it finds, and colouring by recall has words", async ({ open }) => {
  const { page, ui } = await open({ db: known(), at: "/graph" });
  await expect(ui.graph).toHaveAttribute("data-notes", "2");
  await ui.button("Graph settings").click();
  await page.getByRole("textbox", { name: /Search/ }).first().fill("twin");
  await expect(ui.graph).toHaveAttribute("data-nodes", "1");
  await expect(ui.graph).toHaveAttribute("data-notes", "0");
  await page.getByRole("textbox", { name: /Search/ }).first().fill("");
  await expect(ui.graph).toHaveAttribute("data-notes", "2");
  const legend = page.getByRole("list", { name: "How well you know it" });
  await expect(legend, "off until asked for").toHaveCount(0);
  await page.getByRole("switch", { name: "Colour by recall" }).click();
  await expect(legend.getByRole("listitem")).toHaveText(["Likely to recall", "Fading", "Probably forgotten", "Not tested yet"]);
});

test("a proposition says where it came from, whether it was tested, and what is disputed", async ({ open }) => {
  const { page, ui } = await open({ db: known(), at: "/graph/n_PrimeFactor1" });
  const both = ui.details("Every number has a prime factor");
  await both.getByText("You’d likely recall this 82 %").waitFor();
  await both.getByText(/You got it right when last tested, (yesterday|today)/).waitFor();
  await both.getByText("This is in your notes, and you’ve shown you know it in chats.").waitFor();
  await expect(both.getByRole("list", { name: "Notes" }).getByRole("link")).toHaveText(["Maths/Primes.md", "Why I like primes"]);
  await expect(both.getByRole("list", { name: "Answers" }).getByRole("link")).toHaveText(["Prime numbers"]);
  await page.goto("/graph/n_Factoring001");
  const one = ui.details("Products of primes");
  await one.getByText("Not tested yet").waitFor();
  await expect(one).not.toContainText("%");
  await one.getByText("This came from your notes.").waitFor();
  await one.getByText("A fact check disputes this").waitFor();
  await one.getByText("1 isn’t a product of primes, and neither is 0.").waitFor();
  await one.getByRole("link", { name: "See it in the note" }).click();
  await at(page, "/note/" + id);
});

test("a disputed claim offers a correction to use or dismiss, and the note is never changed without asking", async ({ open }) => {
  const db = known([
    claim(),
    claim({ id: "cl_2", quote: atoms, reason: "A figure of speech.", correction: undefined, evidence: undefined, propositions: [] }),
    claim({ id: "cl_3", quote: "Only one way", verdict: "holds", reason: "", propositions: [] }),
    claim({ id: "cl_4", quote: "words that were edited away", propositions: [] }),
  ]);
  const { page, ui } = await open({ db, at: "/note/" + id });
  const check = page.getByRole("region", { name: "Fact check" });
  const disputed = check.getByRole("group", { name: "Disputed claim" });
  await expect(disputed, "a claim that is no longer in the note is left out").toHaveCount(2);
  await expect(disputed.first().getByRole("link")).toHaveAttribute("href", "https://example.org/fta");
  await check.getByText("1 claim holds up").waitFor();
  await check.getByText("Claims may be looked up on the web.").waitFor();
  const before = await ui.noteText.inputValue();
  expect(before).toBe(db.notes[0].text);
  // Keeping the words is remembered, and can be taken back.
  await disputed.filter({ hasText: "figure of speech" }).getByRole("button", { name: "Keep mine" }).click();
  await expect(disputed).toHaveCount(1);
  await expect.poll(() => db.checks[id].claims[1].dismissedAt).toBeTruthy();
  await page.reload();
  await expect(disputed).toHaveCount(1);
  await check.getByText("1 disputed claim you kept").click();
  await check.getByRole("button", { name: "Flag it again" }).click();
  await expect(disputed).toHaveCount(2);
  // The correction replaces those words only, and Undo brings them back.
  await disputed.first().getByRole("button", { name: "Use this wording" }).click();
  await expect(ui.noteText).toHaveValue(before.replace(claim().quote, claim().correction!));
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(ui.noteText).toHaveValue(before);
});

test("a note is read once editing is over, not while it goes on", async ({ open }) => {
  const db = known();
  const { page, ui } = await open({ db, at: "/note/" + id, clock: "flow" });
  const reads = () => db.log.filter((p) => p === "/v2/notes/read").length;
  await ui.noteText.fill("First words.");
  await expect.poll(() => db.notes[0].text).toBe("First words.");
  await page.clock.runFor(30_000);
  await ui.noteText.fill("First words, and more.");
  await expect.poll(() => db.notes[0].text).toBe("First words, and more.");
  await page.clock.runFor(30_000);
  expect(reads(), "a pause of 30 seconds isn’t the end").toBe(0);
  await page.clock.runFor(20_000);
  await expect.poll(reads).toBe(1);
  // Leaving is.
  await ui.noteText.fill("Last words.");
  await ui.nav.getByRole("link", { name: /^Library/ }).click();
  await expect.poll(reads).toBe(2);
  expect(db.notes[0].text).toBe("Last words.");
  // Opening a note and leaving it changes nothing.
  await page.getByRole("link", { name: "Why I like primes" }).first().click();
  await ui.noteText.waitFor();
  await ui.nav.getByRole("link", { name: /^Library/ }).click();
  await page.getByRole("table", { name: "Library" }).waitFor();
  expect(reads()).toBe(2);
});

test("running, failed and over budget each say so, and an import can be checked", async ({ open }) => {
  const db = known([]);
  Object.assign(db.checks[id], { read: { state: "budget", at: iso(), rev: 3 }, check: { state: "failed", at: iso() } });
  db.checks[file] = { check: { state: "running", at: iso() }, claims: [] };
  const { page } = await open({ db, at: "/note/" + id });
  await page.getByText("This month’s budget is used up. The rest of this note will be read next month.").waitFor();
  const check = page.getByRole("region", { name: "Fact check" });
  await check.getByText("Some claims couldn’t be checked.").waitFor();
  await check.getByRole("button", { name: "Try again" }).click();
  await check.getByText("Nothing here to check.").waitFor();
  await page.goto("/note/" + file);
  await check.getByText("Checking the facts in this note").waitFor();
  delete db.checks[file];
  await page.reload();
  await check.getByRole("button", { name: "Check facts" }).click();
  await expect.poll(() => db.checks[file]?.check.state).toBe("done");
});

test("hostile text from a note or the web stays text", async ({ open }) => {
  const bad = `<img src=x onerror="window.bad=1">`;
  const db = known([
    claim({ quote: atoms, reason: bad, correction: bad, evidence: [{ title: bad, url: "javascript:window.bad=1" }] }),
  ]);
  db.notes[0].title = bad;
  const { page, ui } = await open({ db, at: "/note/" + id });
  const check = page.getByRole("region", { name: "Fact check" });
  await check.getByText(bad).first().waitFor();
  await expect(check.locator("img, a[href^=javascript]")).toHaveCount(0);
  await page.goto("/graph/n_Factoring001");
  await ui.details().getByRole("link", { name: bad }).waitFor();
  expect(await page.evaluate(() => (window as any).bad)).toBeUndefined();
});

test("the Library counts what a note added and what is disputed; Settings turns checks off", async ({ open }) => {
  const db = known();
  const { page, ui } = await open({ db, at: "/library" });
  await expect(ui.row("Why I like primes")).toContainText("1 disputed");
  await expect(ui.row("Why I like primes")).toContainText("2 propositions");
  await page.goto("/settings/notes");
  const web = page.getByRole("switch", { name: "Look claims up on the web" });
  await web.click();
  await expect.poll(() => db.checkSettings).toEqual({ facts: true, web: false });
  await page.getByRole("switch", { name: "Check facts in notes" }).click();
  await expect.poll(() => db.checkSettings.facts).toBe(false);
  await expect(web).toBeDisabled();
});

test("the keyboard finds a note from the graph", async ({ open }) => {
  const { page, ui } = await open({ db: known(), at: "/graph" });
  await ui.graph.focus();
  await page.keyboard.press("/");
  await page.keyboard.type("like primes");
  await page.getByRole("option", { name: /Why I like primes/ }).waitFor();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await at(page, "/note/" + id);
});

test("on a phone, a note and a proposition say the same", async ({ open }) => {
  const { page, ui } = await open({ db: known(), at: "/note/" + id, phone: true });
  const check = page.getByRole("region", { name: "Fact check" });
  await check.getByRole("button", { name: "Keep mine" }).scrollIntoViewIfNeeded();
  await noOverflow(page);
  const box = await check.getByRole("button", { name: "Keep mine" }).boundingBox();
  expect(box!.height, "big enough to tap").toBeGreaterThanOrEqual(40);
  await page.getByRole("region", { name: "In your graph" }).getByRole("link", { name: /Products of primes/ }).click();
  expect(await place(page)).toBe("/graph/n_Factoring001");
  await page.getByText("Not tested yet").waitFor();
  await page.getByText("A fact check disputes this").waitFor();
  await noOverflow(page);
});
