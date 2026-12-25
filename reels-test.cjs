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
    await p.goto(
      pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href,
    );
    await p.locator(".page-nav").waitFor();
    if (process.env.CAPTURE)
      await p.screenshot({ path: "Fillament-1.6.6-Workspace.png" });
    await click("Switch vault");
    await p.getByRole("menuitem", { name: "Open folder as vault" }).waitFor();
    await p.keyboard.press("Escape");
    await click("Write new note");
    await p.keyboard.press("Escape");
    await click("Find or create a note");
    await p.keyboard.press("Escape");
    await click("Settings");
    await click("AI companion");
    const name = p.getByLabel("Companion name");
    await name.fill("Dot");
    const palette = () =>
      p.locator(".face-set canvas").evaluateAll((nodes) =>
        nodes.map((c) => {
          const data = c
            .getContext("2d")
            .getImageData(0, 0, c.width, c.height).data;
          for (let i = 0; i < data.length; i += 4)
            if (data[i + 3] === 255) return data.slice(i, i + 3).join(",");
        }),
      );
    const base = await palette();
    const row = await p.locator(".face-set").boundingBox();
    const clip = { x: row.x - 15, y: row.y - 232, width: 470, height: 540 };
    if (process.env.CAPTURE) {
      const start = Date.now();
      let i = 0,
        clicked = false;
      while (Date.now() - start < 3100) {
        if (!clicked && Date.now() - start > 540) {
          clicked = true;
          await click("Randomise");
        }
        await p.screenshot({
          clip,
          path: "/tmp/reels166/" + String(i++).padStart(4, "0") + ".jpg",
          quality: 96,
        });
      }
      console.log((i * 1000) / (Date.now() - start));
      await click("Undo");
    }
    await click("Randomise");
    await p.locator(".bot-reels").waitFor();
    assert.equal(await p.locator(".bot-slot").count(), 3);
    assert.ok(
      await p
        .locator(".bot-strip")
        .evaluateAll((strips) =>
          strips.every(
            (strip) =>
              Math.abs(
                strip.offsetHeight - strip.firstElementChild.offsetHeight,
              ) <= 1,
          ),
        ),
      "Each reel must advance one symbol per step",
    );
    await p.locator(".bot-reels").waitFor({ state: "detached" });
    const spun = await palette();
    assert.equal(new Set(spun).size, 18);
    assert.ok(base.every((c, i) => c !== spun[i]));
    await click("Undo");
    assert.deepEqual(await palette(), base);
    await click("Randomise");
    await p.locator(".bot-reels").waitFor({ state: "detached" });
    await click("Reset all");
    assert.deepEqual(await palette(), base);
    assert.equal(await name.inputValue(), "Dot");
    assert.deepEqual(errors, []);
    console.log(
      "PASS header actions, 3 reels, 18 unique colours, undo, reset and names",
    );
  } finally {
    await b.close();
  }
})();
