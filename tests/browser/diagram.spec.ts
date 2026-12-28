// Diagrams in a reply: drawn, moved by mouse, touch and keys, and told to the
// teacher. What the server lets through is in lib/diagram and lib/server.
import type { Locator, Page } from "@playwright/test";
import { expect, noOverflow, stream, test } from "../support/app";
import { circle, market, mast, similar, tangent } from "../../lib/diagram/examples";
import { chatId, drawn, withDiagrams } from "../support/diagram";

test.skip(process.env.TEST_APP === "old", "Diagrams are the Next app's.");
const card = (page: Page) => page.getByRole("figure");
const middle = async (l: Locator) => {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const label = (page: Page, text: string | RegExp) => page.locator(".dg-label").filter({ hasText: text });

test("a diagram shows as soon as it is drawn, and stays put when the text places it", async ({ open }) => {
  const { page, ui } = await open({ live: true });
  await ui.message.fill("A demo of that please");
  await ui.send.click();
  await stream(page, { type: "chat", id: chatId, title: "Mast" }, { type: "diagram" });
  await expect(page.getByText("Drawing a diagram…")).toBeVisible();
  const ref = drawn(mast);
  await stream(page, { type: "diagram", ref });
  await expect(page.getByText("Drawing a diagram…")).toHaveCount(0);
  const peg = page.getByRole("slider", { name: "Move Peg" });
  await peg.press("ArrowRight");
  await stream(page, { type: "text", text: "Drag the peg.\n\n[[d_0000" });
  await expect(ui.replies).not.toContainText("[[");
  await stream(page, { type: "text", text: "00000001]]\n\nWhat happens to the mast?" }, { type: "done", messageId: "m_1" }, null);
  await expect(ui.stop).toHaveCount(0);
  await expect(peg).toHaveAttribute("aria-valuetext", "6.5 m");
  const [a, b, c] = await Promise.all([ui.replies.getByText("Drag the peg."), card(page), ui.replies.getByText("What happens to the mast?")].map((l) => l.boundingBox()));
  expect(a!.y + a!.height).toBeLessThanOrEqual(b!.y);
  expect(b!.y + b!.height).toBeLessThanOrEqual(c!.y);
  await ui.replies.getByRole("button", { name: "Copy reply" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("(Diagram: A wire from a mast to a peg)");
});

test("a point follows the mouse, the numbers follow the point, and Reset undoes it", async ({ open }) => {
  const { page } = await open(withDiagrams(drawn(mast)));
  const peg = page.getByRole("slider", { name: "Move Peg" });
  await expect(label(page, /^8 m$/)).toBeVisible();
  const from = await middle(peg);
  // Held off its middle, it doesn't jump.
  await page.mouse.move(from.x + 6, from.y + 4);
  await page.mouse.down();
  await page.mouse.move(from.x + 7, from.y + 4);
  await expect(peg).toHaveAttribute("aria-valuenow", "6");
  await page.mouse.move(from.x - 90, from.y - 40, { steps: 4 });
  await expect(peg).not.toHaveAttribute("aria-valuenow", "6");
  await page.mouse.move(from.x - 900, from.y);
  await expect(peg).toHaveAttribute("aria-valuenow", "2");
  await page.mouse.up();
  await page.mouse.move(from.x, from.y);
  await expect(peg).toHaveAttribute("aria-valuenow", "2");
  await expect(label(page, "9.8 m")).toBeVisible();
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(peg).toHaveAttribute("aria-valuenow", "6");
  await expect(page.getByRole("button", { name: "Reset" })).toHaveCount(0);
});

test("keys move a point the way they point, and a slider by its steps", async ({ open }) => {
  const { page } = await open(withDiagrams(drawn(circle)));
  const point = page.getByRole("slider", { name: "Move point P" });
  const angle = page.getByRole("slider", { name: "Angle" });
  await point.focus();
  await page.keyboard.press("ArrowUp");
  await expect(point).toHaveAttribute("aria-valuetext", "45 °");
  await page.keyboard.press("End");
  await expect(angle).toHaveValue("360");
  await page.keyboard.press("Home");
  await expect(angle).toHaveValue("0");
  await angle.focus();
  await page.keyboard.press("ArrowRight");
  await expect(angle).toHaveAttribute("aria-valuetext", "5°");
  await page.keyboard.press("PageUp");
  await expect(angle).toHaveValue("55");
});

test("play runs to the end, and touching a control stops it", async ({ open }) => {
  const { page } = await open({ ...withDiagrams(drawn(circle)), reducedMotion: "no-preference" });
  const angle = page.getByRole("slider", { name: "Angle" });
  await page.getByRole("button", { name: "Play Angle" }).click();
  await expect.poll(async () => Number(await angle.inputValue())).toBeGreaterThan(60);
  await angle.press("ArrowRight");
  await page.getByRole("button", { name: "Play Angle" }).waitFor();
  const at = await angle.inputValue();
  await page.waitForTimeout(150);
  expect(await angle.inputValue()).toBe(at);
});

test("choices and switches show and hide what belongs to them", async ({ open }) => {
  const { page } = await open(withDiagrams(drawn(similar, 1), drawn(market, 2)));
  const [triangles, shop] = [card(page).nth(0), card(page).nth(1)];
  await expect(triangles.locator(".dg-label", { hasText: "26.6" })).toBeVisible();
  await triangles.getByRole("radio", { name: "Multiplying" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(triangles.getByRole("radio", { name: "Adding" })).toBeChecked();
  // 4 + 4 by 2 + 4: another shape.
  await expect(triangles.locator(".dg-label", { hasText: "36.9" })).toBeVisible();
  await expect(shop.getByText(/Buyers want/)).toHaveCount(0);
  await shop.getByRole("switch", { name: "Price ceiling at 40" }).click();
  await expect(shop.locator(".dg-notes", { hasText: "Buyers want 50 but only 30" })).toBeVisible();
});

test("someone can write their own formula, and a wrong one keeps the last curve", async ({ open }) => {
  const { page, ui, db } = await open(withDiagrams(drawn(tangent)));
  const field = page.locator(".dg-formula input");
  const curve = () => page.locator('[data-type="curve"] .dg-line').getAttribute("d");
  const parabola = await curve();
  await field.fill("sin(x)");
  const sine = await curve();
  expect(sine).not.toBe(parabola);
  for (const [wrong, why] of [["sin(x) +", /missing at the end/], ["y", /nothing called y/], ['constructor.constructor("alert(1)")()', /can’t be used here/], ["sqrt(-1)", /no value anywhere/]] as const) {
    await field.fill(wrong);
    await expect(page.locator(".dg-formula [role=status]")).toHaveText(why);
    expect(await curve()).toBe(sine);
  }
  await ui.message.fill("Look");
  await ui.send.click();
  await expect.poll(() => db.turns.at(-1)?.interactives).toMatchObject([{ id: "d_000000000001", version: 1, state: { a: 1, f: "sin(x)" } }]);
  // Once told, it isn't told again.
  await expect(ui.stop).toHaveCount(0);
  await ui.message.fill("And now?");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(2);
  expect(db.turns[1].interactives).toBeUndefined();
});

test("each message keeps its own version", async ({ open }) => {
  const { page } = await open(withDiagrams(drawn(mast, 1, 1), { ...drawn({ ...mast, title: "A longer wire" }, 1, 2) }));
  await expect(card(page)).toHaveCount(2);
  await card(page).nth(1).getByRole("slider").press("ArrowRight");
  await expect(card(page).nth(0).getByRole("slider")).toHaveAttribute("aria-valuenow", "6");
});

test("it opens large over everything, keeps its state, and closes with Escape", async ({ open }) => {
  const { page } = await open(withDiagrams(drawn(mast)));
  await page.getByRole("slider").press("ArrowLeft");
  const small = (await page.locator(".dg-stage").boundingBox())!;
  await page.getByRole("button", { name: "Enlarge" }).click();
  await expect.poll(async () => (await page.locator(".dg-stage").boundingBox())!.width).toBeGreaterThan(1000);
  expect((await page.locator(".dg-card").boundingBox())!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await page.locator(".dg-card").evaluate((el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)));
  const peg = page.getByRole("slider");
  const from = await middle(peg);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 900, from.y, { steps: 3 });
  await page.mouse.up();
  await expect(peg).toHaveAttribute("aria-valuenow", "9.5");
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await page.locator(".dg-stage").boundingBox())!.width).toBe(small.width);
  await expect(peg).toHaveAttribute("aria-valuenow", "9.5");
});

for (const width of [340, 390])
  test(`at ${width} px it fits, points are easy to hit, and a swipe over the drawing scrolls`, async ({ open }) => {
    const { page } = await open({ ...withDiagrams(...[mast, circle, tangent, similar, market].map((d, i) => drawn(d, i + 1))), phone: true, width });
    await expect(card(page)).toHaveCount(5);
    await noOverflow(page);
    for (const handle of await page.locator(".dg-handle").all()) {
      const box = (await handle.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThan(43.9);
      expect(await handle.evaluate((el) => getComputedStyle(el).touchAction)).toBe("none");
    }
    // Only the points keep the page from scrolling.
    for (const stage of await page.locator(".dg-stage").all()) expect(await stage.evaluate((el) => getComputedStyle(el).touchAction)).toBe("auto");
    for (const control of await page.locator(".dg-panel :is(button, input, [role=switch] )").all()) expect((await control.boundingBox())!.width).toBeGreaterThanOrEqual(24);
    // No label leaves the drawing or covers another.
    for (const stage of await page.locator(".dg-stage").all()) {
      const boxes = await stage.locator(".dg-label").evaluateAll((all) => all.filter((l) => getComputedStyle(l).visibility === "visible").map((l) => l.getBoundingClientRect().toJSON()));
      const frame = (await stage.boundingBox())!;
      for (const [i, a] of boxes.entries()) {
        expect(a.left).toBeGreaterThanOrEqual(frame.x - 1);
        expect(a.right).toBeLessThanOrEqual(frame.x + frame.width + 1);
        for (const b of boxes.slice(i + 1)) expect(Math.min(a.right, b.right) - Math.max(a.left, b.left) > 6 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 6).toBe(false);
      }
    }
  });

test("a finger drags a point without scrolling the page", async ({ open }) => {
  const { page } = await open({ ...withDiagrams(drawn(mast)), phone: true });
  const peg = page.getByRole("slider", { name: "Move Peg" });
  await peg.scrollIntoViewIfNeeded();
  const from = await middle(peg);
  const touch = await page.context().newCDPSession(page);
  const send = (type: string, points: object[]) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: points } as any);
  await send("touchStart", [{ x: from.x, y: from.y }]);
  for (let i = 1; i <= 6; i++) await send("touchMove", [{ x: from.x - i * 12, y: from.y - i * 15 }]);
  await send("touchEnd", []);
  await expect(peg).not.toHaveAttribute("aria-valuenow", "6");
  expect((await middle(peg)).y).toBeCloseTo(from.y, 0);
});

test("someone who can't see it hears what it shows and what changed", async ({ open }) => {
  const { page } = await open(withDiagrams(drawn(mast)));
  await expect(page.getByRole("img", { name: mast.alt })).toBeAttached();
  const peg = page.getByRole("slider", { name: "Move Peg" });
  await peg.press("ArrowRight");
  await expect(peg).toHaveAttribute("aria-valuetext", "6.5 m");
  await expect(card(page).getByRole("status")).toContainText("6.5 squared");
});
