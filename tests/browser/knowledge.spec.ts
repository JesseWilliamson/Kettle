// Notes in the graph, where propositions come from, how well they're known, and fact checks.
import { iso, sourceId } from "../support/account";
import { at, expect, go, noOverflow, place, test } from "../support/app";
import { locate } from "../support/graph";
import { openGraph } from "../support/graph-view";
import { atoms, claim, id, known, learning } from "../support/knowledge";
import { ask, pendulum } from "../support/questions";

const file = sourceId("Maths/Primes.md");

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
  await ui.button("Graph settings").click();
  await page.getByRole("switch", { name: "Notes" }).click();
  await expect(ui.graph).toHaveAttribute("data-notes", "0");
  await expect(ui.graph).toHaveAttribute("data-nodes", "7");
  await soon((f) => !f.labels.some((l) => l.name.startsWith("▤")), "the notes are gone");
  await page.getByRole("switch", { name: "Notes" }).click();
  await soon((f) => f.labels.length === 9, "they are back");
  await ui.button("Close graph settings").click();
  await moveTo(locate(await rest(), "▤ Why I like primes · 1 disputed"));
  await page.mouse.down();
  await page.mouse.up();
  await at(page, "/note/" + id);
});

test("a filter keeps the notes of what it finds", async ({ open }) => {
  const { page, ui } = await open({ db: known(), at: "/graph" });
  await expect(ui.graph).toHaveAttribute("data-notes", "2");
  await ui.button("Graph settings").click();
  await page.getByLabel("Filter propositions").fill("twin");
  await expect(ui.graph).toHaveAttribute("data-nodes", "1");
  await expect(ui.graph).toHaveAttribute("data-notes", "0");
  await page.getByLabel("Filter propositions").fill("");
  await expect(ui.graph).toHaveAttribute("data-notes", "2");
});

test("lightness shows how well something is known, and an outline what was never tested, unless it is switched off", async ({ open }) => {
  const data = learning();
  Object.assign(data.recall, { n_InfPrimes001: { now: 0.5, testedAt: iso(), last: 3, answers: 1 } });
  const level = (colour: string) => {
    expect(colour, "a grey without a hue").toMatch(/^#([\da-f]{2})\1\1$/);
    return parseInt(colour.slice(1, 3), 16);
  };
  for (const theme of ["dark", "light"] as const) {
    const { page, ui, button, rest, soon, canvas } = await openGraph(open, { ...data, still: true }, { theme, settings: { notes: true } });
    const plain = await canvas.evaluate((el) => getComputedStyle(el).getPropertyValue("--graph-node").trim());
    const names = ["Every number has a prime factor", "Infinitely many primes", "Equal reciprocals", "Cancelling in fractions"];
    // 82 %, 50 %, explained (30 %) and a gap (0 %): each further from the background.
    const frame = await rest();
    const levels = names.map((name) => level(locate(frame, name).color));
    const sorted = [...levels].sort((a, b) => (theme === "dark" ? b - a : a - b));
    expect(levels).toEqual(sorted);
    expect(new Set(levels).size).toBe(4);
    // Never tested: an outline in the plain colour, not a dark or a light dot.
    const ringed = (f: any, name: string) => f.rings.filter((r: any) => Math.abs(r.x - locate(f, name).x) < 0.1 && Math.abs(r.y - locate(f, name).y) < 0.1);
    expect(ringed(frame, "Products of primes \u00b7 disputed").map((r: any) => r.color)).toEqual([plain]);
    for (const name of [...names, "\u25A4 Primes.md"]) expect(ringed(frame, name), name + " is filled").toEqual([]);
    await expect(ui.graphKey).toHaveText("Hardly knownWell known");
    // Colours take its place, and each choice is remembered.
    await button("Graph settings").click();
    await button("Groups").click();
    const [colour, lightness] = ["Colour", "Lightness"].map((what) => page.getByRole("switch", { name: what + " by recall" }));
    await expect(lightness).toBeChecked();
    await colour.click();
    await expect(lightness, "one at a time").not.toBeChecked();
    await soon((f) => names.map((name) => locate(f, name).color).join() === "#62bbad,#ecae68,#b49ae9,#b49ae9", "a colour for each band");
    await expect(ui.graphKey).toHaveText("Hardly knownWell known");
    await colour.click();
    await soon((f) => !f.rings.length && names.every((name) => locate(f, name).color === plain), "neither: all alike");
    await expect(ui.graphKey, "with nothing to explain").toHaveCount(0);
    await page.reload();
    await soon((f) => f.dots.length > 0 && names.every((name) => locate(f, name).color === plain), "still off after a reload");
    await page.close();
  }
});

test("a proposition's card says how well it is known", async ({ open }) => {
  const { page, ui } = await open({ db: known(), at: "/graph/n_PrimeFactor1" });
  await ui.details("Every number has a prime factor").getByText("82 % likely to recall").waitFor();
  await go(page, "/graph/n_Factoring001");
  const untested = ui.details("Products of primes");
  await untested.getByText("Not tested yet").waitFor();
  await expect(untested).not.toContainText("%");
  // Shown in a chat before answers were graded.
  await go(page, "/graph/n_TwinPrimes01");
  await ui.details("Twin primes").getByText("No estimate yet").waitFor();
});

test("a disputed claim offers a correction to use or dismiss, and the note is never changed without asking", async ({ open }) => {
  const db = known([
    claim(),
    claim({ id: "cl_2", quote: atoms, reason: "A figure of speech.", correction: undefined, evidence: undefined, propositions: [] }),
    claim({ id: "cl_3", quote: "Only one way", verdict: "holds", reason: "", propositions: [] }),
    claim({ id: "cl_4", quote: "words that were edited away", propositions: [] }),
  ]);
  const { page, ui } = await open({ db, at: "/note/" + id });
  const details = () => page.getByRole("button", { name: "Details" }).click();
  // One can be in several pieces, around words in bold.
  const marked = () => ui.noteText.locator(".ne-claim").evaluateAll((all: HTMLElement[]) => new Set(all.map((e) => e.dataset.claim)).size);
  await expect.poll(marked, "marked in the text").toBe(2);
  await details();
  const check = page.getByRole("region", { name: "Fact check" });
  const disputed = check.getByRole("group", { name: "Disputed claim" });
  await expect(disputed, "a claim that is no longer in the note is left out").toHaveCount(2);
  await expect(disputed.first().getByRole("link")).toHaveAttribute("href", "https://example.org/fta");
  await check.getByText("1 claim holds up").waitFor();
  const before = db.notes[0].text;
  // Keeping the words is remembered, and can be taken back.
  await disputed.filter({ hasText: "figure of speech" }).getByRole("button", { name: "Dismiss" }).click();
  await expect(disputed).toHaveCount(1);
  await expect.poll(marked).toBe(1);
  await expect.poll(() => db.checks[id].claims[1].dismissedAt).toBeTruthy();
  await page.reload();
  await details();
  await expect(disputed).toHaveCount(1);
  await check.getByText("1 dismissed").click();
  await check.getByRole("button", { name: "Flag it again" }).click();
  await expect(disputed).toHaveCount(2);
  // The correction replaces those words only, and Undo brings them back.
  // The words themselves lead to the same.
  await ui.noteText.locator("[data-claim=cl_1]").first().click();
  const card = page.getByRole("dialog", { name: "Disputed claim" });
  await card.getByText("1 isn’t a product of primes").waitFor();
  await card.getByRole("button", { name: "Use this wording" }).click();
  await expect.poll(() => db.notes[0].text).toBe(before.replace(claim().quote, claim().correction!));
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => db.notes[0].text).toBe(before);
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
  await page.getByRole("button", { name: "Details" }).click();
  await page.getByText("This month’s budget is used up. The rest will be read next month.").waitFor();
  const check = page.getByRole("region", { name: "Fact check" });
  await check.getByText("Some claims couldn’t be checked.").waitFor();
  await check.getByRole("button", { name: "Try again" }).click();
  await check.getByText("Nothing to dispute").waitFor();
  await go(page, "/note/" + file);
  await page.getByRole("button", { name: "Details" }).click();
  await check.getByText("Checking", { exact: true }).waitFor();
  delete db.checks[file];
  await go(page, "/library");
  await page.getByRole("table", { name: "Library" }).waitFor();
  await go(page, "/note/" + file);
  await page.getByRole("button", { name: "Details" }).click();
  await check.getByRole("button", { name: "Check facts" }).click();
  await expect.poll(() => db.checks[file]?.check.state).toBe("done");
});

test("hostile text from a note or the web stays text", async ({ open }) => {
  const bad = `<img src=x onerror="window.bad=1">`;
  const db = known([
    claim({ quote: atoms, reason: bad, correction: bad, evidence: [{ title: bad, url: "javascript:window.bad=1" }] }),
  ]);
  db.notes[0].title = bad;
  db.nodes.find((n) => n.id === "n_Factoring001")!.statement = bad;
  const { page, ui } = await open({ db, at: "/note/" + id });
  await page.getByRole("button", { name: "Details" }).click();
  const check = page.getByRole("region", { name: "Fact check" });
  await check.getByText(bad).first().waitFor();
  await expect(check.locator("img, a[href^=javascript]")).toHaveCount(0);
  await go(page, "/graph/n_Factoring001");
  await ui.details("Products of primes").getByText(bad).waitFor();
  await expect(ui.details().locator("img")).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).bad)).toBeUndefined();
});

test("the Library counts what a note added and what is disputed; Settings turns checks off", async ({ open }) => {
  const db = known();
  const { page, ui } = await open({ db, at: "/library" });
  await expect(ui.row("Why I like primes")).toContainText("1 disputed");
  await expect(ui.row("Why I like primes")).toContainText("2 propositions");
  await go(page, "/settings/notes");
  const web = page.getByRole("switch", { name: "Look claims up on the web" });
  await web.click();
  await expect.poll(() => db.checkSettings).toEqual({ facts: true, web: false, lookups: true });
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

test("a card tells a gap and an explained idea from one that was never tested", async ({ open }) => {
  const { page, ui } = await open({ db: learning(), at: "/graph/n_Cancelling01" });
  await ui.details("Cancelling in fractions").getByText("0 %, still to learn").waitFor();
  await go(page, "/graph/n_Reciprocal01");
  await ui.details("Equal reciprocals").getByText("30 %, explained but not tested yet").waitFor();
});

test("a reply shows what Claude added, opens it, and takes it out again", async ({ open }) => {
  const added = { id: "n_Reciprocal01", name: "Equal reciprocals", how: "told" };
  const old = { id: "n_TwinPrimes01", name: "Twin primes", how: "told", had: true };
  const { page, ui, db } = await open({
    reply: (_: unknown, { db, chat }: any) => {
      const full = learning();
      db.nodes.push(full.nodes.find((n) => n.id === added.id));
      Object.assign(db.recall, { [added.id]: full.recall[added.id] });
      chat.messages.push({ id: "m_added", role: "assistant", text: "Done.", at: iso(), usd: 0.01, added: [added, old] });
      return [{ type: "added", added }, { type: "added", added: old }, { type: "text", text: "Done." }, { type: "done", messageId: "m_added", usd: 0.01 }];
    },
  });
  await ui.message.fill("That makes sense. Make it a proposition");
  await ui.send.click();
  const list = page.getByRole("list", { name: "In your graph" });
  await expect(list.getByRole("listitem")).toHaveText([/^Added to your graph:\s*Equal reciprocals\s*Remove$/, /^Already in your graph:\s*Twin primes$/]);
  await page.reload();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await list.getByRole("button", { name: "Remove Equal reciprocals from your graph" }).click();
  await page.getByText("Removed from your graph.").waitFor();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  expect(db.deletes).toEqual([{ nodeId: added.id }]);
  await list.getByRole("button", { name: "Twin primes" }).click();
  await at(page, "/graph/n_TwinPrimes01");
});

test("under the reply to an answer stands the idea it was missing, until it is removed", async ({ open }) => {
  const db = learning();
  const { page } = await ask(open, pendulum, { db, answer: { choice: 2, confidence: 80, thinking: "they cancel" } });
  const list = page.getByRole("list", { name: "In your graph" });
  await expect(list.getByRole("listitem")).toHaveText([/^Still to learn, in your graph:\s*Cancelling in fractions\s*Remove$/]);
  await expect(page.getByRole("article", { name: "Reply" }).last()).toContainText("Cancelling in fractions");
  await list.getByRole("button", { name: /^Remove/ }).click();
  await expect(list).toHaveCount(0);
  expect(db.deletes).toEqual([{ nodeId: "n_Cancelling01" }]);
});

test("a gap that an answer has closed since is no longer called one", async ({ open }) => {
  const db = learning();
  db.recall.n_Cancelling01 = { now: 0.99, testedAt: iso(), last: 3, answers: 2 };
  const { page } = await ask(open, pendulum, { db, answer: { choice: 2, confidence: 80, thinking: "they cancel" } });
  await expect(page.getByRole("list", { name: "In your graph" }).getByRole("listitem")).toHaveText([/^In your graph:\s*Cancelling in fractions$/]);
});

test("on a phone, a note and a proposition say the same", async ({ open }) => {
  const { page, ui } = await open({ db: known(), at: "/note/" + id, phone: true });
  await page.getByRole("button", { name: "Details" }).tap();
  const check = page.getByRole("region", { name: "Fact check" });
  await check.getByRole("button", { name: "Dismiss" }).scrollIntoViewIfNeeded();
  await noOverflow(page);
  const box = await check.getByRole("button", { name: "Dismiss" }).boundingBox();
  expect(box!.height, "big enough to tap").toBeGreaterThanOrEqual(40);
  await page.getByRole("region", { name: "In your graph" }).getByRole("link", { name: /Products of primes/ }).click();
  expect(await place(page)).toBe("/graph/n_Factoring001");
  await ui.details("Products of primes").getByText("Not tested yet").waitFor();
  await noOverflow(page);
});
