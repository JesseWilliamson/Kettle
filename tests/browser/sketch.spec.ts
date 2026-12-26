// Still sketches in a reply: shown as they come, in the page's colours, at any
// width, opened large, and there again after a reload or a failure.
// What the server makes of the teacher's lines is in lib/sketch and lib/server.
import type { Page } from "@playwright/test";
import { expect, noOverflow, stream, test } from "../support/app";
import { charted, chatId, sketched, withSketches } from "../support/sketch";

test.skip(process.env.TEST_APP === "old", "Sketches are the Next app's.");
const figure = (page: Page) => page.getByRole("figure");
const canvas = (page: Page) => page.locator(".sk-sheet canvas");
/** The colours of the painted pixels, most used first, as r,g,b. */
const inks = (page: Page) =>
  canvas(page)
    .first()
    .evaluate((c: HTMLCanvasElement) => {
      const { data } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
      const count: Record<string, number> = {};
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 255) count[`${data[i]},${data[i + 1]},${data[i + 2]}`] = (count[`${data[i]},${data[i + 1]},${data[i + 2]}`] ?? 0) + 1;
      return Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k);
    });
const light = (ink: string) => ink.split(",").every((v) => Number(v) > 200);
const dark = (ink: string) => ink.split(",").every((v) => Number(v) < 60);
const engine = /\.js(\?|$)/;

test("a sketch shows as soon as it is drawn, and stays when the text places it", async ({ open }) => {
  const { page, ui } = await open({ live: true });
  await ui.message.fill("A ladder on a wall");
  await ui.send.click();
  await stream(page, { type: "chat", id: chatId, title: "Ladder" }, { type: "sketch" });
  await expect(page.getByText("Drawing a sketch…")).toBeVisible();
  const ref = await sketched("triangle");
  await stream(page, { type: "sketch", ref });
  await expect(page.getByText("Drawing a sketch…")).toHaveCount(0);
  await expect(canvas(page)).toBeVisible();
  await canvas(page).evaluate((c) => c.setAttribute("data-same", ""));
  await stream(page, { type: "text", text: "Here it is.\n\n[[s_0000" });
  await expect(ui.replies).not.toContainText("[[");
  await stream(page, { type: "text", text: "00000001]]\n\nHow high does it reach?" }, { type: "done", messageId: "m_1" }, null);
  await expect(ui.stop).toHaveCount(0);
  await expect(page.locator("canvas[data-same]")).toBeVisible();
  const [a, b, c] = await Promise.all([ui.replies.getByText("Here it is."), figure(page), ui.replies.getByText("How high does it reach?")].map((l) => l.boundingBox()));
  expect(a!.y + a!.height).toBeLessThanOrEqual(b!.y);
  expect(b!.y + b!.height).toBeLessThanOrEqual(c!.y);
  await ui.replies.getByRole("button", { name: "Copy reply" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`(Sketch: ${ref.alt})`);
});

test("it is there after a reload, the same to the pixel, and says what it shows", async ({ open }) => {
  const ref = await sketched("incline");
  const { page } = await open(withSketches(ref));
  await expect(canvas(page)).toBeVisible();
  await expect(page.getByRole("figure", { name: ref.alt })).toBeVisible();
  const picture = () => canvas(page).evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const before = await picture();
  await page.reload();
  await expect(canvas(page)).toBeVisible();
  expect(await picture()).toBe(before);
});

test("it stands in the middle of the reply, with space above and below", async ({ open }) => {
  const { page, ui } = await open({ live: true });
  await ui.message.fill("A ladder on a wall");
  await ui.send.click();
  await stream(page, { type: "chat", id: chatId, title: "Ladder" }, { type: "sketch", ref: await sketched("triangle") }, { type: "text", text: "Here it is.\n\n[[s_000000000001]]\n\nHow high?" }, { type: "done", messageId: "m_1" }, null);
  await expect(ui.stop).toHaveCount(0);
  await expect(canvas(page)).toBeVisible();
  const [reply, above, sketch, below] = (await Promise.all([ui.replies, ui.replies.getByText("Here it is."), canvas(page), ui.replies.getByText("How high?")].map((l) => l.boundingBox()))).map((b) => b!);
  expect(sketch.width).toBeLessThan(reply.width - 20);
  expect(Math.abs(sketch.x + sketch.width / 2 - (reply.x + reply.width / 2))).toBeLessThan(1);
  expect(sketch.y - (above.y + above.height)).toBeGreaterThanOrEqual(24);
  expect(below.y - (sketch.y + sketch.height)).toBeGreaterThanOrEqual(24);
});

test("it follows the theme without a reload", async ({ open }) => {
  const { page } = await open({ ...withSketches(await sketched("abc")), theme: "system" });
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(async () => dark((await inks(page))[0])).toBe(true);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(async () => light((await inks(page))[0])).toBe(true);
});

test("it opens large, sharper, and closes by Escape, the button or itself", async ({ open }) => {
  const { page } = await open(withSketches(await sketched("triangle")));
  await expect(canvas(page)).toBeVisible();
  const small = (await canvas(page).boundingBox())!;
  const pixels = () => canvas(page).evaluate((c: HTMLCanvasElement) => c.width);
  const before = await pixels();
  for (const leave of [() => page.keyboard.press("Escape"), () => page.getByRole("button", { name: "Close" }).click(), () => page.getByRole("button", { name: "Make the sketch small again" }).click()]) {
    await page.getByRole("button", { name: "Enlarge the sketch" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect.poll(async () => (await canvas(page).boundingBox())!.height).toBeGreaterThan(small.height * 1.3);
    await expect.poll(pixels).toBeGreaterThan(before * 1.3);
    await leave();
    await expect(dialog).toHaveCount(0);
    await expect.poll(async () => (await canvas(page).boundingBox())!.width).toBeCloseTo(small.width, 0);
  }
});

test("on a small phone each fits or scrolls in its own place, at a size to read", async ({ open }) => {
  const refs = [await sketched("triangle", 1), await sketched("cell", 2), await sketched("market", 3), await charted("steps", 4), await charted("lanes", 5), await charted("ideas", 6)];
  const { page } = await open({ ...withSketches(...refs), phone: true });
  await page.setViewportSize({ width: 340, height: 740 });
  await expect(canvas(page)).toHaveCount(refs.length);
  await noOverflow(page);
  for (const [i, ref] of refs.entries()) {
    const box = (await canvas(page).nth(i).boundingBox())!;
    expect(box.width / ref.narrow.w).toBeGreaterThan(0.67);
    expect(box.width / box.height).toBeCloseTo(ref.narrow.w / ref.narrow.h, 1);
  }
});

test("a reply without a sketch doesn't load the engine, and one that fails to load says so in words", async ({ open }) => {
  const ref = await sketched("triangle");
  const { page, ui } = await open({ live: true, phone: true, allowErrors: [/chunk|ERR_FAILED/i] });
  // What Excalidraw's hand is drawn with. On a phone the pad, which needs it too, stays closed.
  const drawers: string[] = [];
  page.on("response", async (r) => engine.test(r.url()) && /hachureGap/.test(await r.text().catch(() => "")) && drawers.push(r.url()));
  await page.reload();
  await ui.message.fill("Hello");
  await ui.send.click();
  await stream(page, { type: "chat", id: chatId, title: "Ladder" }, { type: "text", text: "Hello. " });
  await expect(ui.replies.getByText("Hello.")).toBeVisible();
  expect(drawers).toEqual([]);
  await page.route(engine, (route) => route.abort());
  await stream(page, { type: "sketch", ref });
  await expect(page.getByRole("figure").getByText(ref.alt)).toBeVisible();
  await page.unroute(engine);
  await page.getByRole("button", { name: "Draw it again" }).click();
  await expect(canvas(page)).toBeVisible();
  await expect.poll(() => drawers.length).toBe(1);
});
