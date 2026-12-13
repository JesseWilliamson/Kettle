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
    if (!(await p.locator(".right > .divider").count()))
      await click("Toggle right sidebar");
    for (const side of ["left", "right"]) {
      const handle = p.locator("." + side + " > .divider");
      const rect = await handle.boundingBox();
      const state = () =>
        handle.evaluate((el) => {
          const s = getComputedStyle(el, "::before");
          return [s.width, s.opacity, s.transitionDuration, s.transitionDelay];
        });
      assert.equal(rect.width, 6);
      await p.mouse.move(rect.x + 3, 150);
      const hover = await state();
      assert.equal(hover[0], "1px");
      assert.equal(hover[3], "0.09s");
      await p.waitForTimeout(320);
      assert.equal((await state())[1], "0.85");
      await p.mouse.down();
      await p.mouse.move(side === "left" ? 580 : 1320, 210);
      await p.waitForTimeout(130);
      assert.equal((await state())[1], "1");
      await p.mouse.move(side === "left" ? 340 : 1100, 210);
      await p.mouse.up();
      await p.mouse.move(700, 200);
      await p.waitForTimeout(250);
      assert.equal((await state())[1], "0");
      assert(
        Math.abs(
          (await handle.boundingBox()).x - (side === "left" ? 337 : 1097),
        ) < 3,
      );
    }
    await p.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(
      await p
        .locator(".left > .divider")
        .evaluate((el) => getComputedStyle(el, "::before").transitionDuration),
      "0s",
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS thin dividers, hover timing, captured drag, release and reduced motion",
    );
  } finally {
    await b.close();
  }
})();
