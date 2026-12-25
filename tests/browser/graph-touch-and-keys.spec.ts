import { expect, place, test } from "../support/app";
import { distance, graph, locate, small } from "../support/graph";
import { openGraph } from "../support/graph-view";

test("dragging, coasting, keys and the context menu", async ({ open }) => {
  const { page, run, canvas, box, trace, moveTo, rest } = await openGraph(open, small());
  const before = locate(await rest(), "Hub");
  await moveTo(before);
  await page.mouse.down();
  await page.mouse.move(box.x + before.x + 100, box.y + before.y + 80, {
    steps: 10,
  });
  await run(60);
  const dragged = locate(await trace(), "Hub");
  expect(distance(dragged, { x: before.x + 100, y: before.y + 80 }), "a node tracks the pointer").toBeLessThan(2);
  await run(110);
  await page.mouse.up();
  await page.mouse.move(1, 1);
  const settled = locate(await rest(), "Hub");
  expect(distance(settled, dragged), "it springs back once let go").toBeGreaterThan(2);
  expect(await place(page), "a drag opens nothing").toBe("/graph");
  await canvas.focus();
  await page.keyboard.press("ArrowRight");
  await run(80);
  const panned = locate(await trace(), "Hub");
  expect(Math.abs(panned.x - settled.x + 38), "arrow keys pan").toBeLessThan(0.5);
  // A quick flick of the background coasts.
  await page.mouse.move(box.x + 500, box.y + 90);
  await page.mouse.down();
  await page.mouse.move(box.x + 543, box.y + 110, { steps: 5 });
  await page.mouse.up();
  const flicked = locate(await trace(), "Hub");
  await run(250);
  expect(locate(await trace(), "Hub").x - flicked.x, "a fast pan coasts after release").toBeGreaterThan(1);
  await page.keyboard.press("0");
  const fitted = await rest();
  expect(locate(fitted, "Hub").r, "0 fits the graph").toBeGreaterThan(8);
  const hub = locate(fitted, "Hub");
  await page.mouse.click(box.x + hub.x, box.y + hub.y, { button: "right" });
  await page.getByRole("menuitem", { name: "Ask about this" }).waitFor();
  await page.keyboard.press("Escape");
  await page.mouse.click(box.x + 40, box.y + 300, { button: "right" });
  await page.getByRole("menuitem", { name: "Graph settings" }).waitFor();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await run(50); // the closed menu hands focus back in a timer
  await expect(canvas).toBeFocused();
  await page.keyboard.press("/");
  const search = page.getByRole("combobox", { name: "Search propositions" });
  await expect(search, "/ goes to the search").toBeFocused();
  await page.mouse.click(box.x + 40, box.y + 300, { button: "right" });
  await page.getByRole("menuitem", { name: "Search propositions" }).click();
  await expect(async () => {
    await run(200);
    await expect(search, "so does the menu, and the search keeps the focus").toBeFocused({ timeout: 100 });
  }).toPass({ timeout: 6000 });
});

test("touch: pinch, drag, coast, long press and sheets", async ({ open }) => {
  const names = ["Index", "Ay", "Bee", "Sea", ...Array.from({ length: 10 }, (_, i) => "Page " + i)];
  const db = graph(
    names,
    names.slice(1).map((n) => n + " > Index"),
  );
  const { page, run, ui, canvas, box, button, trace, rest } = await openGraph(open, db, { phone: true });
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...points) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map(([x, y, id = 1]) => ({
        x: x + box.x,
        y: y + box.y,
        id,
        radiusX: 6,
        radiusY: 6,
        force: 0.8,
      })),
    });
  const hub = async () => (await trace()).dots.filter((d) => d.r > 1).sort((a, b) => b.r - a.r)[0];
  await rest();
  for (const name of ["Graph settings", "Fit graph to view", "Group by source", "Zoom in", "Zoom out"]) {
    const b = await button(name).boundingBox();
    expect(b.width >= 43 && b.height >= 43, name + " is a large target").toBeTruthy();
  }
  const start = await hub();
  await button("Zoom in").tap();
  await run(600);
  expect(Math.abs(((await hub()).r / start.r) ** 2 - 1.4)).toBeLessThan(0.01);
  await button("Fit graph to view").tap();
  await run(100);
  const fitted = await hub();
  const left = fitted.x - 52,
    right = fitted.x + 52;
  await touch("touchStart", [left, fitted.y, 1], [right, fitted.y, 2]);
  for (let i = 1; i <= 6; i++) await touch("touchMove", [left - i * 4, fitted.y, 1], [right + i * 4, fitted.y, 2]);
  await run(80);
  const pinched = await hub();
  expect(Math.abs((pinched.r / fitted.r) ** 2 - 1.46), "a pinch scales").toBeLessThan(0.03);
  expect(distance(pinched, fitted), "around the fingers").toBeLessThan(4);
  await touch("touchEnd");
  expect(await place(page), "a pinch opens nothing").toBe("/graph");
  await button("Fit graph to view").tap();
  await run(100);
  const held = await hub();
  await touch("touchStart", [held.x, held.y]);
  for (let i = 1; i <= 5; i++) await touch("touchMove", [held.x + 9 * i, held.y + 5 * i]);
  await run(50);
  expect(distance(await hub(), { x: held.x + 45, y: held.y + 25 }), "a node follows the fingertip").toBeLessThan(3);
  await touch("touchEnd");
  await rest();
  expect(await place(page)).toBe("/graph");
  await button("Fit graph to view").tap();
  await run(100);
  await touch("touchStart", [26, 90]);
  for (let i = 1; i <= 5; i++) await touch("touchMove", [26 + 4 * i, 90 + 4 * i]);
  await touch("touchEnd");
  const coasting = await hub();
  await run(250);
  expect((await hub()).x, "a quick swipe coasts").toBeGreaterThan(coasting.x + 1);
  await button("Fit graph to view").tap();
  await run(100);
  const target = await hub();
  await touch("touchStart", [target.x, target.y]);
  await run(810);
  await touch("touchEnd");
  const actions = page.getByRole("dialog", { name: "Index" });
  await actions.getByRole("button", { name: "Ask about this" }).waitFor();
  await expect(page.getByRole("menu"), "one menu, not two").toHaveCount(0);
  await actions.getByRole("button", { name: "Close graph actions" }).tap();
  expect(await place(page), "letting go of a long press opens nothing").toBe("/graph");
  await button("Graph settings").tap();
  const settings = page.getByRole("dialog", { name: "Graph settings" });
  await settings.getByRole("button", { name: "Forces" }).tap();
  const grip = await settings
    .locator(".fa-graph-grip") /* hook */
    .boundingBox();
  const gx = grip.x + 90 - box.x,
    gy = grip.y + 12 - box.y;
  await touch("touchStart", [gx, gy]);
  for (let i = 1; i <= 8; i++) await touch("touchMove", [gx, gy + i * 15]);
  await touch("touchEnd");
  await settings.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 844, height: 390 });
  await button("Graph settings").tap();
  await settings.waitFor();
  expect(
    await settings.evaluate((el) => el.getBoundingClientRect().height <= innerHeight && el.scrollWidth <= el.clientWidth + 1),
  ).toBeTruthy();
  await settings.getByRole("button", { name: "Close graph settings" }).tap();
  await page.setViewportSize({ width: 390, height: 844 });
  await button("Fit graph to view").tap();
  await run(150);
  const tapped = await hub();
  await page.touchscreen.tap(box.x + tapped.x, box.y + tapped.y);
  await page.getByRole("heading", { name: "Index" }).waitFor();
  await run(700);
  expect((await hub()).y, "it isn't left under the sheet").toBeLessThan((await ui.details().boundingBox()).y - box.y);
  await expect(canvas).toBeVisible();
});
