const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1210, height: 860 } });
    p.setDefaultTimeout(4500);
    const errors = [];
    p.on("pageerror", (err) => errors.push(err.message));
    const key = (k) => p.keyboard.press(k);
    const button = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    const dlg = p.getByRole("dialog");
    async function show() {
      await key("Control+p");
      const field = dlg.locator("input").first();
      await field.fill("Hotkeys");
      await field.press("Enter");
      await p.getByLabel("Search hotkeys").waitFor();
    }
    async function hide() {
      await key("Escape");
      await dlg.waitFor({ state: "hidden" });
    }
    const checkDialog = async (title) => {
      await dlg.getByRole("heading", { name: title, exact: true }).waitFor();
      await hide();
    };
    const add = () => button("Add shortcut for Create new canvas");
    await p.goto(
      pathToFileURL(path.join(process.env.HOTKEY_DIST || "dist", "index.html"))
        .href,
    );
    await p.waitForSelector("main");
    await show();
    const filter = dlg.getByRole("combobox", { name: "Filter hotkeys" });
    await filter.click();
    await p.getByRole("option", { name: "Unassigned", exact: true }).click();
    assert.equal(await filter.innerText(), "Unassigned");
    await filter.click();
    await key("Escape");
    assert.equal(await dlg.isVisible(), true);
    await filter.click();
    await key("Home");
    await p.waitForFunction(() => document.activeElement?.textContent?.trim() === "All commands");
    await key("Enter");
    assert.equal(await filter.innerText(), "All commands");
    await p.getByLabel("Search hotkeys").fill("canvas");
    await add();
    await key("x");
    await p.locator(".hk-warning").waitFor();
    await key("Escape");
    assert.equal(await p.locator(".hk-list").count(), 1);
    await add();
    await key("Control+Alt+8");
    await p
      .getByRole("button", { name: "Remove Ctrl Alt 8 from Create new canvas" })
      .waitFor();
    await hide();
    await key("Control+Alt+8");
    await checkDialog("New canvas");
    await p.reload();
    await p.waitForSelector("main");
    await key("Control+Alt+8");
    await checkDialog("New canvas");
    await show();
    await button("Change Ctrl Alt 8 for Create new canvas");
    await key("Control+n");
    assert.match(await p.locator(".hk-status").innerText(), /Create new note/);
    await button("Reassign");
    await hide();
    await key("Control+n");
    await checkDialog("New canvas");
    await show();
    await button("Remove Ctrl N from Create new canvas");
    await hide();
    await key("Control+n");
    await p.waitForTimeout(100);
    assert.equal(await dlg.count(), 0);
    await show();
    await button("Reset all");
    await button("Restore all defaults");
    await hide();
    await key("Control+n");
    await checkDialog("New note");
    await p.evaluate(() =>
      localStorage.setItem("slate:hotkeys:v1", "{bad data"),
    );
    await p.reload();
    await p.waitForSelector("main");
    await key("Control+n");
    await checkDialog("New note");
    assert.deepEqual(errors, []);
    console.log(
      "PASS hotkey recording, cancellation, validation, persistence, reassigning conflicts, disabling defaults, reset and malformed storage",
    );
  } finally {
    await browser.close();
  }
})();
