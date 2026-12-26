import type { Page } from "@playwright/test";
import { publicPathway } from "../../lib/server/pathways";
import { expect, noOverflow, stream, test } from "../support/app";
import { chatId, fresh, splitRatios, trigonometry, underWay } from "../support/pathway";

const map = (page: Page) => page.getByRole("log", { name: "Conversation" }).getByRole("group", { name: "Map of Trigonometry" });
const panel = (page: Page) => page.getByRole("complementary", { name: "Map" });
const strip = (page: Page) => page.getByRole("button", { name: /^Trigonometry pathway/ });

test("a broad topic becomes a map that follows the lesson", async ({ open }) => {
  const { page, ui } = await open({ live: true, sidebar: "chats" });
  await ui.message.fill("Teach me trigonometry");
  await ui.send.click();
  await stream(
    page,
    { type: "chat", id: chatId, title: "Teach me trigonometry" },
    { type: "tool", name: "start_pathway", label: "Mapped out the topic", detail: "Trigonometry" },
    { type: "pathway", pathway: publicPathway(fresh()), map: "Mapped out Trigonometry" },
    { type: "text", text: "Let’s start with shape." },
  );
  await expect(map(page).getByRole("button")).toHaveCount(9);
  await expect(map(page).getByRole("button", { name: "Similar triangles. Working on it." })).toHaveAttribute("aria-current", "step");
  await expect(strip(page)).toHaveText(/Now Similar triangles 0 of 9 shown/);
  await expect(ui.nav.getByRole("link", { name: /trigonometry/i })).toBeVisible();
  // It is also open beside the chat, and stays closed once closed.
  await expect(panel(page).getByRole("group", { name: "Map of Trigonometry" })).toBeVisible();
  await expect(ui.message).toBeFocused();
  await strip(page).click();
  await expect(panel(page)).toBeHidden();
  // Progress changes the states without drawing the map again.
  const drawing = await map(page).locator("svg").first().elementHandle();
  await stream(page, { type: "pathway", pathway: publicPathway(underWay()) });
  await expect(map(page).getByRole("button", { name: "Similar triangles. Shown." })).toBeVisible();
  await expect(map(page).getByRole("button", { name: /^Laws of sines and cosines\. Skipped\. Builds on Finding angles and/ })).toBeVisible();
  expect(await drawing!.evaluate((el) => el.isConnected)).toBe(true);
  await expect(panel(page)).toBeHidden();
  // A split changes its shape.
  await stream(page, { type: "pathway", pathway: publicPathway(splitRatios(underWay())) }, { type: "done", messageId: "m_1" }, null);
  await expect(map(page).getByRole("button")).toHaveCount(10);
  await expect(ui.nav.getByRole("link", { name: /1 of 9/ })).toBeVisible();
});

test("a piece opens beside the chat, and can be started, marked and taken back", async ({ open }) => {
  const { page, ui, db } = await open({ ...trigonometry(), sidebar: "chats" });
  await expect(map(page), "only the latest map is drawn").toHaveCount(1);
  await page.getByRole("button", { name: "Mapped out Trigonometry" }).waitFor();
  await map(page).getByRole("button", { name: /^The unit circle/ }).click();
  const circle = panel(page).getByRole("region", { name: "The unit circle" });
  await expect(circle).toContainText("You can start here, but it builds on Sine, cosine and tangent, which you haven’t shown yet.");
  // Known and skipped are the person's word; both can be taken back.
  await circle.getByRole("button", { name: "I know this already" }).click();
  await expect(circle).toContainText("You said you know this");
  await circle.getByRole("button", { name: "I’m not sure of it" }).click();
  await circle.getByRole("button", { name: "Skip" }).click();
  await expect(strip(page)).toHaveText(/1 of 7 shown/);
  await circle.getByRole("button", { name: "Put it back" }).click();
  await expect(strip(page)).toHaveText(/1 of 8 shown/);
  // Going there says so in the chat, and keeps what was being written.
  await ui.message.fill("half a thought");
  await circle.getByRole("button", { name: "Work on this" }).click();
  await expect(ui.sent.last()).toContainText("Let’s work on “The unit circle”.");
  await expect(strip(page)).toHaveText(/Now The unit circle/);
  expect(db.turns.at(-1)).toMatchObject({ chatId, text: "Let’s work on “The unit circle”.", jump: "circle" });
  await expect(ui.message).toHaveValue("half a thought");
  // A shown piece says what showed it and links to what it put in the graph.
  await panel(page).getByRole("button", { name: "Fit the map" }).click();
  await panel(page).getByRole("group", { name: "Map of Trigonometry" }).getByRole("button", { name: /^Similar triangles/ }).click();
  await expect(panel(page)).toContainText("You kept the ratio the same");
  await panel(page).getByRole("button", { name: "Similar triangles keep ratios" }).click();
  await expect(page).toHaveURL(/n_SimilarTri01$/);
});

test("the chat opens on its map again, and offers the next piece", async ({ open }) => {
  const setup = trigonometry();
  const { page, ui } = await open({ ...setup, sidebar: "chats" });
  await expect(ui.nav.getByRole("link", { name: /Teach me trigonometry 1 of 8/ })).toBeVisible();
  await strip(page).click();
  await panel(page).getByRole("button", { name: "I know this already" }).click();
  await page.reload();
  await expect(strip(page)).toHaveText(/Next Radians/);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(strip(page)).toHaveText(/Now Radians/);
});

test("the map works from the keyboard, and as a list", async ({ open }) => {
  const { page } = await open(trigonometry());
  const current = map(page).getByRole("button", { name: /^Sine, cosine and tangent/ });
  await current.focus();
  await expect(map(page).locator('[tabindex="0"]'), "one stop for Tab").toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await expect(map(page).getByRole("button", { name: /^Finding angles/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await panel(page).getByRole("region", { name: "Finding angles" }).waitFor();
  await panel(page).getByRole("button", { name: "Show as a list" }).click();
  const list = panel(page).getByRole("list", { name: "Pieces of Trigonometry" });
  await expect(list.getByRole("button")).toHaveCount(9);
  await list.getByRole("button", { name: /^Radians Started/ }).press("Enter");
  await panel(page).getByRole("region", { name: "Radians" }).waitFor();
});

test("the map pans, zooms and fits", async ({ open }) => {
  const { page } = await open(trigonometry());
  await strip(page).click();
  const big = panel(page).getByRole("group", { name: "Map of Trigonometry" });
  const piece = big.getByRole("button", { name: /^Similar triangles/ });
  await piece.waitFor();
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
  for (const name of [/^Similar/, /^Laws/, /^Sine and cosine waves/])
    await expect
      .poll(async () => {
        const r = (await big.getByRole("button", { name }).boundingBox())!;
        return r.x >= box.x && r.x + r.width <= box.x + box.width && r.y >= box.y && r.y + r.height <= box.y + box.height;
      })
      .toBe(true);
});

test("if Mermaid can't be loaded, the list stands in for the map", async ({ open }) => {
  const { page, ui } = await open({ ...trigonometry(), at: "/", sidebar: "chats", allowErrors: [/Failed to load resource/] });
  const chat = ui.nav.getByRole("link", { name: /Teach me trigonometry/ });
  await chat.waitFor();
  await page.waitForLoadState("networkidle");
  await page.route("**/_next/static/**", (route) => route.abort());
  await chat.click();
  const list = page.getByRole("log").getByRole("list", { name: "Pieces of Trigonometry" });
  await list.getByRole("button", { name: /^The unit circle Not started · builds on/ }).click();
  await panel(page).getByRole("region", { name: "The unit circle" }).waitFor();
});

for (const width of [390, 320])
  test(`on a phone ${width} px wide the map opens as a sheet`, async ({ open }) => {
    const { page, ui } = await open({ ...trigonometry(), phone: true, width });
    await map(page).getByRole("button", { name: /^Sine, cosine/ }).waitFor();
    const toEnd = () => ui.scroller.evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight));
    await expect.poll(toEnd, "the chat still opens at its end").toBeLessThan(2);
    await noOverflow(page);
    await strip(page).click();
    const sheet = page.getByRole("dialog", { name: "Map" });
    await sheet.getByRole("button", { name: /^Finding angles/ }).first().click();
    await noOverflow(page);
    await sheet.getByRole("button", { name: "Work on this" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(ui.sent.last()).toContainText("Finding angles");
    await strip(page).click();
    await sheet.getByRole("button", { name: "Close map" }).click();
    await expect(sheet).toHaveCount(0);
  });
