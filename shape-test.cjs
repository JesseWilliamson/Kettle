const { chromium } = require("playwright-core");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
const assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch({
    executablePath: await (
      await import("@sparticuz/chromium")
    ).default.executablePath(),
    args: ["--no-sandbox"],
  });
  try {
    for (const mobile of [false, true]) {
      const p = await b.newPage({
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1440, height: 900 },
        reducedMotion: "reduce",
        isMobile: mobile,
        hasTouch: mobile,
      });
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      p.setDefaultTimeout(5500);
      const click = (name) =>
        p.getByRole("button", { name, exact: true }).first().click();
      await p.goto(
        pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href,
      );
      if (mobile) {
        await click("AI chat");
        await click("Chat settings");
        await p.getByText("Customise blob", { exact: true }).tap();
      } else {
        await click("Settings");
        await click("AI companion");
      }
      const shapes = p.locator(".face-set button");
      assert.equal(await shapes.count(), 18);
      const selected = async () =>
        await p
          .locator(
            '.face-set [aria-pressed="true"], .companion-colours [aria-pressed="true"]',
          )
          .evaluateAll((nodes) =>
            nodes.map((e) => e.getAttribute("aria-label")),
          );
      assert.deepEqual(await selected(), ["Circle character", "Azure colour"]);
      const input = p.getByLabel("Companion name");
      await input.fill("Dot");
      for (let i = 0; i < 5; i++) {
        const [oldShape, oldColour] = await selected();
        await click("Randomise");
        const [nextShape, nextColour] = await selected();
        assert.notEqual(nextShape, oldShape);
        assert.notEqual(nextColour, oldColour);
      }
      for (let i = 0; i < 18; i++) {
        await shapes.nth(i).click();
        await p.evaluate(
          () =>
            new Promise((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => requestAnimationFrame(resolve)),
              ),
            ),
        );
        const stats = await p
          .locator(".blob-preview canvas")
          .evaluate(require("./companion-fills.cjs"));
        assert.ok(
          stats.eyes > 80 && stats.count > stats.eyes,
          JSON.stringify(stats),
        );
      }
      await click("Circle character");
      assert.equal(await input.inputValue(), "Dot");
      assert.deepEqual(errors, []);
      console.log(
        "PASS",
        mobile ? "mobile" : "desktop",
        "18 unlit shapes, randomised shape and palette, saved names",
      );
      await p.close();
    }
  } finally {
    await b.close();
  }
})();
