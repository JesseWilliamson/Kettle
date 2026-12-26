import { gunzipSync } from "node:zlib";
import type { Page } from "@playwright/test";
import { checkDrawing } from "@/lib/server/drawings";
import { at, expect, go, noOverflow, test } from "../support/app";
import { trigonometry } from "../support/pathway";
import { ask, pendulum } from "../support/questions";
import { say } from "../support/speech";
import { block, thinkpad } from "../support/thinkpad";

// The app being replaced has no thinkpad.
test.skip(process.env.TEST_APP === "old");
// The editor is large, and drawing goes at a person's pace.
test.describe.configure({ timeout: 90_000 });

/** Everything the page asks for, to see that nothing leaves our origin. */
function requests(page: Page) {
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  return urls;
}
const elsewhere = (urls: string[], page: Page) =>
  urls.filter((u) => /^https?:/.test(u) && new URL(u).origin !== new URL(page.url()).origin);

test("draw in the message box, see what goes, send it, and open it large", async ({ open }) => {
  const { page, ui, db } = await open({ clock: "flow" });
  const urls = requests(page);
  const pad = thinkpad(page);
  await pad.open();
  await pad.block();
  await expect(pad.going).toHaveCount(1);
  // A wrong arrow is left standing for a while, then rubbed out and redrawn.
  await pad.think(3000);
  await pad.stroke([[0.6, 0.5], [0.8, 0.5], [0.77, 0.47]]);
  await pad.think(3400);
  await page.keyboard.press("Control+z");
  await pad.stroke([[0.35, 0.5], [0.12, 0.5], [0.15, 0.47]]);
  await expect(pad.going).toHaveCount(2);
  await expect(pad.surface.getByText("Finished drawing and 1 earlier version go with your message.")).toBeVisible();
  // The chat stays usable beside it.
  await ui.message.fill("Is this right?");
  await pad.going.first().click();
  await expect(pad.viewer.getByRole("heading")).toHaveText(/^After 0:\d\d, before you changed it$/);
  await page.keyboard.press("ArrowRight");
  await expect(pad.viewer.getByRole("heading")).toHaveText("Finished drawing");
  await page.keyboard.press("Escape");
  await ui.send.click();
  await expect(pad.surface).toHaveCount(0);
  await expect(pad.draft).toHaveCount(0);
  await pad.sent.waitFor();

  await expect.poll(() => db.turns.length).toBeGreaterThan(0);
  const { text, drawing } = db.turns.at(-1);
  expect(text).toBe("Is this right?");
  expect(drawing.images.map((i: any) => i.change)).toEqual(["erased", undefined]);
  // The server's own check accepts what the browser made.
  expect(checkDrawing(drawing)!.images.every((i) => Math.max(i.w, i.h) <= 1568)).toBe(true);
  expect(JSON.parse(gunzipSync(Buffer.from(drawing.scene, "base64")).toString()).length).toBe(3);

  // The same from the server, after a reload.
  await expect.poll(() => db.chats.length).toBe(3);
  await at(page, /^\/c\//);
  await page.reload();
  await expect(pad.sent.locator("img")).toBeVisible();
  await pad.sent.click();
  await expect(pad.viewer.locator("img")).toHaveCount(3);
  await pad.viewer.getByRole("button", { name: "Continue from this drawing" }).click();
  await pad.canvas.waitFor();
  await expect(pad.going).toHaveCount(1);
  await expect(pad.surface.getByText("Write, sketch or work it out here")).toHaveCount(0);
  expect(elsewhere(urls, page)).toEqual([]);
});

test("the editor and its fonts load only when it is opened, from our own origin", async ({ open }) => {
  const { page, ui, db } = await open();
  const urls = requests(page);
  await page.reload();
  await ui.message.waitFor();
  await page.waitForLoadState("networkidle");
  const scripts = () => urls.filter((u) => /\.(js|css)(\?|$)/.test(u)).length;
  const before = scripts();
  expect(urls.filter((u) => u.includes("/excalidraw/"))).toEqual([]);
  const pad = thinkpad(page);
  await pad.open();
  expect(scripts()).toBeGreaterThan(before);
  // Text typed on the canvas is drawn in the editor's font and goes along as text.
  const box = (await pad.canvas.boundingBox())!;
  await page.keyboard.press("t");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.type("Friction = mg sin θ");
  await expect.poll(() => urls.some((u) => u.includes("/excalidraw/fonts/Excalifont/"))).toBe(true);
  await expect.poll(() => page.evaluate(() => [...document.fonts].filter((f) => f.family === "Excalifont").map((f) => f.status))).toContain("loaded");
  await ui.send.click();
  await expect.poll(() => db.turns.at(-1)?.drawing.text).toBe("Friction = mg sin θ");
  expect(db.turns.at(-1).text).toBe("");
  expect(elsewhere(urls, page)).toEqual([]);
});

test("a question invites a drawing, and a drawing alone answers it", async ({ open }) => {
  const { page, db, form, submit, slider, summary } = await ask(open, block);
  const pad = thinkpad(page);
  await expect(form.getByText("A drawing would help here.")).toBeVisible();
  await pad.open(form.getByRole("button", { name: "Thinkpad" }));
  await expect(form, "the question stays in view").toBeVisible();
  await pad.block();
  await expect(pad.surface.getByText("Finished drawing goes with your answer.")).toBeVisible();
  // Its last marks go too, however soon it is sent.
  await pad.stroke([[0.2, 0.3], [0.3, 0.3]]);
  await expect(submit).toHaveAttribute("aria-disabled", "true");
  await submit.click({ force: true });
  await expect(form.getByText("Set how sure you are first.")).toBeVisible();
  await slider.fill("60");
  await submit.click();
  await expect(summary.getByRole("button", { name: /^Open your drawing/ })).toBeVisible();
  await expect.poll(() => db.turns.length).toBe(1);
  const { answer, drawing } = db.turns.at(-1);
  expect(answer).toEqual({ questionId: block.id, confidence: 60 });
  expect(JSON.parse(gunzipSync(Buffer.from(drawing.scene, "base64")).toString()).length).toBe(3);
  await expect(summary.getByText("Your answer")).toHaveCount(0);
  await page.reload();
  await expect(summary.getByRole("button", { name: /^Open your drawing/ })).toBeVisible();
});

test("a drawing goes with a choice, and comes back when the answer is refused", async ({ open }) => {
  const { page, ui, db, form, submit, slider } = await ask(open, pendulum);
  const pad = thinkpad(page);
  await expect(form.getByText("A drawing would help here.")).toHaveCount(0);
  await ui.option("It doubles").click();
  await pad.open(form.getByRole("button", { name: "Thinkpad" }));
  await pad.block();
  await expect(pad.going).toHaveCount(1);
  await slider.fill("60");
  db.answerMode = "limit";
  await submit.click();
  await page.getByText("The monthly AI budget is used up.").waitFor();
  await expect(form.getByRole("group", { name: "Your drawing" })).toBeVisible();
  await submit.click();
  await expect.poll(() => db.turns.length).toBe(2);
  expect(db.turns[1]).toMatchObject({ answer: { choice: 1 }, drawing: { images: [{}] } });
});

test("a draft stays through closing, other chats and a reload; discarding it can be undone", async ({ open }) => {
  const { page, ui, db } = await open({ at: "/c/c_PrimeSeed001" });
  const pad = thinkpad(page);
  await pad.open();
  await pad.block();
  await pad.surface.getByRole("button", { name: "Done" }).click();
  await expect(pad.surface).toHaveCount(0);
  await expect(pad.draft).toBeVisible();
  await expect(pad.opener).toBeFocused();
  await go(page, "/");
  await expect(pad.draft).toHaveCount(0);
  await go(page, "/c/c_PrimeSeed001");
  await expect(pad.draft).toBeVisible();
  await page.reload();
  await pad.draft.getByRole("button", { name: "Edit" }).click();
  await pad.canvas.waitFor();
  await expect(pad.surface.getByText("Write, sketch or work it out here")).toHaveCount(0);
  await pad.surface.getByRole("button", { name: "Discard drawing" }).click();
  await expect(pad.surface.getByText("Write, sketch or work it out here")).toBeVisible();
  await expect(pad.draft).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).last().click();
  await expect(pad.draft).toBeVisible();
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(1);
  await expect(pad.draft).toHaveCount(0);
  await page.reload();
  await pad.sent.waitFor();
  await expect(pad.draft).toHaveCount(0);
});

test("earlier versions can be left out, and stay left out", async ({ open }) => {
  const { page, ui, db } = await open({ clock: "flow" });
  const pad = thinkpad(page);
  await pad.open();
  await pad.block();
  await pad.think(3200);
  for (const y of [0.66, 0.7, 0.74]) await pad.stroke([[0.3, y], [0.95, y + 0.01]]);
  // One or more: a slow machine pauses between strokes too.
  await expect.poll(() => pad.going.count()).toBeGreaterThan(1);
  await pad.surface.getByRole("switch", { name: "Include earlier versions" }).click();
  await expect(pad.going).toHaveCount(1);
  await expect(pad.surface.getByText("Finished drawing goes with your message.")).toBeVisible();
  await page.reload();
  await expect(pad.draft.getByRole("button", { name: /^View: / })).toHaveCount(1);
  await ui.send.click();
  await expect.poll(() => db.turns.at(-1)?.drawing.images.length).toBe(1);
});

test("a failed load says so and can be tried again", async ({ open }) => {
  const { page } = await open({ allowErrors: [/Failed to load|ERR_FAILED|chunk|Loading/i] });
  const pad = thinkpad(page);
  await page.waitForLoadState("networkidle");
  await page.route(/\/_next\/static\//, (route) => route.abort());
  await pad.opener.click();
  await page.getByText("The thinkpad didn’t load.").waitFor();
  await page.unroute(/\/_next\/static\//);
  await page.getByRole("button", { name: "Try again" }).click();
  const reload = page.getByRole("button", { name: "Reload the page" });
  await expect(pad.canvas.or(reload)).toBeVisible();
  if (await reload.isVisible()) {
    await reload.click();
    await pad.open();
  }
});

test("what doesn't belong is hidden", async ({ open }) => {
  const { page } = await open();
  const pad = thinkpad(page);
  await pad.open();
  await pad.block();
  for (const key of ["Shift+?", "0", "9", "Control+Shift+E", "Control+s", "Control+k", "Alt+r"]) await page.keyboard.press(key);
  await expect(pad.surface.locator(".Modal, .sidebar")).toHaveCount(0);
  for (const name of [".main-menu-trigger", ".sidebar-trigger", ".App-toolbar__extra-tools-trigger", ".help-icon", 'a[href^="http"]'])
    await expect(pad.surface.locator(name).filter({ visible: true }), name).toHaveCount(0);
});

for (const phone of [false, true])
  test(`voice can be switched while drawing, and what is said goes along, on a ${phone ? "phone" : "desktop"}`, async ({ open }) => {
    const { page, form, submit, slider, db } = await ask(open, block, { phone, speech: "ok" });
    const pad = thinkpad(page, { touch: phone });
    await pad.open(form.getByRole("button", { name: "Thinkpad" }));
    await pad.block();
    // The switch is in view, and its shortcut works with the focus on the canvas.
    await page.keyboard.press("Control+Shift+M");
    const stop = (phone ? pad.surface : page).getByRole("button", { name: "Stop listening" });
    await stop.click({ trial: true });
    await say(page, "friction has to point up the slope");
    await pad.stroke([[0.35, 0.5], [0.12, 0.5]]);
    await expect(pad.going.last()).toBeVisible();
    await stop.click();
    if (phone) await pad.surface.getByRole("button", { name: "Done" }).click();
    await slider.fill("60");
    await submit.click();
    await expect.poll(() => db.turns.at(-1)?.spoken).toBe("friction has to point up the slope");
    expect(db.turns.at(-1).drawing.images.length).toBeGreaterThan(0);
  });

for (const width of [390, 320])
  test(`on a ${width} px phone it covers the chat, keeps the question and takes touch`, async ({ open }) => {
    const { page, form, submit, slider, db } = await ask(open, block, { phone: true, width, height: width === 390 ? 844 : 568 });
    const pad = thinkpad(page, { touch: true });
    await pad.open(form.getByRole("button", { name: "Thinkpad" }));
    await expect(pad.surface.getByText("A block slides")).toBeVisible();
    await expect(page.getByRole("button", { name: "Open menu" }), "the app's header isn't covered").toBeVisible();
    await pad.block();
    await expect(pad.going.last()).toBeVisible();
    await noOverflow(page);
    expect(await page.evaluate(() => [scrollX, scrollY]), "drawing scrolls nothing").toEqual([0, 0]);
    await pad.surface.getByRole("button", { name: "Show the whole question" }).click();
    await pad.surface.getByRole("button", { name: "Done" }).click();
    await expect(form.getByRole("group", { name: "Your drawing" })).toBeVisible();
    await noOverflow(page);
    await slider.fill("60");
    await submit.click();
    await expect.poll(() => db.turns.at(-1)?.drawing.images.length).toBeGreaterThan(0);
  });

test("a drawing sent while a new chat starts belongs to that chat, and a failed send gives it back", async ({ open }) => {
  const { page, ui, db } = await open();
  const pad = thinkpad(page);
  await pad.open();
  await pad.block();
  await ui.message.fill("fail please");
  await ui.send.click();
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => db.turns.length).toBe(2);
  expect(db.turns[1].drawing.images.length).toBe(1);
});

test("opening a pathway's map leaves the thinkpad and its draft alone", async ({ open }) => {
  const { page } = await open(trigonometry());
  const pad = thinkpad(page);
  await pad.open();
  await pad.block();
  await page.getByRole("button", { name: /^Open the map of Trigonometry/ }).click();
  const map = page.getByRole("dialog", { name: "Map of Trigonometry" });
  await map.waitFor();
  await page.keyboard.press("Escape");
  await expect(map).toHaveCount(0);
  await expect(pad.surface).toBeVisible();
  // Closing it shows what was drawn.
  await pad.surface.getByRole("button", { name: "Done" }).click();
  await expect(pad.draft).toBeVisible();
});
