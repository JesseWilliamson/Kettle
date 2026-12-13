const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
(async () => {
  const b = await chromium.launch({
    executablePath: await (
      await import("@sparticuz/chromium")
    ).default.executablePath(),
    args: ["--no-sandbox"],
  });
  try {
    const errors = [];
    for (const mobile of [false, true]) {
      const p = await b.newPage({
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1440, height: 900 },
        isMobile: mobile,
        hasTouch: mobile,
      });
      p.setDefaultTimeout(6000);
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(
        pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href,
      );
      const click = (name) =>
        p.getByRole("button", { name, exact: true }).first().click();
      const shot = async (name) => {
        if (!process.env.CAPTURE) return;
        await p.waitForTimeout(350);
        await p.screenshot({ path: "Slate-1.6.0" + name + ".png" });
      };
      await p.locator(".inline-title").first().waitFor();
      assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
      if (mobile) {
        await shot("-Mobile");
        await p
          .locator(".phone-nav")
          .getByRole("button", { name: "More" })
          .tap();
        await p.getByText("Quick actions", { exact: true }).waitFor();
        await shot("-Actions");
        continue;
      }
      await p.locator(".map-controls").first().waitFor();
      await p.waitForTimeout(1700);
      await shot("");
      await click("Find or create a note");
      await p.locator(".prompt-input").waitFor();
      await p.keyboard.press("Escape");
      await click("Commands");
      await p.locator(".prompt-input").waitFor();
      await shot("-Commands");
      await p.keyboard.press("Escape");
      await click("Settings");
      await p.locator(".prefs-body").waitFor();
      await shot("-Settings");
      await p.keyboard.press("Escape");
      await click("Use light theme");
      await p.locator("body.theme-light").waitFor();
      await shot("-Light");
      await click("Use dark theme");
      await click("Bookmark this note");
      await click("Remove note bookmark");
      await click("Zoom in graph");
      await click("Fit graph");
      await click("Close graph");
      await p.locator(".map-controls").waitFor({ state: "hidden" });
      await click("Open graph view");
      await p.locator(".map-controls").first().waitFor();
      await p.keyboard.press("Control+t");
      await p.locator(".studio-empty").waitFor();
      await shot("-New");
    }
    assert.deepEqual(errors, []);
    console.log(
      "PASS workspace navigation, commands, settings, theme, bookmark, graph controls, new tab and mobile dock",
    );
  } finally {
    await b.close();
  }
})();
