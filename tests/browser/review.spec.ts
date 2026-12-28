// Review (cloud/PRACTICE.md): the ring in the sidebar, the chat it is done in,
// and the start page, which has the ring large and the year. What is due and
// what counts is the server's work (tests/server/review.test.ts).
import type { Page } from "@playwright/test";
import { seed } from "../support/account";
import { at, expect, go, stream, test, type OpenOptions } from "../support/app";
import { atRest } from "../support/graph";
import { nothing, review, reviewId } from "../support/review";

// The app being replaced has no review.
test.skip(process.env.TEST_APP === "old");

const now = Date.parse("2026-12-26T10:00:00+11:00");
const minutes = (iso: string) => Date.parse(iso) / 60_000;
/** An account at a fixed time, which goes on from there. */
function having(more: Parameters<typeof review>[1] = {}, options: OpenOptions = {}): OpenOptions & { db: any } {
  const db: any = seed();
  db.review = review(now, more);
  return { clock: "flow", now, ...options, db };
}
const ring = (page: Page) => page.getByRole("button", { name: /^Review(:|$)/ });
const today = (page: Page) => page.getByRole("region", { name: "Today’s review" });
const year = (page: Page) => page.getByRole("grid", { name: "Answers on each day of the last year" });
const day = (page: Page, name: string | RegExp) => page.getByRole("gridcell", { name });

test.describe("the ring", () => {
  test("says what is left, and pressing it opens today's review, which the teacher begins", async ({ open }) => {
    const { page, db, ui } = await open(having());
    await expect(ring(page)).toHaveAccessibleName("Review: 6 of 10 done today");
    await expect(ring(page)).toHaveText("Review4 left");
    await expect(ring(page)).toHaveAttribute("title", "6 of 10 done today · 3 days in a row");
    await ring(page).click();
    await at(page, "/c/" + reviewId);
    const question = page.getByRole("form", { name: "Question" });
    await expect(question).toContainText("Euclid multiplies the primes");
    // It looks like any chat: no map, no bar, and nothing pretends that the person wrote something.
    await expect(ui.sent).toHaveCount(0);
    await expect(page.getByRole("group", { name: /^Map of/ })).toHaveCount(0);
    await expect(page.getByText(/\d of \d shown/)).toHaveCount(0);
    await expect(ui.section("Chats").getByRole("link", { name: /Finite list assumption/ })).toBeVisible();
    expect(db.reviews).toEqual([{}]);
    expect(db.turns.map(({ text, opens }: any) => ({ text, opens }))).toEqual([{ text: "", opens: true }]);

    // It is all there after a reload, and pressing it again only goes back.
    await page.reload();
    await expect(question).toBeVisible();
    await expect(ui.sent).toHaveCount(0);
    await go(page, "/graph");
    await ring(page).click();
    await expect(question).toBeVisible();
    expect(db.turns).toHaveLength(1);
  });

  test("fills when an answer has counted, and closes with the last one", async ({ open }) => {
    const { page, db } = await open(having({ done: 8 }));
    await ring(page).click();
    const answer = page.getByRole("form", { name: "Question" }).getByRole("textbox");
    db.review.done = 9;
    // The box takes what is typed as soon as it is there.
    await answer.click();
    await page.keyboard.type("It leaves one.");
    await expect(answer).toHaveValue("It leaves one.");
    await answer.press("Enter");
    await expect(ring(page)).toHaveText("Review1 left");
    // Hook: the moment of closing is only for the eye.
    const closing = page.locator("[data-closing]");
    await expect(closing).toHaveCount(0);
    db.review = review(now, { done: 10, row: 4 });
    // Done on another device: it is asked again on coming back after a while.
    await page.clock.fastForward(301_000);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(closing).toHaveCount(1);
    await expect(ring(page)).toHaveAccessibleName("Review: done for today, 10 of 10");
    await expect(ring(page)).toHaveText("ReviewDone for today");
    await expect(closing).toHaveCount(0);
    // It doesn't happen again for one that is closed already.
    await page.reload();
    await expect(ring(page)).toHaveText("ReviewDone for today");
    await expect(closing).toHaveCount(0);
  });

  test("is quiet when nothing is due, but still offers a review", async ({ open }) => {
    const { page } = await open(having({ goal: 0, done: 0, row: 0 }));
    await expect(ring(page)).toHaveAccessibleName("Review: nothing due");
    await expect(ring(page)).toHaveText("ReviewNothing due");
    await ring(page).click();
    await at(page, "/c/" + reviewId);
  });

  test("shows on the menu button while the sidebar is out of sight", async ({ open }) => {
    const o = having({}, { phone: true });
    const { page, ui, db } = await open(o);
    await expect(ui.openMenu).toHaveAccessibleDescription("There is something to review today");
    await ui.openMenu.click();
    await ring(page).click();
    await expect(page.getByRole("form", { name: "Question" })).toBeVisible();
    await expect(ring(page), "the menu closes").toHaveCount(0);
    db.review.done = 10;
    await page.reload();
    await ui.openMenu.waitFor();
    await expect(ui.openMenu).not.toHaveAccessibleDescription(/review/);
  });

  test("says why a review couldn't start, and a reply that failed can be asked for again", async ({ open }) => {
    let failed = false;
    const o = having({}, {
      allowErrors: [/503/],
      reply: ({ opens }: any) => {
        if (!opens || failed) return [{ type: "text", text: "What does it leave?" }, { type: "done", messageId: "m_ReviewAsk01", usd: 0.01 }];
        failed = true;
        return [{ type: "error", message: "Replies are busy right now." }, { type: "done", messageId: "m_ReviewErr01", usd: 0 }];
      },
    });
    o.db.fail["/v2/review/start"] = { status: 503, error: "Reviews are away." };
    const { page, db } = await open(o);
    await ring(page).click();
    await expect(page.getByText("Reviews are away.").first()).toBeVisible();
    delete db.fail["/v2/review/start"];
    await ring(page).click();
    await expect(page.getByText("Replies are busy right now.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit message" }), "there is none").toHaveCount(0);
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByText("What does it leave?")).toBeVisible();
    expect(db.turns.map((t: any) => t.opens)).toEqual([true, true]);
  });
});

test("a proposition of the graph can be reviewed by itself", async ({ open }) => {
  const { page, ui, db } = await open(having({}, { at: "/graph/n_TwinPrimes01" }));
  await ui.details("Twin primes").waitFor();
  await atRest(page, ui.graph);
  const box = (await ui.graph.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: "right" });
  await page.getByRole("menuitem", { name: "Review this" }).click();
  await at(page, "/c/c_ReviewAbout1");
  await expect(page.getByRole("form", { name: "Question" })).toBeVisible();
  expect(db.reviews).toEqual([{ node: "n_TwinPrimes01" }]);
});

test("addresses of the practice page there used to be lead to the start page", async ({ open }) => {
  const { page, ui } = await open(having({}, { at: "/practice/c_Practice0001" }));
  await at(page, "/");
  await expect(ui.message).toBeVisible();
});

test.describe("today's review on the start page", () => {
  test("says how far it is, as the sidebar does", async ({ open }) => {
    for (const [more, count, line, action, side] of [
      [{ goal: 0, done: 0 }, 0, "Nothing due today", "Review anyway", "ReviewNothing due"],
      [{ done: 0 }, "0 of 10", "10 to review today", "Start review", "Review10 left"],
      [{}, "6 of 10", "4 left today", "Continue review", "Review4 left"],
      [{ done: 9 }, "9 of 10", "One left today", "Continue review", "Review1 left"],
      [{ done: 10 }, 0, "Done for today", "Keep reviewing", "ReviewDone for today"],
    ] as const) {
      const { page } = await open(having(more));
      await expect(today(page).getByText(line)).toBeVisible();
      await expect(today(page).getByRole("button")).toHaveText(action);
      await expect(ring(page)).toHaveText(side);
      if (count) await expect(today(page)).toContainText(count);
      else await expect(today(page)).not.toContainText(" of ");
    }
  });

  test("its button opens the review", async ({ open }) => {
    const { page, db } = await open(having());
    await today(page).getByRole("button", { name: "Continue review" }).click();
    await at(page, "/c/" + reviewId);
    await expect(page.getByRole("form", { name: "Question" })).toBeVisible();
    expect(db.reviews).toEqual([{}]);
  });

  test("its ring closes in front of them with the last one", async ({ open }) => {
    const { page, db } = await open(having({ done: 9 }));
    await expect(today(page)).toContainText("One left today");
    db.review = review(now, { done: 10, row: 4 });
    await page.clock.fastForward(301_000);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    // Hook: the moment of closing is only for the eye.
    const closing = today(page).locator("[data-closing]");
    await expect(closing).toHaveCount(1);
    await expect(today(page)).toContainText("Done for today");
    await expect(closing).toHaveCount(0);
  });

  test("can be asked for again when it didn't load", async ({ open }) => {
    const o = having({}, { allowErrors: [/503/] });
    o.db.fail["/v2/graph"] = { status: 503, error: "Away." };
    const { page, db } = await open(o);
    await expect(page.getByText("Couldn’t load your review.")).toBeVisible();
    delete db.fail["/v2/graph"];
    await page.getByRole("main").getByRole("button", { name: "Try again" }).click();
    await expect(today(page)).toContainText("4 left today");
  });
});

test.describe("the year on the start page", () => {
  test("shows answers by the person's own days, for the pointer, the keyboard and a screen reader", async ({ open }) => {
    const { page, ui } = await open(
      having({
        // Sydney is 11 hours ahead: the first two are on the 25th there, though not yet in Greenwich.
        answers: ["2026-12-24T13:05Z", "2026-12-24T13:40Z", "2026-12-25T12:59Z", "2026-12-25T13:00Z", "2026-03-02T04:00Z"].map(minutes),
        closed: ["2026-12-25"],
      }),
    );
    await expect(day(page, "3 answers on Friday 25 December, review done")).toHaveCount(1);
    await expect(day(page, "1 answer on Saturday 26 December")).toHaveCount(1);
    await expect(page.getByRole("gridcell"), "53 weeks, up to today").toHaveCount(53 * 7 - 1);
    await expect(page.getByText("5 answers in the last year, on 3 days, most of them on Friday 25 December: 3.")).toHaveCount(1);

    // Hook: the figures above a day are for the eye, a screen reader has the day's name.
    const figures = page.locator("[aria-hidden=true]", { hasText: /^(\d+|No) answers?/ });
    await day(page, /^3 answers on Friday 25/).hover();
    await expect(figures).toHaveText("3 answers · Friday 25 December · review done");
    await expect(figures, "dark, like the page").toHaveCSS("background-color", "rgb(40, 40, 40)");
    await ui.message.hover();
    await expect(figures).toHaveCount(0);

    // Today is the one stop for Tab, right before the review's button, and the arrows go on from there.
    await today(page).getByRole("button").focus();
    await page.keyboard.press("Shift+Tab");
    await expect(day(page, /^1 answer on Saturday 26/)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(day(page, /^3 answers on Friday 25/)).toBeFocused();
    await expect(figures).toHaveText(/^3 answers/);
    await page.keyboard.press("ArrowLeft");
    await expect(day(page, "No answers on Friday 18 December")).toBeFocused();
    await page.keyboard.press("End");
    await expect(day(page, /^1 answer on Saturday 26/)).toBeFocused();
  });

  test("comes without moving the message box, and goes when a message is sent", async ({ open }) => {
    let give = () => {};
    const waiting = new Promise<void>((r) => (give = r));
    const o = having();
    const { page, ui } = await open({
      ...o,
      routes: { "/v2/graph": async (db: any) => (await waiting, [200, { nodes: db.nodes, chains: db.chains, sources: [], jobs: [], notes: [], review: db.review }]) },
    });
    const before = await ui.message.boundingBox();
    await expect(year(page)).toHaveCount(0);
    give();
    await expect(year(page)).toBeVisible();
    expect(await ui.message.boundingBox()).toEqual(before);
    await ui.message.fill("Why are there infinitely many primes?");
    await ui.send.click();
    await ui.replies.getByText("Euclid proved").waitFor();
    await expect(year(page)).toHaveCount(0);
    expect((await ui.message.boundingBox())!.y, "in a chat the box is at the bottom").toBeGreaterThan(before!.y + 100);
    await expect(ui.message, "and has the focus still").toBeFocused();
  });

  test("stands under the message box, which is in the middle, and over the review, and gives way in a short window", async ({ open }) => {
    const { page, ui } = await open(having({}, { width: 1440, height: 900 }));
    const [box, grid, line] = [(await ui.composer.boundingBox())!, (await year(page).boundingBox())!, (await today(page).boundingBox())!];
    const middle = box.y + box.height / 2;
    expect(middle, "the box is in the middle").toBeGreaterThan(900 * 0.42);
    expect(middle).toBeLessThan(900 * 0.6);
    expect(grid.y, "the year is right under it").toBeGreaterThan(box.y + box.height);
    expect(grid.y).toBeLessThan(box.y + box.height + 70);
    expect(line.y + line.height, "and nothing is at the bottom").toBeLessThan(900 - 80);
    expect(grid.width, "the width").toBeGreaterThan(box.width);
    expect(Math.abs(grid.x + grid.width / 2 - (box.x + box.width / 2)), "in the middle").toBeLessThan(12);
    expect(line.y, "the review is under it").toBeGreaterThan(grid.y + grid.height);
    expect(line.height, "and small").toBeLessThan(40);
    for (const [height, shown] of [[700, true], [480, true], [420, false], [300, false]] as const) {
      await page.setViewportSize({ width: 1440, height });
      await expect(year(page), "at " + height).toHaveCount(shown ? 1 : 0);
      await expect(today(page).getByRole("button")).toBeInViewport({ ratio: 1 });
      await expect(ui.composer).toBeInViewport({ ratio: 1 });
      if (shown) await expect(year(page)).toBeInViewport({ ratio: 1 });
    }
  });

  test("shows whole weeks as far as they fit on a phone, and nothing to a new account", async ({ open }) => {
    const { page } = await open(having({}, { phone: true }));
    await expect(day(page, /Saturday 26 December/)).toHaveCount(1);
    const count = await page.getByRole("gridcell").count();
    expect(count).toBeGreaterThan(17 * 7);
    expect(count).toBeLessThan(30 * 7);
    const box = (await year(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);

    const db: any = seed({ empty: true });
    db.review = nothing(now);
    const fresh = await open({ db, clock: "flow", now });
    await expect(ring(fresh.page)).toHaveText("ReviewNothing due");
    await expect(year(fresh.page)).toHaveCount(0);
    await expect(today(fresh.page)).toHaveCount(0);
    // An empty year, without a word about it.
    await expect(fresh.page.locator(".start-empty")).toBeVisible();
    await expect(fresh.page.locator(".start p")).toHaveCount(0);
  });
});

test("the start page says what was done here, ever, and goes up with a message", async ({ open }) => {
  const o = having();
  o.db.totals = { sent: 1204, answered: 1 };
  const { page, ui } = await open(o);
  const all = page.getByRole("list", { name: "All time" });
  await expect(all).toContainText("1,204 messages sent");
  await expect(all).toContainText("1 question answered");
  await expect(all).toContainText(/\d+ days of learning/);
  await ui.message.fill("Why are there infinitely many primes?");
  await ui.send.click();
  await ui.replies.first().waitFor();
  await page.getByRole("button", { name: "New chat" }).click();
  await expect(all).toContainText("1,205 messages sent");
});
