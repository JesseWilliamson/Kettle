const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
const { resolve } = require("node:path"),
  { pathToFileURL } = require("node:url");
(async () => {
  const b = await chromium.launch({
    executablePath: await (
      await import("@sparticuz/chromium")
    ).default.executablePath(),
    args: ["--no-sandbox"],
  });
  try {
    const p = await b.newPage({
      viewport: { width: 1440, height: 960 },
      reducedMotion: "no-preference",
    });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(5000);
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    await p.goto(pathToFileURL(resolve("dist/index.html")).href);
    await p.locator(".page-nav").waitFor();
    await p.setViewportSize({ width: 1440, height: 1282 });
    await click("AI chat");
    await p.locator(".right .slate-chat").waitFor();
    await p.waitForTimeout(400);
    await p.evaluate(() => {
      const key = Object.keys(localStorage).find((k) =>
        k.includes("slate:sidebars:"),
      );
      const layout = JSON.parse(localStorage.getItem(key));
      layout.right[0].weight = 0.665;
      layout.left[0].weight = 0.33;
      localStorage.setItem(key, JSON.stringify(layout));
    });
    await p.reload();
    if (!(await p.locator(".right .slate-chat").count()))
      await click("AI chat");
    await p.locator(".right .sc-bottom").waitFor();
    for (const height of [1282, 720, 990]) {
      await p.setViewportSize({ width: 1440, height });
      for (const side of ["left", "right"]) {
        const gap = await p
          .locator("." + side + " .side-stack")
          .evaluate(
            (el) =>
              el.getBoundingClientRect().bottom -
              el.lastElementChild.getBoundingClientRect().bottom,
          );
        assert(Math.abs(gap) < 1, side + " sidebar gap " + gap);
      }
      const box = await p.locator(".right .sc-bottom").boundingBox();
      assert(Math.abs(box.y + box.height - height) < 1);
    }
    console.log(
      "PASS restored split weights fill both sidebars and chat composer reaches bottom",
    );
  } finally {
    await b.close();
  }
})();
