// Chromium touch emulation. Use a local build, with one temporary profile per size.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const url = pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href;
const sizes = [
  [320, 568, true],
  [390, 844, true],
  [430, 932, true],
  [844, 390, true],
  [768, 1024, false],
];

async function exercise(browser, width, height, phone) {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  const p = await context.newPage();
  p.setDefaultTimeout(5000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const nav = p.locator(".phone-nav");
  const editor = p.locator(".note .cm-content").first();
  const dialog = p.getByRole("dialog");
  const button = (name, root = p) =>
    root.getByRole("button", { name, exact: true }).first();
  const tapNav = (name) => button(name, nav).tap();
  const file = (name) => p.locator('.left .tree .file[title="' + name + '"]');

  // Check hit testing before Playwright can auto-scroll a clipped target.
  async function reachable(locator, minimum = 0) {
    await locator.waitFor();
    const target = await locator.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const center = document.elementFromPoint(
        r.x + r.width / 2,
        r.y + r.height / 2,
      );
      return {
        inBounds:
          r.left >= -1 &&
          r.right <= innerWidth + 1 &&
          r.top >= -1 &&
          r.bottom <= innerHeight + 1,
        hit: el.contains(center),
        shortest: Math.min(r.width, r.height),
        bounds: [r.x, r.y, r.width, r.height].map(Math.round),
      };
    });
    assert(
      target.inBounds && target.hit && target.shortest >= minimum,
      locator.toString() + " " + JSON.stringify(target),
    );
  }

  async function checkLayout(isPhone) {
    await nav.waitFor({ state: isPhone ? "visible" : "hidden" });
    const { width: w, height: h } = p.viewportSize();
    const dimensions = await p.evaluate(() => [
      innerWidth,
      innerHeight,
      document.documentElement.scrollWidth,
      document.documentElement.scrollHeight,
    ]);
    assert.deepEqual(
      dimensions,
      [w, h, w, h],
      "Page overflow or incorrect viewport scaling",
    );
    if (isPhone) {
      for (const name of ["Notes", "Search", "New note", "Graph", "More"]) {
        await reachable(button(name, nav), 40);
      }
    }
  }

  try {
    await p.goto(url);
    await p.evaluate(() => {
      localStorage.clear();
      localStorage.setItem(
        "slate:notes",
        JSON.stringify({
          "Start.md": "Study of colour\n\n[[Paper]]\n\n- [ ] Practice",
          "Paper.md": "Ink and pigment",
        }),
      );
      localStorage.setItem("slate:id", JSON.stringify("Start.md"));
    });
    await p.reload();
    await editor.waitFor();
    await checkLayout(phone);
    if (phone) await tapNav("Notes");
    await file("Paper.md").tap();
    await editor.getByText("Ink and pigment").waitFor();
    if (phone) await tapNav("Search");
    else await button("Search").tap();
    await p.locator(".query input").first().fill("colour");
    await file("Paper.md").waitFor({ state: "hidden" });
    await file("Start.md").tap();
    await editor.getByText("Study of colour").waitFor();
    await button("Reading view").tap();
    await p.locator(".note [data-note]").first().tap();
    await p.locator(".note").getByText("Ink and pigment").first().waitFor();
    if (await button("Editing view").isVisible())
      await button("Editing view").tap();
    await editor.waitFor();
    if (phone) {
      await tapNav("Graph");
      await p
        .locator('canvas[aria-label="Knowledge graph"][data-nodes="2"]')
        .waitFor();
      await tapNav("Graph");
      await editor.waitFor();
      await tapNav("More");
      await button("Settings").tap();
      await dialog.locator(".prefs-body").waitFor();
      await reachable(dialog.locator(".close"));
      await dialog.locator(".close").tap();
      await dialog.waitFor({ state: "hidden" });
      await tapNav("New note");
      await dialog.getByPlaceholder("Name or folder/name").fill("Fresh");
      await button("Create", dialog).tap();
      await dialog.waitFor({ state: "hidden" });
      await editor.tap();
      await p.keyboard.insertText("Fresh text");
      await button("Dismiss keyboard").tap();
      await p.setViewportSize({ width: 1280, height: 800 });
      await checkLayout(false);
      await editor.getByText("Fresh text").waitFor();
      await p.setViewportSize({ width, height });
      await checkLayout(true);
      await p.waitForFunction(
        () =>
          JSON.parse(localStorage.getItem("slate:notes"))["Fresh.md"] ===
          "Fresh text",
      );
      await p.reload();
      await editor.getByText("Fresh text").waitFor();
    }
    assert.deepEqual(errors, []);
  } catch (e) {
    if (process.env.SLATE_MOBILE_SHOTS)
      await p.screenshot({
        path: resolve(process.env.SLATE_MOBILE_SHOTS, width + ".png"),
      });
    throw e;
  } finally {
    await context.close();
  }
}

async function suite() {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    for (const [width, height, phone] of sizes) {
      const label = width + "×" + height;
      try {
        await exercise(browser, width, height, phone);
        console.log("PASS touch", label);
      } catch (e) {
        process.exitCode = 1;
        console.error("FAIL touch", label, e.stack);
      }
    }
  } finally {
    await browser.close();
  }
}
suite().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
