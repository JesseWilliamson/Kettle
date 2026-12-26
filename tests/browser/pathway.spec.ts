import type { Page } from "@playwright/test";
import { publicPathway } from "../../lib/server/pathways";
import { expect, noOverflow, stream, test } from "../support/app";
import { chatId, fresh, splitRatios, trigonometry, underWay, wide } from "../support/pathway";

/** The map in the reply that started the pathway. */
const map = (page: Page) => page.getByRole("log").getByRole("group", { name: "Map of Trigonometry" });
/** The large one: a dialog, or a sheet on a phone. */
const modal = (page: Page) => page.getByRole("dialog", { name: "Map of Trigonometry" });
const large = (page: Page) => modal(page).getByRole("group", { name: "Map of Trigonometry" });
const strip = (page: Page) => page.getByRole("button", { name: /^Open the map of Trigonometry/ });
const toEnd = (ui: any) => ui.scroller.evaluate((el: Element) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight));

test("a broad topic becomes a map that follows the lesson", async ({ open }) => {
  const { page, ui } = await open({ live: true });
  await ui.message.fill("Teach me trigonometry");
  await ui.send.click();
  await stream(
    page,
    { type: "chat", id: chatId, title: "Teach me trigonometry" },
    { type: "tool", name: "start_pathway", label: "Mapped out the topic", detail: "Trigonometry" },
    { type: "pathway", pathway: publicPathway(fresh()), map: "Mapped out Trigonometry" },
    { type: "text", text: "Let’s start with shape." },
  );
  await expect(map(page).locator(".node")).toHaveCount(9);
  await expect(map(page).getByRole("button", { name: "Similar triangles. Working on it." })).toHaveAttribute("aria-current", "step");
  await expect(strip(page)).toHaveText(/Now Similar triangles/);
  await expect(page.getByText("0 of 9 shown")).toBeVisible();
  await expect(ui.section("Chats").getByRole("link", { name: /trigonometry/i })).toBeVisible();
  // The large map doesn't open by itself, and the chat stays at its end.
  await expect(modal(page)).toHaveCount(0);
  await expect(ui.message).toBeFocused();
  await expect.poll(() => toEnd(ui)).toBeLessThan(2);
  // Progress changes the states without drawing the map again.
  const drawing = await map(page).locator("svg").first().elementHandle();
  await stream(page, { type: "pathway", pathway: publicPathway(underWay()) });
  await expect(map(page).getByRole("button", { name: "Similar triangles. Shown." })).toBeVisible();
  await expect(map(page).getByRole("button", { name: /^Laws of sines and cosines\. Skipped\. Builds on Finding angles and/ })).toBeVisible();
  expect(await drawing!.evaluate((el) => el.isConnected)).toBe(true);
  // A split changes its shape.
  await stream(page, { type: "pathway", pathway: publicPathway(splitRatios(underWay())) }, { type: "done", messageId: "m_1" }, null);
  await expect(map(page).locator(".node")).toHaveCount(10);
  await expect(ui.section("Chats").getByRole("link", { name: /1 of 9/ })).toBeVisible();
});

test("a map being drawn doesn't move someone who scrolled up", async ({ open }) => {
  const { page, ui } = await open({ live: true, at: "/c/c_PrimeSeed001", height: 400 });
  await ui.message.fill("Teach me trigonometry");
  await ui.send.click();
  await stream(page, { type: "text", text: "Line.\n\n".repeat(30) });
  await expect.poll(() => ui.scroller.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(600);
  await ui.scroller.evaluate((el) => (el.scrollTop = 100));
  await page.getByRole("button", { name: "Scroll to latest message" }).waitFor();
  await stream(page, { type: "pathway", pathway: publicPathway(fresh()), map: "Mapped out Trigonometry" });
  await expect(map(page).locator(".node")).toHaveCount(9);
  expect(await ui.scroller.evaluate((el) => el.scrollTop)).toBe(100);
});

test("a piece opens in the large map, and can be started, marked and taken back", async ({ open }) => {
  const { page, ui, db } = await open(trigonometry());
  await expect(page.locator(".pw-map"), "only the reply that started it has the map").toHaveCount(1);
  await ui.message.fill("half a thought");
  await map(page).getByRole("button", { name: /^The unit circle/ }).click();
  const circle = modal(page).getByRole("region", { name: "The unit circle" });
  await expect(circle).toContainText("You can start here, but it builds on Sine, cosine and tangent, which you haven’t shown yet.");
  // Known and skipped are the person's word; both can be taken back.
  await circle.getByRole("button", { name: "I know this already" }).click();
  await expect(circle).toContainText("You said you know this");
  await circle.getByRole("button", { name: "I’m not sure of it" }).click();
  await circle.getByRole("button", { name: "Skip" }).click();
  await expect(modal(page)).toContainText("1 of 7 shown");
  await circle.getByRole("button", { name: "Put it back" }).click();
  await expect(modal(page)).toContainText("1 of 8 shown");
  // Going there closes the map, says so in the chat, and keeps what was being written.
  await circle.getByRole("button", { name: "Work on this" }).click();
  await expect(modal(page)).toHaveCount(0);
  await expect(ui.sent.last()).toContainText("Let’s work on “The unit circle”.");
  await expect(strip(page)).toHaveText(/Now The unit circle/);
  await expect(map(page).getByRole("button", { name: /^The unit circle/ }), "the first reply's map is up to date").toHaveAttribute("aria-current", "step");
  expect(db.turns.at(-1)).toMatchObject({ chatId, text: "Let’s work on “The unit circle”.", jump: "circle" });
  await expect(ui.message).toHaveValue("half a thought");
  await expect(ui.message).toBeFocused();
  // A shown piece says what showed it and links to what it put in the graph.
  await map(page).getByRole("button", { name: /^Similar triangles/ }).click();
  await expect(modal(page)).toContainText("You kept the ratio the same");
  await modal(page).getByRole("button", { name: "Similar triangles keep ratios" }).click();
  await expect(page).toHaveURL(/n_SimilarTri01$/);
  await expect(modal(page)).toHaveCount(0);
});

test("the bar opens the map, and closing it returns there", async ({ open }) => {
  const { page } = await open(trigonometry());
  await expect(modal(page)).toHaveCount(0);
  await strip(page).click();
  await expect(modal(page).getByRole("region", { name: "Sine, cosine and tangent" }), "on the current piece").toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal(page)).toHaveCount(0);
  await expect(strip(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await modal(page).waitFor();
  await page.mouse.click(5, 5);
  await expect(modal(page)).toHaveCount(0);
  await expect(strip(page)).toBeFocused();
  // So does the line where a later reply changed the map.
  await page.getByRole("log").getByRole("button", { name: "Added Radians" }).click();
  await modal(page).getByRole("button", { name: "Close map" }).click();
  await expect(modal(page)).toHaveCount(0);
});

test("the chat opens on its map again, and offers the next piece", async ({ open }) => {
  const { page, ui } = await open(trigonometry());
  await expect(ui.section("Chats").getByRole("link", { name: /Teach me trigonometry 1 of 8/ })).toBeVisible();
  await expect(map(page).locator(".node")).toHaveCount(9);
  await expect.poll(() => toEnd(ui)).toBeLessThan(2);
  await strip(page).click();
  await modal(page).getByRole("button", { name: "I know this already" }).click();
  await page.keyboard.press("Escape");
  await expect(strip(page)).toHaveText(/Next Radians/);
  await page.reload();
  await expect(strip(page)).toHaveText(/Next Radians/);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(strip(page)).toHaveText(/Now Radians/);
});

test("the map works from the keyboard, and as a list", async ({ open }) => {
  const { page } = await open(trigonometry());
  const inline = map(page).getByRole("button", { name: /^Finding angles/ });
  await map(page).getByRole("button", { name: /^Sine, cosine and tangent/ }).focus();
  await expect(map(page).locator('[tabindex="0"]'), "one stop for Tab").toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await expect(inline).toBeFocused();
  await page.keyboard.press("Enter");
  await modal(page).getByRole("region", { name: "Finding angles" }).waitFor();
  await modal(page).getByRole("button", { name: "Close details" }).click();
  await expect(large(page).getByRole("button", { name: /^Finding angles/ })).toBeFocused();
  await modal(page).getByRole("button", { name: "Show as a list" }).click();
  const list = modal(page).getByRole("list", { name: "Pieces of Trigonometry" });
  await expect(list.getByRole("button")).toHaveCount(9);
  await list.getByRole("button", { name: /^Radians Started/ }).press("Enter");
  await modal(page).getByRole("region", { name: "Radians" }).waitFor();
  await page.keyboard.press("Escape");
  await expect(inline).toBeFocused();
});

test("the large map pans, zooms and fits; the one in the chat scrolls with it", async ({ open }) => {
  const { page, ui } = await open({ ...trigonometry(), height: 600 });
  await map(page).hover();
  const top = await ui.scroller.evaluate((el) => el.scrollTop);
  await page.mouse.wheel(0, -120);
  await expect.poll(() => ui.scroller.evaluate((el) => el.scrollTop)).toBeLessThan(top);
  await expect(map(page).getByRole("button", { name: "Zoom in" })).toHaveCount(0);
  await strip(page).click();
  const big = large(page);
  const piece = big.getByRole("button", { name: /^Similar triangles/ });
  await piece.waitFor();
  // The dialog grows as it opens.
  await modal(page).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const box = (await big.boundingBox())!;
  const start = (await piece.boundingBox())!;
  await page.mouse.move(box.x + box.width - 30, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 60, box.y + 60, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await piece.boundingBox())!.y - start.y)).toBe(40);
  await big.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(async () => (await piece.boundingBox())!.width).toBeGreaterThan(start.width * 1.2);
  await big.getByRole("button", { name: "Fit the map" }).click();
  await expect(async () => {
    for (const name of [/^Similar/, /^Laws/, /^Sine and cosine waves/]) {
      const r = (await big.getByRole("button", { name }).boundingBox())!;
      expect(r.x >= box.x && r.x + r.width <= box.x + box.width && r.y >= box.y && r.y + r.height <= box.y + box.height).toBe(true);
    }
  }).toPass();
});

// The column can be narrow in a wide window, so the map follows the column.
for (const width of [760, 560, 420])
  test(`a wide map can be read in a column of ${width} px`, async ({ open }) => {
    const { page, ui } = await open({ ...trigonometry(wide()), width: 1440 });
    await map(page).waitFor();
    await page.getByRole("log").evaluate((el, w) => (el.style.width = w + "px"), width);
    await expect(async () => {
      const box = (await map(page).boundingBox())!;
      expect(Math.round(box.width)).toBe(width - 2);
      for (const g of await map(page).locator(".node").all()) {
        const r = (await g.boundingBox())!;
        expect(r.x >= box.x && r.x + r.width <= box.x + box.width).toBe(true);
      }
      // 14 px, scaled.
      expect(await map(page).locator(".pw-layer").evaluate((el) => 14 * new DOMMatrix(getComputedStyle(el).transform).a)).toBeGreaterThan(8.5);
    }).toPass();
    await expect.poll(() => toEnd(ui)).toBeLessThan(2);
    await noOverflow(page);
  });

test("if Mermaid can't be loaded, the list stands in for the map", async ({ open }) => {
  const { page, ui } = await open({ ...trigonometry(), at: "/", allowErrors: [/Failed to load resource/] });
  const chat = ui.section("Chats").getByRole("link", { name: /Teach me trigonometry/ });
  await chat.waitFor();
  await page.waitForLoadState("networkidle");
  await page.route("**/_next/static/**", (route) => route.abort());
  await chat.click();
  const list = page.getByRole("log").getByRole("list", { name: "Pieces of Trigonometry" });
  await list.getByRole("button", { name: /^The unit circle Not started · builds on/ }).click();
  await modal(page).getByRole("region", { name: "The unit circle" }).waitFor();
});

test("a conversation goes on behind the map, and can be ended there", async ({ open }) => {
  const { page } = await open({ ...trigonometry(), speech: "ok" });
  await page.getByRole("button", { name: "Start a voice conversation" }).click();
  await page.getByPlaceholder("Listening…").waitFor();
  await strip(page).click();
  await modal(page).getByRole("button", { name: "Stop the conversation" }).waitFor();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Stop the conversation" })).toBeVisible();
  await strip(page).click();
  await modal(page).getByRole("button", { name: "Stop the conversation" }).click();
  await expect(page.getByRole("button", { name: "Stop the conversation" })).toHaveCount(0);
});

for (const width of [390, 320])
  test(`on a phone ${width} px wide the map opens as a sheet`, async ({ open }) => {
    const { page, ui } = await open({ ...trigonometry(), phone: true, width, speech: "ok" });
    await expect(map(page).locator(".node")).toHaveCount(9);
    await expect.poll(() => toEnd(ui)).toBeLessThan(2);
    await noOverflow(page);
    await page.getByRole("button", { name: "Start a voice conversation" }).tap();
    await strip(page).click();
    const sheet = modal(page);
    await sheet.getByRole("button", { name: /^Finding angles/ }).first().click();
    await noOverflow(page);
    // The sheet covers the message box, so a conversation can be ended here.
    await sheet.getByRole("button", { name: "Stop the conversation" }).tap();
    await expect(sheet.getByRole("button", { name: "Stop the conversation" })).toHaveCount(0);
    await sheet.getByRole("button", { name: "Work on this" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(ui.sent.last()).toContainText("Finding angles");
    await page.getByRole("log").getByRole("button", { name: "Added Radians" }).click();
    await sheet.getByRole("button", { name: "Close map" }).click();
    await expect(sheet).toHaveCount(0);
  });
