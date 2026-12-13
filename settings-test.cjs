const { chromium } = require("playwright-core");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch({
    executablePath: await (
      await import("@sparticuz/chromium")
    ).default.executablePath(),
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 840 },
    });
    page.setDefaultTimeout(5000);
    await page.goto(
      pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href,
    );
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).first().click();
    await click("Settings");
    await page.locator(".prefs-body").waitFor();
    await page.keyboard.press("Control+f");
    await page.keyboard.type("vim");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.getByRole("combobox", { name: "Editor keybindings" }).waitFor();
    await click("Clear search");
    await click("Files & links");
    await page
      .getByText("Open folder as vault", { exact: true })
      .first()
      .waitFor();
    await click("Daily notes");
    await page.getByLabel("Daily notes folder").fill("Journal");
    await click("Hotkeys");
    await page.locator(".hk-panel").waitFor();
    await click("Core plugins");
    await page.locator(".plugin-item").first().waitFor();
    await page.setViewportSize({ width: 390, height: 810 });
    await page.locator(".prefs-body header button").click();
    await click("Appearance");
    await page.getByRole("combobox", { name: "Theme", exact: true }).waitFor();
    assert.equal(await page.locator(".prefs-nav").isVisible(), false);
    await page.locator(".dialog.Settings .close").click();
    await page.locator(".dialog.Settings").waitFor({ state: "hidden" });
    console.log(
      "PASS settings search, keyboard navigation, category views and phone layout",
    );
  } finally {
    await browser.close();
  }
})();
