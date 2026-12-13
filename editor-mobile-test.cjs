// Run after npm run build. No folders or microphone permissions required.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const url = pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href;
async function check(browser, width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage(),
    errors = [];
  page.setDefaultTimeout(3600);
  page.on("pageerror", (error) => errors.push(String(error)));
  const doc = page.locator(".note .cm-content").first(),
    toolbar = page.locator(".editor-touchbar");
  const button = (name) => toolbar.getByRole("button", { name, exact: true });
  const tap = async (name) => {
    await button(name).tap();
  };
  const stored = (text) =>
    page.waitForFunction(
      (value) =>
        JSON.parse(localStorage.getItem("slate:notes"))["Proof.md"] === value,
      text,
    );
  try {
    await page.goto(url);
    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem("slate:id", JSON.stringify("Proof.md"));
      localStorage.setItem(
        "slate:notes",
        JSON.stringify({
          "Proof.md": "Field notes",
          "Library/Home.md": "Home contents",
        }),
      );
    });
    await page.reload();
    await doc.waitFor();
    await doc.tap({ position: { x: 55, y: 10 } });
    await toolbar.waitFor();
    const bar = await toolbar.boundingBox();
    assert(Math.abs(bar.y + bar.height - height) < 1);
    for (const name of [
      "Undo",
      "Heading",
      "Bold",
      "Italic",
      "Link",
      "Task list",
      "More formatting",
      "Dismiss keyboard",
    ]) {
      const rect = await button(name).boundingBox();
      assert(
        rect.width >= 39 &&
          rect.height >= 43 &&
          rect.x >= 0 &&
          rect.x + rect.width <= width + 0.1,
        name + " " + JSON.stringify(rect),
      );
    }
    await tap("More formatting");
    await tap("Selection controls");
    await tap("Select line");
    await tap("Bold");
    await stored("**Field notes**");
    await tap("Bold");
    await stored("Field notes");
    await tap("Heading");
    await tap("Heading 2");
    await stored("## Field notes");
    await tap("Undo");
    await stored("Field notes");
    await tap("More formatting");
    await tap("Redo");
    await stored("## Field notes");
    await tap("Undo");
    await stored("Field notes");
    await tap("More formatting");
    await tap("Selection controls");
    await tap("Select line");
    await tap("Link");
    const input = toolbar.getByLabel("Note name or URL");
    await input.fill("Home");
    await toolbar.locator(".touch-link-list button").first().tap();
    await stored("[[Home|Field notes]]");
    await page.keyboard.insertText(" here");
    await stored("[[Home|Field notes]] here");
    await tap("Task list");
    await stored("- [ ] [[Home|Field notes]] here");
    await tap("Task list");
    await stored("[[Home|Field notes]] here");
    await tap("Link");
    await input.fill("https://example.org");
    await tap("Insert link");
    await stored("[[Home|Field notes]] here[Link](https://example.org)");
    await page.keyboard.insertText("Visit");
    await stored("[[Home|Field notes]] here[Visit](https://example.org)");
    if (width === 390) {
      await page.keyboard.press("Control+End");
      await page.keyboard.insertText("\nTest".repeat(60));
      await page.setViewportSize({ width, height: 308 });
      await page.waitForFunction(() => {
        const caret = document.getSelection()?.rangeCount
          ? document.getSelection().getRangeAt(0).getBoundingClientRect()
          : null;
        const tools = document
          .querySelector(".editor-touchbar")
          ?.getBoundingClientRect();
        const scroll = document
          .querySelector(".note .scroll")
          ?.getBoundingClientRect();
        return (
          caret &&
          tools &&
          scroll &&
          Math.abs(tools.bottom - innerHeight) < 1 &&
          caret.top >= scroll.top &&
          caret.bottom < tools.top
        );
      });
      await tap("Undo");
      await stored("[[Home|Field notes]] here[Visit](https://example.org)");
      await page.setViewportSize({ width, height });
    }
    await tap("Dismiss keyboard");
    await toolbar.waitFor({ state: "hidden" });
    await page.reload();
    await doc.waitFor();
    await stored("[[Home|Field notes]] here[Visit](https://example.org)");
    assert.deepEqual(errors, []);
    console.log(
      "PASS touch controls, line selection, bold, heading, undo/redo, note and URL links, tasks and reload at " +
        width +
        "×" +
        height,
    );
  } catch (e) {
    console.error(errors);
    await page.screenshot({ path: "/tmp/ed-touch-failure.png" });
    console.error(
      "Current document",
      await page.evaluate(
        () => JSON.parse(localStorage.getItem("slate:notes"))["Proof.md"],
      ),
    );
    throw e;
  } finally {
    await context.close();
  }
}
// Simulate the hosted build without sending a request to a server.
async function emptyVault(browser) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const html = require("node:fs")
    .readFileSync(new URL(url), "utf8")
    .replace("<head>", '<head><meta name="slate-site" content="1">');
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(5000);
  try {
    await page.route("**/*", (route) =>
      route.request().resourceType() === "document"
        ? route.fulfill({ body: html, contentType: "text/html" })
        : route.abort(),
    );
    await page.goto("https://mobile.example.test/");
    await page
      .locator(".empty")
      .getByText("Create new note", { exact: true })
      .waitFor();
    const nav = page.locator(".phone-nav");
    for (const [width, height, phone] of [
      [390, 844, true],
      [844, 390, true],
      [768, 1024, false],
      [320, 568, true],
    ]) {
      await page.setViewportSize({ width, height });
      await nav.waitFor({ state: phone ? "visible" : "hidden" });
      if (!phone) continue;
      await page.waitForFunction(() => {
        const actions = Array.from(document.querySelectorAll(".note .empty a"));
        const bounds = document
          .querySelector(".phone-nav")
          .getBoundingClientRect();
        return (
          Math.abs(bounds.bottom - innerHeight) < 1 &&
          actions.length > 0 &&
          actions.every((el) => {
            const r = el.getBoundingClientRect();
            return (
              r.top >= 0 &&
              r.bottom <= bounds.top &&
              r.height >= 40 &&
              el.contains(
                document.elementFromPoint(
                  r.left + r.width / 2,
                  r.top + r.height / 2,
                ),
              )
            );
          })
        );
      });
    }
    await nav.getByRole("button", { name: "More" }).tap();
    const sheet = page.locator(".phone-sheet");
    for (const name of [
      "Install app",
      "Encrypted sync",
      "Open tabs",
      "Settings",
    ])
      await sheet.getByRole("button", { name, exact: true }).waitFor();
    await sheet
      .getByRole("button", { name: "Encrypted sync", exact: true })
      .tap();
    await page.getByRole("dialog", { name: "Encrypted sync" }).waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "PASS simulated hosted empty vault, rotation, tablet switch, quick actions and sync dialog",
    );
  } finally {
    await page.close();
  }
}
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    for (const [w, h] of [
      [390, 844],
      [320, 355],
      [844, 390],
    ])
      await check(browser, w, h);
    await emptyVault(browser);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
