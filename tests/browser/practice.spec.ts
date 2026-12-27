// Practice (cloud/PRACTICE.md): the year, beginning, a session one question at
// a time, and what is still there after a reload or a failure. What the server
// asks and how it judges is scripted (tests/support/practice.ts).
import type { Page } from "@playwright/test";
import { seed } from "../support/account";
import { at, expect, go, noOverflow, stream, test, type OpenOptions } from "../support/app";
import { drawing } from "../support/draw";
import { locate } from "../support/graph";
import { openGraph } from "../support/graph-view";
import * as P from "../support/practice";

// The app being replaced has no practice.
test.skip(process.env.TEST_APP === "old");

const now = Date.parse("2026-12-26T10:00:00+11:00");
const minutes = (iso: string) => Date.parse(iso) / 60_000;
/** An account at a fixed time, which goes on from there. */
function practising(more: Partial<P.Practice> = {}): OpenOptions & { db: any } {
  const db: any = seed();
  db.practice = P.practice(now, more);
  return { db, at: "/practice", clock: "flow", now };
}
/** In the middle of a session, at its last question. */
function inside(items: Parameters<typeof P.session>[1], more: Parameters<typeof P.session>[2] = {}, left: P.Scripted[] = []) {
  const o = practising();
  o.db.practice.sessions[P.sessionId] = P.session(now, items, more, left);
  return { ...o, at: "/practice/" + P.sessionId };
}
const session = (page: Page) => {
  const card = page.getByRole("form", { name: "Question" });
  return {
    card,
    box: card.getByRole("textbox", { name: /^Your (answer|thinking)/ }),
    sure: card.getByRole("slider", { name: "How sure are you?" }),
    submit: card.getByRole("button", { name: "Submit answer" }),
    unknown: card.getByRole("button", { name: "I don’t know" }),
    next: page.getByRole("button", { name: /^(Next question|Finish)$/ }),
    progress: page.getByRole("progressbar", { name: "Questions answered" }),
    about: page.getByRole("region", { name: "What it was about" }),
    verdict: (name: string) => page.getByRole("heading", { name, exact: true }),
    /** Presses the button once it no longer takes a second Enter for the first. */
    async goOn() {
      const { next } = session(page);
      await next.waitFor();
      await page.clock.fastForward(700);
      await next.click();
    },
  };
};

test.describe("the page before a session", () => {
  test("shows a year of answers by the person's own days, for the pointer, the keyboard and a screen reader", async ({ open }) => {
    const o = practising();
    o.db.practice.home = P.home(now, {
      // Sydney is 11 hours ahead: the first two are on the 25th there, though not yet in Greenwich.
      answers: ["2026-12-24T13:05Z", "2026-12-24T13:40Z", "2026-12-25T12:59Z", "2026-12-25T13:00Z", "2026-03-02T04:00Z"].map(minutes),
    });
    const { page } = await open(o);
    await page.getByText("5 answers in the last year, on 3 days · 2 of the last 7 days", { exact: true }).waitFor();
    const day = (name: string | RegExp) => page.getByRole("gridcell", { name });
    await expect(day("3 answers on Friday 25 December")).toHaveCount(1);
    await expect(day("1 answer on Saturday 26 December")).toHaveCount(1);
    await expect(page.getByRole("gridcell"), "53 weeks, up to today").toHaveCount(371 - 1);
    await expect(page.getByText("5 answers in the last year, on 3 days, most of them on Friday 25 December: 3.")).toHaveCount(1);

    // Hook: the figures above a day are for the eye, a screen reader has the day's name.
    const figures = page.locator("[aria-hidden=true]", { hasText: /^(\d+|No) answers?/ });
    await day("3 answers on Friday 25 December").hover();
    await expect(figures).toHaveText("3 answers · Friday 25 December");
    await page.getByRole("heading", { name: "Practice", level: 1 }).hover();
    await expect(figures).toHaveCount(0);

    // Today is the one stop for Tab, and the arrows go on from there.
    await page.keyboard.press("Tab");
    for (let i = 0; i < 30 && !(await day(/^1 answer on Saturday 26/).evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(day(/^1 answer on Saturday 26/)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(day(/^3 answers on Friday 25/)).toBeFocused();
    await expect(figures).toHaveText("3 answers · Friday 25 December");
    await page.keyboard.press("ArrowLeft");
    await expect(day("No answers on Friday 18 December")).toBeFocused();
    await page.keyboard.press("End");
    await expect(day(/^1 answer on Saturday 26/)).toBeFocused();
  });

  test("says what is next and why, and starts a session as long as chosen", async ({ open }) => {
    const { page, db, ui } = await open(practising());
    const next = page.getByRole("region", { name: "Up next" });
    await expect(next.getByRole("listitem")).toHaveCount(5);
    await expect(next.getByRole("listitem").nth(0)).toContainText("Product plus oneMissed yesterday");
    await expect(next.getByRole("listitem").nth(0)).toContainText("31 %");
    await expect(next.getByRole("listitem").nth(1)).toContainText("“Infinitely many primes” rests on it");
    await expect(next.getByRole("listitem").nth(3)).toContainText("Known from short questions only, so now in full");
    await page.getByRole("radio", { name: "10 questions" }).click();
    await ui.button("Start").click();
    await at(page, /^\/practice\/c_/);
    expect(db.practice.starts).toEqual([{ length: 10, place: "keys" }]);
    await session(page).card.waitFor();
    await expect(ui.nav, "nothing beside the question").toHaveCount(0);
    await page.getByRole("button", { name: "Leave the session" }).click();
    await at(page, "/practice");
    await page.getByText("0 of 10 questions answered").or(page.getByText("A session is open")).waitFor();
    await ui.button("End session").click();
    await expect(ui.button("Start")).toBeVisible();
    await expect(page.getByRole("radio", { name: "10 questions" }), "the length is remembered").toBeChecked();
  });

  test("one topic, one piece, or a piece of the graph can be practised alone", async ({ open }) => {
    const { page, db } = await open(practising());
    await page.getByRole("button", { name: "Practise “Prime numbers”" }).click();
    await session(page).card.waitFor();
    await page.getByRole("button", { name: "Leave the session" }).click();
    await page.getByText("About “Prime numbers”.").waitFor();
    await page.getByRole("button", { name: "End session" }).click();
    await page.getByRole("button", { name: "Practise “Twin primes”" }).click();
    await session(page).card.waitFor();
    expect(db.practice.starts).toEqual([
      { length: 5, topic: "chat:c_PrimeSeed001", place: "keys" },
      { length: 5, node: "n_TwinPrimes01", place: "keys" },
    ]);
  });

  test("begins from a piece in the graph, which says what its confidence rests on", async ({ open }) => {
    const data: any = seed();
    const { page, db, ui, box, rest, run, moveTo } = await openGraph(open, {
      nodes: data.nodes,
      chains: data.chains,
      sources: data.sources,
      practice: P.practice(now),
      recall: { n_TwinPrimes01: { now: 0.7, testedAt: new Date(now).toISOString(), last: 3, answers: 2, basis: "choose" } },
    });
    const twin = locate(await rest(), "Twin primes");
    await moveTo(twin);
    await run(500);
    await ui.details("Twin primes").getByText("70 % likely to recall, from short questions only").waitFor();
    await page.mouse.click(box.x + twin.x, box.y + twin.y, { button: "right" });
    await page.getByRole("menuitem", { name: "Practise this" }).click();
    await expect(async () => {
      await page.clock.runFor(100);
      expect(db.practice.starts).toEqual([{ length: 5, node: "n_TwinPrimes01", place: "keys" }]);
    }).toPass();
    await at(page, /^\/practice\/c_/);
    await page.goBack();
    await at(page, "/graph");
  });

  test("nothing yet, nothing due, and nothing loaded each say so", async ({ open }) => {
    const { page, db, ui } = await open({ ...practising({ home: P.nothing }), db: Object.assign(seed({ empty: true }), { practice: P.practice(now, { home: P.nothing }) }) });
    await page.getByText("Nothing to practise yet").waitFor();
    await expect(page.getByText("No answers in the last year")).toBeVisible();
    await expect(ui.button("Start")).toHaveCount(0);
    db.practice.home = P.home(now, { ready: 0, next: [], topics: [] });
    await page.reload();
    await page.getByText("Nothing needs practice right now").waitFor();
    await page.getByText("1 piece will be ready tomorrow.").waitFor();
    await ui.button("Practise ahead").click();
    await session(page).card.waitFor();
  });

  test("when it can't load or start it says why, and tries again", async ({ open }) => {
    const o = practising();
    o.db.fail["/v2/practice"] = { status: 503, error: "Fillament is busy right now. Try again in a moment." };
    const { page, db, ui } = await open({ ...o, allowErrors: [/503/, /400/] });
    await page.getByText("Couldn’t load your practice").waitFor();
    db.fail = {};
    await ui.button("Try again").click();
    db.fail["/v2/practice/start"] = { status: 400, error: "A fact check found a problem with this one. Settle that in its note first." };
    await page.getByRole("button", { name: "Practise “Twin primes”" }).click();
    await expect(page.getByRole("alert")).toHaveText("A fact check found a problem with this one. Settle that in its note first.");
    db.fail = {};
    await ui.button("Start").click();
    await session(page).card.waitFor();
  });
});

test.describe("a session on a computer", () => {
  test("goes from question to question to the end, whatever the answers", async ({ open }) => {
    const { page, db, ui } = await open(practising());
    const { card, box, sure, submit, unknown, next, progress, about, verdict, goOn } = session(page);
    await ui.button("Start").click();

    // Right, in words.
    await card.getByText("What does the result leave").waitFor();
    await expect(page.getByText("From memory · missed last time")).toBeVisible();
    await expect(page.getByText("Product plus one"), "its name would help").toHaveCount(0);
    await expect(box, "one can write at once").toBeFocused();
    await box.fill("One, as the product is a multiple of each of them.");
    await submit.click({ force: true });
    await card.getByText("Set how sure you are first.").waitFor();
    await sure.fill("80");
    await submit.click();
    await verdict("Right").waitFor();
    await page.getByText("80 % sure").waitFor();
    await expect(about.getByRole("listitem")).toContainText("Product plus oneFrom short questions only");
    await expect(about.getByRole("listitem")).toContainText("From 31 % to 51 %");
    await expect(next).toBeFocused();
    await expect(ui.button("Try it again")).toHaveCount(0);
    await expect(progress).toHaveAttribute("aria-valuenow", "1");
    await goOn();

    // A wrong choice shows the right one.
    await card.getByRole("radio", { name: /has to add another number/ }).check({ force: true });
    await sure.fill("90");
    await submit.click();
    await verdict("Wrong").waitFor();
    const options = page.getByRole("list", { name: "Options" }).getByRole("listitem");
    await expect(options.nth(0)).toContainText("Your answer");
    await expect(options.nth(1)).toContainText("The right one");
    await expect(about.getByRole("listitem")).toContainText("From 62 % to 7 %");
    await goOn();

    // I don't know is an answer.
    await unknown.click();
    await verdict("How it goes").waitFor();
    await expect(verdict("Wrong")).toHaveCount(0);
    await expect(page.getByRole("listitem").nth(1)).toContainText("Set");
    await goOn();

    // Half right.
    await box.fill("half of it");
    await submit.click();
    await verdict("Half right").waitFor();
    await goOn();

    await box.fill("Take the smallest divisor above 1.");
    await submit.click();
    await verdict("Right").waitFor();
    await expect(about.getByRole("listitem")).toContainText("Finite list assumptionAsked for the first time, explained in your own words78 %");
    await expect(next).toHaveText("Finish");
    await goOn();

    await page.getByRole("heading", { name: "5 questions answered" }).waitFor();
    await page.getByText("2 right, 1 half right, 2 wrong. 1 piece will be ready tomorrow.").waitFor();
    await expect(page.getByRole("region", { name: "Likely to recall" }).getByRole("listitem")).toHaveCount(5);
    const questions = page.getByRole("region", { name: "The questions" }).getByRole("listitem");
    await questions.filter({ hasText: "Somebody says" }).getByText("Somebody says").click();
    await questions.getByText("doesn’t have to be prime").waitFor();
    expect(db.practice.turns.map((t: any) => t.do)).toEqual(["ask", "answer", "answer", "answer", "answer", "answer"]);
    expect(db.practice.turns[1]).toMatchObject({ place: "keys", answer: { questionId: "q_Recall000001", confidence: 80 } });
    expect(db.practice.turns[3].answer).toEqual({ questionId: "q_Order0000001", choice: "unknown" });
    await ui.button("Practise more").click();
    await session(page).card.waitFor();
    expect(db.practice.starts.at(-1)).toEqual({ length: 5, place: "keys" });
  });

  test("the result comes before the explanation, and one needn't wait for either", async ({ open }) => {
    const { page } = await open({ ...inside([P.recall]), live: true });
    const { box, sure, submit, verdict, goOn, card } = session(page);
    await box.fill("The remainder is 1.");
    await sure.fill("60");
    await submit.click();
    await expect(submit, "nothing is sent twice").toBeDisabled();
    const answer = { text: "The remainder is 1.", confidence: 60 };
    const { left: _, ...waiting } = P.session(now, [{ ...P.judged(P.recall, answer, "half"), outcome: undefined, feedback: undefined, changes: undefined, piece: undefined }], { busy: true });
    await stream(page, { type: "practice", session: waiting });
    await page.getByText("Looking at your answer…").waitFor();
    await stream(page, { type: "practice", outcome: "half" });
    await verdict("Half right").waitFor();
    await page.getByText("Explaining…").waitFor();
    await stream(page, { type: "text", text: "The reason is missing: the product" });
    await page.getByText("The reason is missing: the product").waitFor();
    await goOn();
    await page.getByText("Writing the next question…").waitFor();
    await stream(page, { type: "practice", session: P.session(now, [P.judged(P.recall, answer, "half"), P.choose]) }, { type: "done", messageId: null, usd: 0.01 }, null);
    await card.getByText("Somebody says").waitFor();
  });

  test("a second Enter doesn't skip the result", async ({ open }) => {
    const { page } = await open(practising());
    const { box, sure, next, verdict, card } = session(page);
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await box.fill("One.");
    await sure.fill("60");
    await page.clock.setFixedTime(now + 60_000);
    await box.press("Enter");
    await expect(next).toBeFocused();
    await page.keyboard.press("Enter");
    await verdict("Right").waitFor();
    await page.clock.setFixedTime(now + 61_000);
    await page.keyboard.press("Enter");
    await card.getByText("Somebody says").waitFor();
  });

  test("steps are put in order by hand and with the keyboard", async ({ open }) => {
    const { page, db } = await open(inside([P.order], {}, [P.explain]));
    const { card, submit, verdict } = session(page);
    const left = card.getByRole("list", { name: "Steps to place" }).getByRole("button");
    const placed = card.getByRole("list", { name: "Your order" }).getByRole("button");
    await expect(left.first(), "the keyboard is at the first step").toBeFocused();
    await submit.click({ force: true });
    await card.getByText("Place every step first.").waitFor();
    await left.filter({ hasText: "Suppose the primes" }).click();
    await left.filter({ hasText: "Some prime" }).click();
    await placed.filter({ hasText: "Some prime" }).click();
    await expect(left.filter({ hasText: "Some prime" }), "it goes back, and so does the focus").toBeFocused();
    await left.filter({ hasText: "Set" }).click();
    for (let i = 0; i < 3; i++) await page.keyboard.press("Enter");
    await expect(left).toHaveCount(0);
    await expect(submit).toBeFocused();
    await page.keyboard.press("Enter");
    await verdict("Wrong").waitFor();
    // Some prime, then "So q isn't on the list" before "No listed prime".
    expect(db.practice.turns.at(-1).answer.order.slice(0, 2)).toEqual([1, 3]);
    await expect(page.getByRole("listitem").filter({ hasText: "You put it" })).not.toHaveCount(0);
  });

  test("code has a box fit for it", async ({ open }) => {
    const { page, db } = await open(inside([P.solve], {}, [P.explain]));
    const { box, submit, card, verdict } = session(page);
    await expect(card.getByText("in Python")).toBeVisible();
    await box.focus();
    await page.keyboard.type("def primes(n):");
    await page.keyboard.press("Enter");
    await expect(box, "a new line after a colon is indented").toHaveValue("def primes(n):\n    ");
    await page.keyboard.type("return []");
    await page.keyboard.press("Tab");
    await expect(box, "Tab stays in the box").toBeFocused();
    await expect(box).toHaveValue(/^def primes\(n\):\n    return \[\] +$/);
    await box.fill(P.code);
    expect(await box.evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/mono/i);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Tab");
    await expect(box, "Escape, then Tab leaves it").not.toBeFocused();
    await box.press("ControlOrMeta+Enter");
    await verdict("Right").waitFor();
    expect(db.practice.turns.at(-1).answer.text).toBe(P.code);
    await expect(page.locator("pre").filter({ hasText: "keep = [True]" })).toBeVisible();
    await expect(submit).toHaveCount(0);
  });

  test("after a miss it can be tried again, which counts for nothing", async ({ open }) => {
    const { page, db, ui } = await open(inside([P.recall], {}, [P.choose]));
    const { box, sure, submit, verdict, goOn, card, about } = session(page);
    await box.fill("wrong: it leaves 0");
    await sure.fill("70");
    await submit.click();
    await verdict("Wrong").waitFor();
    await ui.button("Try it again").click();
    await expect(page.getByText("is a factor", { exact: false }), "the explanation is out of sight").toHaveCount(0);
    await expect(box).toBeFocused();
    await expect(sure).toHaveCount(0);
    await page.getByText("A second try is for you. It doesn’t count.").waitFor();
    await box.fill("One, as each of them divides the product.");
    await submit.click();
    await page.getByText("That is it now").first().waitFor();
    await expect(verdict("Right")).toBeVisible();
    await expect(page.getByText("wrong: it leaves 0"), "the first try is folded away").toBeHidden();
    await page.getByText("Your first answer and the explanation").click();
    await expect(page.getByText("wrong: it leaves 0")).toBeVisible();
    await expect(about.getByRole("listitem")).toContainText("From 31 % to 7 %");
    await goOn();
    // Knowing the right option, one says why.
    await card.getByRole("radio", { name: /has to add another number/ }).check({ force: true });
    await sure.fill("55");
    await submit.click();
    await verdict("Wrong").waitFor();
    await ui.button("Try it again").click();
    await box.fill("The argument only needs a prime factor that isn’t on the list.");
    await submit.click();
    await page.getByText("That is it now").first().waitFor();
    expect(db.practice.turns.filter((t: any) => t.do === "again").map((t: any) => Object.keys(t.answer))).toEqual([["questionId", "text"], ["questionId", "text"]]);
  });

  test("a drawing goes with the answer", async ({ open }) => {
    test.setTimeout(90_000);
    const { page, db } = await open(inside([P.draw], {}, [P.explain]));
    const { card, submit, verdict } = session(page);
    const pad = drawing(page);
    await card.getByText("A drawing would help here.").waitFor();
    await pad.open();
    await expect(page.getByRole("region", { name: "Drawing", exact: true }).or(page.getByText("Draw the first 20 numbers")).first()).toBeVisible();
    await pad.block();
    await page.getByRole("button", { name: "Done" }).click();
    await pad.going.waitFor();
    await submit.click();
    await verdict("Right").waitFor();
    await pad.sent.waitFor();
    expect(db.practice.turns.at(-1).drawing.images.length).toBeGreaterThan(0);
  });
});

test.describe("a session on a phone", () => {
  test("asks for little typing, unless there is a keyboard", async ({ open }) => {
    const { page, db } = await open({ ...practising(), phone: true });
    await noOverflow(page);
    await page.getByText("By touch: little to type.").waitFor();
    const today = page.getByRole("gridcell", { name: /Saturday 26 December$/ });
    await expect(today, "today is in view").toBeInViewport();
    await page.getByRole("gridcell", { name: /Tuesday 22 December$/ }).tap();
    await expect(page.locator("[aria-hidden=true]", { hasText: /answers? · Tuesday 22 December$/ })).toBeVisible();
    await page.getByRole("button", { name: "I have a keyboard here" }).tap();
    await page.getByText("With a keyboard: whole problems, proofs and code.").waitFor();
    await page.reload();
    await page.getByRole("button", { name: "Ask for less typing" }).tap();
    await page.getByRole("button", { name: "Start", exact: true }).tap();
    const { card, box, sure, submit, goOn } = session(page);
    await card.waitFor();
    await expect(box, "a phone's keyboard would cover the question").not.toBeFocused();
    await noOverflow(page);
    await box.fill("One.");
    await sure.fill("60");
    await submit.tap();
    await goOn();
    await card.getByRole("radiogroup").waitFor();
    await noOverflow(page);
    expect(db.practice.starts).toEqual([{ length: 5, place: "touch" }]);
    expect(db.practice.turns.map((t: any) => t.place)).toEqual(["touch", "touch"]);
  });

  test("a question from the computer can be swapped for a shorter one", async ({ open }) => {
    const { page, db } = await open({ ...inside([P.solve], {}, [P.plan]), phone: true });
    const { card } = session(page);
    await page.getByRole("button", { name: "Ask something shorter instead" }).tap();
    await card.getByText("Two players take turns").waitFor();
    await noOverflow(page);
    expect(db.practice.turns).toMatchObject([{ do: "ask", place: "touch", instead: "q_Solve0000001" }]);
    await expect(page.getByRole("button", { name: "Ask something shorter instead" })).toHaveCount(0);
  });

  test("a drawing covers the page and keeps the question above it", async ({ open }) => {
    test.setTimeout(90_000);
    const { page, db } = await open({ ...inside([P.draw], {}, [P.explain]), phone: true });
    const pad = drawing(page, { touch: true });
    await pad.open();
    await expect(page.getByText("Draw the first 20 numbers").last()).toBeVisible();
    await pad.block();
    await page.getByRole("button", { name: "Done" }).tap();
    await session(page).submit.tap();
    await session(page).verdict("Right").waitFor();
    expect(db.practice.turns.at(-1).drawing.images.length).toBeGreaterThan(0);
  });
});

test.describe("nothing is lost", () => {
  test("by a reload, by going elsewhere, or by leaving", async ({ open }) => {
    const { page } = await open(inside([P.recall], {}, [P.choose]));
    const { box, sure, submit, verdict, goOn, card } = session(page);
    await box.fill("One, as the product");
    await page.reload();
    await expect(box, "what was being written").toHaveValue("One, as the product");
    await go(page, "/library");
    await at(page, "/library");
    await go(page, "/practice/" + P.sessionId);
    await expect(box).toHaveValue("One, as the product");
    await sure.fill("60");
    await submit.click();
    await verdict("Right").waitFor();
    await page.reload();
    await verdict("Right").waitFor();
    await page.getByRole("button", { name: "Leave the session" }).click();
    await page.getByText("1 of 5 questions answered").waitFor();
    await page.getByRole("button", { name: "Continue" }).click();
    await goOn();
    await card.getByText("Somebody says").waitFor();
    await page.reload();
    await card.getByText("Somebody says").waitFor();
    await expect(box, "the draft belonged to the question before").toHaveValue("");
  });

  test("an answer goes on being judged while another view is open", async ({ open }) => {
    const { page, db } = await open({ ...inside([P.recall]), live: true });
    const { box, sure, submit, verdict } = session(page);
    await box.fill("The remainder is 1.");
    await sure.fill("60");
    await submit.click();
    const answer = { text: "The remainder is 1.", confidence: 60 };
    await stream(page, { type: "practice", session: P.session(now, [{ ...P.judged(P.recall, answer, "half"), outcome: undefined }], { busy: true }) });
    await page.getByRole("button", { name: "Leave the session" }).click();
    await at(page, "/practice");
    const judged = P.session(now, [P.judged(P.recall, answer, "half"), P.choose]);
    db.practice.sessions[P.sessionId] = judged;
    await stream(page, { type: "practice", outcome: "half" }, { type: "text", text: "The reason is missing." }, { type: "practice", session: judged }, { type: "done", messageId: null, usd: 0 }, null);
    await page.getByText("1 of 5 questions answered").waitFor();
    await page.getByRole("button", { name: "Continue" }).click();
    await verdict("Half right").waitFor();
  });

  test("by a model that fails: the answer is kept, and judged when asked again", async ({ open }) => {
    const o = inside([P.recall], {}, [P.choose]);
    o.db.practice.modes = ["fail"];
    const { page, db, ui } = await open(o);
    const { box, sure, submit, verdict, next } = session(page);
    await box.fill("One.");
    await sure.fill("60");
    await submit.click();
    await expect(page.getByRole("alert").filter({ hasText: "busy" })).toContainText("Replies are busy right now. Try again in a moment. Your answer is saved.");
    await expect(next).toHaveCount(0);
    await page.reload();
    await ui.button("Try again").click();
    await verdict("Right").waitFor();
    expect(db.practice.turns.map((t: any) => t.do)).toEqual(["answer", "judge"]);
  });

  test("by a lost connection or a used-up budget: what was written is still there", async ({ open }) => {
    const { page, db } = await open({ ...inside([P.recall], {}, [P.choose]), allowErrors: [/ERR_/, /429/] });
    const { box, sure, submit, verdict } = session(page);
    await box.fill("One, for a good reason.");
    await sure.fill("60");
    db.practice.modes = ["limit"];
    await submit.click();
    await page.getByText("The monthly AI budget is used up. What you wrote is still here.").waitFor();
    await expect(box).toHaveValue("One, for a good reason.");
    await page.context().setOffline(true);
    await page.route("**/chat", (route) => route.abort("internetdisconnected"));
    await page.clock.fastForward(1100);
    await submit.click();
    await page.getByText("Couldn’t reach Fillament. Check your connection and try again. What you wrote is still here.").waitFor();
    await expect(box).toHaveValue("One, for a good reason.");
    await page.context().setOffline(false);
    await page.unroute("**/chat");
    await page.clock.fastForward(1100);
    await submit.click();
    await verdict("Right").waitFor();
  });

  test("by a connection that ends while the server goes on", async ({ open }) => {
    const { page, db } = await open({ ...inside([P.recall], {}, [P.choose]), allowErrors: [/ERR_/] });
    const { box, sure, submit, verdict } = session(page);
    await box.fill("One.");
    await sure.fill("60");
    db.practice.modes = ["drop"];
    await submit.click();
    await page.getByText("Couldn’t reach Fillament").waitFor().catch(() => {});
    // The server had the answer and has judged it since.
    db.practice.sessions[P.sessionId] = P.session(now, [P.judged(P.recall, { text: "One.", confidence: 60 }, "right"), P.choose]);
    await page.reload();
    await verdict("Right").waitFor();
  });

  test("a session that isn't there says so, and one that ended shows its end", async ({ open }) => {
    const { page, db } = await open({ ...practising(), at: "/practice/c_Nowhere00000", allowErrors: [/404/] });
    await page.getByText("This session isn’t here").waitFor();
    db.practice.sessions[P.sessionId] = P.session(now, [P.judged(P.recall, { text: "One.", confidence: 60 }, "right")], { done: true, due: [] });
    await go(page, "/practice/" + P.sessionId);
    await page.getByRole("heading", { name: "1 question answered" }).waitFor();
    await page.getByRole("button", { name: "Done" }).click();
    await at(page, "/practice");
  });
});
