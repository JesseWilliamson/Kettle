import { expect, go, graphLink, noOverflow, phoneSize, test } from "../support/app";
import { atRest } from "../support/graph";

test("on a phone the sidebar is a drawer and nothing scrolls sideways", async ({ open }) => {
  const { page, ui } = await open({ phone: true, clock: "flow" });
  await page.getByRole("heading", { name: "What are you curious about?" }).waitFor();
  await expect(ui.nav, "the sidebar waits in its drawer").toHaveCount(0);
  await noOverflow(page);
  await ui.openMenu.click();
  const drawer = ui.menu;
  await drawer.getByRole("link", { name: "Prime numbers" }).first().waitFor();
  await drawer.getByRole("button", { name: "Close menu" }).click();
  await drawer.waitFor({ state: "hidden" });
  await ui.message.fill("Why are there infinitely many primes?");
  await ui.send.tap();
  await ui.replies.getByText("Euclid proved").waitFor();
  await noOverflow(page);
  await ui.openMenu.click();
  await ui.menu.getByRole("link", { name: graphLink }).click();
  await ui.graph.waitFor();
  await ui.menu.waitFor({ state: "hidden" });
  await atRest(page, ui.graph);
  await noOverflow(page);
  await go(page, "/graph/n_InfPrimes001");
  const sheet = ui.details();
  await sheet.getByRole("heading", { name: "Infinitely many primes" }).waitFor();
  await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const box = await sheet.boundingBox();
  expect(
    Math.abs(box.y + box.height - phoneSize.height) < 2 && box.width >= phoneSize.width - 1,
    "details open as a bottom sheet",
  ).toBeTruthy();
  for (const [view, title] of [
    ["/library", "Library"],
    ["/settings/account", "Settings"],
    ["/settings/appearance", "Settings"],
  ]) {
    await go(page, view);
    await page.getByRole("heading", { level: 1, name: title }).waitFor();
    await noOverflow(page);
  }
});
