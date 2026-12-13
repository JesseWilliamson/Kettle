// Explorer drags over live editor and Canvas using native mouse events.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const url = pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href;

async function suite() {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1600, height: 960 } });
    const errors = [];
    p.setDefaultTimeout(4200);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(url);
    const notes = {
      "Main.md": "core text",
      "Sample.base": "views: []",
      "Plan.canvas": JSON.stringify({ nodes: [], edges: [] }),
      "Side.md": "side text",
      "Lower.md": "lower text",
      "Other.md": "other text",
    };
    await p.evaluate((files) => {
      localStorage.clear();
      localStorage.setItem("slate:notes", JSON.stringify(files));
      localStorage.setItem("slate:id", JSON.stringify("Main.md"));
    }, notes);
    await p.reload();
    const file = (k) => p.locator('.explorer .file[title="' + k + '"]');
    const main = p.locator(".note");
    const target = main.locator(".cm-line").first();
    async function drag(k, el, x = 0.5, y = 0.5) {
      const a = await file(k).boundingBox(),
        b = await el.boundingBox();
      assert(a && b);
      const px = b.x + b.width * x,
        py = b.y + b.height * y;
      await p.mouse.move(a.x + a.width * 0.44, a.y + a.height * 0.5);
      await p.mouse.down();
      await p.mouse.move(px, py, { steps: 15 });
      await p.mouse.move(px + 1, py);
      await p.mouse.up();
    }
    const stored = (k, expected) =>
      p.waitForFunction(
        ([k, v]) => JSON.parse(localStorage.getItem("slate:notes"))[k] === v,
        [k, expected],
      );
    await target.waitFor();
    await drag("Side.md", target);
    await stored("Main.md", "core text[[Side]]");
    await p.keyboard.press("Control+z");
    await stored("Main.md", "core text");
    console.log(
      "PASS live editor native drag onto first line, insertion, undo",
    );
    await file("Side.md").click({ modifiers: ["Alt"] });
    await file("Sample.base").click({ modifiers: ["Alt"] });
    await drag("Side.md", main.locator(".scroll"));
    await stored("Main.md", "core text[[Side]]\n![[Sample.base]]");
    await p.keyboard.press("Control+z");
    await stored("Main.md", "core text");
    console.log(
      "PASS Explorer multi-selection dropped onto blank editor space and undone atomically",
    );
    await file("Plan.canvas").click();
    const board = main.locator(".board");
    await board.waitFor();
    await file("Side.md").click({ modifiers: ["Alt"] });
    await file("Other.md").click({ modifiers: ["Alt"] });
    await drag("Side.md", board, 0.36, 0.16);
    await p.waitForFunction(
      () =>
        JSON.parse(
          JSON.parse(localStorage.getItem("slate:notes"))["Plan.canvas"],
        ).nodes.length === 2,
    );
    assert.equal(await p.locator(".dock-active").count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      "PASS multi-selection creates Canvas cards near the upper edge without docking",
    );
  } finally {
    await browser.close();
  }
}
suite().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
