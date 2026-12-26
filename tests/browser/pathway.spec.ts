import type { Locator, Page } from "@playwright/test";
import { createPathway, publicPathway } from "../../lib/server/pathways";
import { expect, noOverflow, stream, test } from "../support/app";
import { chatId, fresh, splitRatios, trigonometry, underWay } from "../support/pathway";

const panel = (page: Page) => page.getByRole("complementary", { name: "Map" });
const map = (page: Page) => panel(page).getByRole("group", { name: "Map of Trigonometry" });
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
  await expect(map(page).locator(".node")).toHaveCount(9);
  await expect(map(page).getByRole("button", { name: "Similar triangles. Working on it." })).toHaveAttribute("aria-current", "step");
  await expect(strip(page)).toHaveText(/Now Similar triangles 0 of 9 shown/);
  await expect(ui.nav.getByRole("link", { name: /trigonometry/i })).toBeVisible();
  // It opened by itself, without taking the focus.
  await expect(ui.message).toBeFocused();
  // Progress changes the states without drawing the map again.
  const drawing = await map(page).locator("svg").first().elementHandle();
  await stream(page, { type: "pathway", pathway: publicPathway(underWay()) });
  await expect(map(page).getByRole("button", { name: "Similar triangles. Shown." })).toBeVisible();
  await expect(map(page).getByRole("button", { name: /^Laws of sines and cosines\. Skipped\. Builds on Finding angles and/ })).toBeVisible();
  expect(await drawing!.evaluate((el) => el.isConnected)).toBe(true);
  // A split changes its shape.
  await stream(page, { type: "pathway", pathway: publicPathway(splitRatios(underWay())) }, { type: "done", messageId: "m_1" }, null);
  await expect(map(page).locator(".node")).toHaveCount(10);
  await expect(ui.nav.getByRole("link", { name: /1 of 9/ })).toBeVisible();
});

test("a piece opens beside the chat, and can be started, marked and taken back", async ({ open }) => {
  const { page, ui, db } = await open({ ...trigonometry(), sidebar: "chats" });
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
  await expect(circle, "the details close, and the map stays").toBeHidden();
  await map(page).getByRole("button", { name: /^Similar triangles/ }).click();
  await expect(panel(page)).toContainText("You kept the ratio the same");
  await panel(page).getByRole("button", { name: "Similar triangles keep ratios" }).click();
  await expect(page).toHaveURL(/n_SimilarTri01$/);
});

test("the chat opens on its map again, and offers the next piece", async ({ open }) => {
  const setup = trigonometry();
  const { page, ui } = await open({ ...setup, sidebar: "chats" });
  await expect(ui.nav.getByRole("link", { name: /Teach me trigonometry 1 of 8/ })).toBeVisible();
  await map(page).getByRole("button", { name: /^Sine, cosine/ }).click();
  await panel(page).getByRole("button", { name: "I know this already" }).click();
  await expect(strip(page)).toHaveText(/Next Radians/);
  await page.reload();
  await expect(strip(page)).toHaveText(/Next Radians/);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(strip(page)).toHaveText(/Now Radians/);
});

test("the map works from the keyboard, and as a list", async ({ open }) => {
  const { page, ui } = await open(trigonometry());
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
  await page.keyboard.press("Escape");
  await expect(ui.message).toBeFocused();
});

test("the map pans, zooms and fits", async ({ open }) => {
  const { page } = await open(trigonometry());
  const big = map(page);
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
  const list = panel(page).getByRole("list", { name: "Pieces of Trigonometry" });
  await list.getByRole("button", { name: /^The unit circle Not started · builds on/ }).click();
  await panel(page).getByRole("region", { name: "The unit circle" }).waitFor();
});

/** In whole pixels. */
const box = async (l: Locator) => {
  const { x, y, width, height } = (await l.boundingBox())!;
  const [left, top] = [Math.round(x), Math.round(y)];
  return { x: left, y: top, width: Math.round(x + width) - left, height: Math.round(y + height) - top };
};
const apart = (a: DOMRect | any, b: DOMRect | any) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

for (const width of [1280, 1440, 2560])
  test(`the map's window covers nothing at ${width} px`, async ({ open }) => {
    const { page, ui } = await open({ ...trigonometry(), width });
    await map(page).getByRole("button", { name: /^Laws/ }).waitFor();
    const clear = async () => {
      const window = await box(panel(page));
      for (const part of [page.getByRole("log"), ui.composer, page.getByRole("group", { name: "Voice" })]) expect(apart(window, await box(part))).toBe(true);
      expect((await box(ui.composer)).width, "the conversation keeps its room").toBeGreaterThan(550);
    };
    await expect(async () => clear()).toPass();
    // The whole map shows, and the chat is at its end.
    const [m, last] = [await box(map(page)), await box(map(page).getByRole("button", { name: /^Laws/ }))];
    expect(last.y + last.height).toBeLessThan(m.y + m.height);
    await expect.poll(() => ui.scroller.evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight))).toBeLessThan(2);
    // Details open inside the window, under the map.
    await map(page).getByRole("button", { name: /^The unit circle/ }).click();
    await panel(page).getByRole("button", { name: "Work on this" }).waitFor();
    await expect(async () => clear()).toPass();
    expect((await box(map(page))).height).toBeGreaterThanOrEqual(149);
    await panel(page).getByRole("button", { name: "Close details" }).click();
    await expect(map(page).getByRole("button", { name: /^The unit circle/ })).toBeFocused();
    await panel(page).getByRole("button", { name: "Collapse map" }).click();
    await expect(map(page)).toBeHidden();
    await expect(async () => clear()).toPass();
    await noOverflow(page);
  });

test("the window widens for a wide map, and still covers nothing", async ({ open }) => {
  const wide = createPathway({
    topic: "Trigonometry",
    pieces: ["root", "one", "two", "three", "four"].map((id) => ({ id, title: "Piece " + id, goal: "Goal.", needs: id === "root" ? [] : ["root"], propositions: [], known: "" })),
    first: "root",
  });
  const { page, ui } = await open({ ...trigonometry(wide), width: 1440 });
  await expect(async () => {
    const m = await box(map(page));
    for (const id of ["one", "four"]) {
      const piece = await box(map(page).getByRole("button", { name: new RegExp("^Piece " + id) }));
      expect(piece.x >= m.x && piece.x + piece.width <= m.x + m.width).toBe(true);
    }
    expect(apart(await box(panel(page)), await box(ui.composer))).toBe(true);
  }).toPass();
});

test("the window moves, resizes, and stays where it was put", async ({ open }) => {
  const { page } = await open(trigonometry());
  const window = panel(page);
  const handle = window.getByRole("button", { name: "Move the map of Trigonometry" });
  await map(page).waitFor();
  const start = await box(window);
  const drag = async (x: number, y: number, dx: number, dy: number) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 4 });
    await page.mouse.up();
  };
  const middle = await box(handle);
  await drag(middle.x + 60, middle.y + 15, -60, -40);
  let now = await box(window);
  expect([now.x - start.x, now.y - start.y]).toEqual([-60, -40]);
  // Its corner changes its size; the other corner stays.
  await drag(now.x + 2, now.y + 2, -50, -30);
  const larger = await box(window);
  expect([larger.width - now.width, larger.height - now.height, larger.x + larger.width]).toEqual([50, 30, now.x + now.width]);
  // It can't leave the chat, and a smaller browser doesn't lose it.
  const grip = await box(handle);
  await drag(grip.x + 60, grip.y + 15, 900, 900);
  now = await box(window);
  const view = page.viewportSize()!;
  expect([now.x + now.width, now.y + now.height]).toEqual([view.width, view.height]);
  await page.setViewportSize({ width: 1200, height: 600 });
  await expect(async () => {
    const r = await box(window);
    expect(r.x + r.width).toBeLessThanOrEqual(1200);
    expect(r.y + r.height).toBeLessThanOrEqual(600);
    expect(r.y).toBeGreaterThan(90);
  }).toPass();
  await page.setViewportSize(view);
  await expect.poll(() => box(window)).toEqual(now);
  await page.reload();
  await expect.poll(() => box(window)).toEqual(now);
  // The same from the keyboard.
  await handle.focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowUp");
  await expect.poll(async () => [(await box(window)).x - now.x, (await box(window)).y - now.y]).toEqual([-20, -20]);
  await page.keyboard.press("Shift+ArrowRight");
  await expect.poll(async () => (await box(window)).width - now.width).toBe(20);
  await page.keyboard.press("Home");
  await expect.poll(() => box(window)).toEqual(start);
});

test("the window stays closed or collapsed until it is asked for", async ({ open }) => {
  const { page, ui } = await open(trigonometry());
  await panel(page).getByRole("button", { name: "Collapse map" }).click();
  await page.reload();
  await panel(page).getByRole("button", { name: "Expand map" }).waitFor();
  await expect(map(page)).toBeHidden();
  await panel(page).getByRole("button", { name: "Close map" }).click();
  await expect(ui.message).toBeFocused();
  await page.reload();
  await expect(strip(page)).toHaveAttribute("aria-expanded", "false");
  await expect(panel(page)).toHaveCount(0);
  // Both the strip and the line in the conversation open it.
  await page.getByRole("log").getByRole("button", { name: "Added Radians" }).click();
  await expect(map(page), "and it is no longer collapsed").toBeVisible();
  await strip(page).click();
  await expect(panel(page)).toHaveCount(0);
  await strip(page).click();
  await expect(map(page)).toBeVisible();
});

for (const width of [390, 320])
  test(`on a phone ${width} px wide the map opens as a sheet`, async ({ open }) => {
    const { page, ui } = await open({ ...trigonometry(), phone: true, width, speech: "ok" });
    await strip(page).waitFor();
    await expect(panel(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Think aloud" }).tap();
    await strip(page).click();
    const sheet = page.getByRole("dialog", { name: "Map of Trigonometry" });
    await sheet.getByRole("button", { name: /^Finding angles/ }).first().click();
    await noOverflow(page);
    // The sheet covers the voice row, so voice can be turned off here.
    await sheet.getByRole("button", { name: "Stop listening" }).tap();
    await expect(sheet.locator("[data-voice-indicator]")).toHaveCount(0);
    await sheet.getByRole("button", { name: "Work on this" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(ui.sent.last()).toContainText("Finding angles");
    await page.getByRole("log").getByRole("button", { name: "Added Radians" }).click();
    await sheet.getByRole("button", { name: "Close map" }).click();
    await expect(sheet).toHaveCount(0);
  });
