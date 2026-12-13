const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { join } = require("node:path");

(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 720 },
    });
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(
      pathToFileURL(join(process.env.PROMPT_DIST || "dist", "index.html")).href,
    );
    await page.waitForSelector("main");
    const key = (k) => page.keyboard.press(k);
    const dialog = page.getByRole("dialog", { name: "Commands", exact: true });
    const input = dialog.getByRole("combobox");
    const selected = () => dialog.locator(".active").getAttribute("id");
    await key("Control+p");
    await input.waitFor();
    assert.equal(
      await input.getAttribute("placeholder"),
      "Select a command...",
    );
    const rows = await dialog.getByRole("option").count();
    assert(rows > 10);
    await dialog
      .locator("#opt2")
      .dispatchEvent("mousemove", { movementX: 0, movementY: 0 });
    assert.equal(await selected(), "opt0");
    await dialog
      .locator("#opt2")
      .dispatchEvent("mousemove", { movementX: 3, movementY: 1 });
    assert.equal(await selected(), "opt2");
    await key("Home");
    await key("ArrowUp");
    assert.equal(await selected(), "opt" + (rows - 1));
    await key("Control+n");
    assert.equal(await selected(), "opt0");
    await key("PageDown");
    assert.notEqual(await selected(), "opt0");
    await key("Home");
    assert.equal(await selected(), "opt0");
    await key("End");
    assert.equal(await selected(), "opt" + (rows - 1));
    await key("Control+p");
    assert.equal(await selected(), "opt" + (rows - 2));
    await input.fill("zzzzzzzzzzz");
    await dialog.getByText("No commands found.").waitFor();
    await dialog.getByRole("button", { name: "Clear search" }).click();
    assert.equal(await input.inputValue(), "");
    assert.equal(await selected(), "opt0");
    await input.fill("Toggle left sidebar");
    await key("Enter");
    await dialog.waitFor({ state: "hidden" });
    await key("Control+p");
    assert.equal(
      await dialog.locator(".active .suggestion-title").innerText(),
      "Toggle left sidebar",
    );
    await key("Escape");
    await dialog.waitFor({ state: "hidden" });
    await key("Control+o");
    const quick = page.getByRole("dialog", { name: "Open note", exact: true });
    await quick.getByRole("combobox").fill("Notes/Designing");
    await quick
      .locator(".active")
      .getByText("Notes", { exact: true })
      .waitFor();
    await key("Escape");
    await quick.waitFor({ state: "hidden" });
    assert.deepEqual(errors, []);
    console.log("Prompt navigation, search, history and quick switcher passed");
  } finally {
    await browser.close();
  }
})();
