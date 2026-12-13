const { chromium } = require("playwright-core");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    for (const dpr of [1, 1.5, 3]) {
      const p = await browser.newPage({
        viewport: { width: 1440, height: 960 },
        deviceScaleFactor: dpr,
        reducedMotion: "reduce",
      });
      p.setDefaultTimeout(6000);
      await p.goto(
        pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href,
      );
      for (const name of ["Settings", "AI companion"])
        await p.getByRole("button", { name, exact: true }).first().click();
      const canvas = p.locator(".blob-preview canvas");
      await canvas.scrollIntoViewIfNeeded();
      await p.waitForFunction(() => {
        const c = document.querySelector(".blob-preview canvas");
        return (
          c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1)
            .data[3] === 255
        );
      });
      const stats = await canvas.evaluate(require("./companion-fills.cjs"));
      if (process.env.CAPTURE)
        await canvas.screenshot({ path: "/tmp/aa171-" + dpr + ".png" });
      console.log(dpr, stats);
      assert.equal(stats.width, Math.round(stats.css * dpr));
      assert.equal(stats.body, "16,133,251");
      assert.equal(stats.eye, "244,245,247");
      assert.ok(stats.count > stats.width ** 2 * 0.3);
      assert.ok(
        stats.alphas >= 12 && stats.rim > stats.width,
        "Smooth silhouette",
      );
      assert.ok(stats.blends >= 10, "Smooth eye outlines");
      await p.close();
    }
  } finally {
    await browser.close();
  }
})();
