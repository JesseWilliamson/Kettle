// Run against a built release using node trace-once-test.cjs [index.html].
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");

(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage({
      viewport: { width: 1600, height: 950 },
      reducedMotion: "no-preference",
    });
    p.setDefaultTimeout(5000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.addInitScript(() => {
      localStorage.setItem(
        "slate:notes",
        JSON.stringify({
          "A.md": "See [[B]] and [[C]].",
          "B.md": "See [[D]].",
          "C.md": "Related.",
          "D.md": "Further reading.",
        }),
      );
      localStorage.setItem("slate:id", JSON.stringify("A.md"));
      localStorage.setItem(
        "slate:dock:demo",
        JSON.stringify({
          id: "root",
          axis: "x",
          ratio: 0.5,
          first: { id: "main" },
          second: { id: "right", tabs: [":graph", "C.md"], active: ":graph" },
        }),
      );
      window.samples = { events: 0, full: [], mini: [] };
      let start = 0;
      window.addEventListener("slate:trace", () => {
        window.samples.events++;
        start = performance.now();
      });
      // Capture actual canvas paint opacity. The root is the first lit node
      // on each frame. The other nodes should be steady once the sweep arrives.
      const proto = CanvasRenderingContext2D.prototype;
      const original = proto.fill;
      let frame = 0;
      const tick = () => {
        frame++;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      proto.fill = function (...args) {
        if (this.canvas.dataset.tracing && this.fillStyle === "#ff3097") {
          const stream = this.canvas.closest(".mini-graph")
            ? window.samples.mini
            : window.samples.full;
          if (stream.at(-1)?.frame !== frame)
            stream.push({
              frame,
              ms: performance.now() - start,
              opacity: this.globalAlpha,
              lowest: this.globalAlpha,
              n: 0,
            });
          const row = stream.at(-1);
          row.n++;
          row.lowest = Math.min(row.lowest, this.globalAlpha);
        }
        return original.apply(this, args);
      };
    });
    await p.goto(
      pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href,
    );
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    await click("Settings");
    await click("AI companion");
    const name = p.getByLabel("Companion name");
    await name.fill("Nova");
    await click("Rose colour");
    await click("Cloud character");
    assert.equal(await name.inputValue(), "");
    await click("Circle character");
    assert.equal(await name.inputValue(), "Nova");
    await p.keyboard.press("Escape");
    await p.reload();
    await click("AI chat");
    await p.getByLabel("Message Nova").waitFor();

    await click("Find connections");
    await p.locator(".graph[data-graph-type=global] canvas[data-tracing=true]").waitFor();
    await p.locator(".mini-graph canvas[data-tracing=true]").waitFor();
    await p.waitForTimeout(420);
    await p.setViewportSize({ width: 1470, height: 900 });
    await p
      .locator("canvas[data-tracing=true]")
      .first()
      .waitFor({ state: "detached", timeout: 3150 });
    await p.locator('.dock-tab[data-key="C.md"]').click();
    await p.locator('.dock-tab[data-key=":graph"]').click();
    await p.locator(".graph[data-graph-type=global] canvas").waitFor();
    await p.setViewportSize({ width: 1600, height: 950 });
    await p.waitForTimeout(1450);
    const samples = await p.evaluate(() => window.samples);
    assert.equal(samples.events, 1, "resize or tab change retriggered trace");
    for (const name of ["full", "mini"]) {
      const frames = samples[name];
      const middle = frames.filter((f) => f.ms >= 1100 && f.ms < 1650);
      assert(
        middle.length && middle.every((f) => f.n >= 3 && f.lowest > 0.99),
        name + " has flickering highlights",
      );
      let peak = 0,
        falling = false;
      for (const f of frames) {
        if (f.opacity < peak - 0.001) falling = true;
        if (falling)
          assert(f.opacity <= peak + 0.001, name + " started a second pass");
        peak = f.opacity;
      }
      assert(
        falling && frames.at(-1).ms <= 2510 && peak < 0.5,
        name + " failed to fade within one pass",
      );
      console.log(
        "PASS",
        name,
        frames.length,
        "lit frames, one steady sweep, resize and tab switch",
      );
    }
    assert.equal(await p.locator("canvas[data-tracing=true]").count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})();
