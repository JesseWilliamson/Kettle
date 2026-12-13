const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

async function suite() {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    p.setDefaultTimeout(5000);
    const errors = [];
    p.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message.slice(0, 100));
    });
    await p.addInitScript(() => {
      localStorage.setItem(
        "slate:notes",
        JSON.stringify({
          "Hub.md": "[[A]] [[B]]",
          "A.md": "[[C]]",
          "B.md": "body",
          "C.md": "body",
        }),
      );
      localStorage.setItem("slate:id", JSON.stringify("Hub.md"));
      // Observe actual drawing while exercising real browser pointer events.
      const proto = CanvasRenderingContext2D.prototype;
      for (const method of [
        "clearRect",
        "arc",
        "fillText",
        "drawImage",
        "stroke",
      ]) {
        const orig = proto[method];
        proto[method] = function (...args) {
          const el = this.canvas;
          if (method === "fillText") {
            el.label = args[0];
            el.labelFont = this.font;
          }
          if (el.getAttribute("aria-label") === "Knowledge graph") {
            if (method === "clearRect")
              el.trace = { dots: [], lines: [], labels: [] };
            const alpha = this.globalAlpha;
            if (method === "arc")
              el.trace.dots.push({
                x: args[0],
                y: args[1],
                r: args[2],
                alpha,
                color: this.fillStyle,
              });
            if (method === "stroke" && args.length)
              el.trace.lines.push({ alpha, color: this.strokeStyle });
            if (method === "drawImage") {
              const [image, x, y, w] = args;
              el.trace.labels.push({
                name: image.label,
                x: x + w / 2,
                y,
                alpha,
                scale: (w / image.width) * 2,
                font: image.labelFont,
              });
            }
          }
          return orig.apply(this, args);
        };
      }
    });
    await p.goto(
      pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href,
    );
    const graph = p.locator('canvas[data-nodes="4"][data-links="3"]').first();
    await graph.waitFor();
    await graph.evaluate((el) => {
      el.style.setProperty("--graph-node-highlight", "#0099ff");
      el.style.setProperty("--graph-line-highlight", "#ff3481");
      window.dispatchEvent(new Event("slate:theme"));
    });
    const trace = () => graph.evaluate((el) => el.trace);
    const box = await graph.boundingBox();
    await p.waitForTimeout(1200);
    const initial = await trace();
    function locate(frame, name) {
      const label = frame.labels.find((l) => l.name === name);
      assert.ok(label, name);
      return frame.dots.find(
        (d) => Math.abs(d.x - label.x) < 0.1 && d.y < label.y,
      );
    }
    const hub = locate(initial, "Hub");
    assert.equal(hub.r, 8, "Fresh graph starts at 1x");
    const moveTo = (d) => p.mouse.move(box.x + d.x, box.y + d.y);
    await moveTo(hub);
    await p.waitForTimeout(1250);
    const hovered = await trace();
    assert.equal(hovered.dots.length, 5);
    assert.equal(hovered.dots.filter((d) => d.alpha < 0.22).length, 1);
    assert.ok(
      hovered.lines.some((l) => l.alpha === 1 && l.color === "#ff3481"),
    );
    assert.ok(hovered.lines.some((l) => l.alpha < 0.22));
    const selected = locate(hovered, "Hub");
    assert.equal(selected.color, "#0099ff");
    const label = hovered.labels.find((l) => l.name === "Hub");
    assert.ok(
      Math.abs(label.y - selected.y - selected.r - 5 * label.scale - 15) < 0.1,
    );
    assert.match(label.font, /16px/);
    await p.mouse.move(box.x + 25, box.y + 80);
    const zoom = hub.r ** 2 / 64;
    await p.mouse.wheel(
      0,
      (120 * Math.log(zoom / Math.SQRT1_2)) / Math.log(1.5),
    );
    await p.waitForTimeout(1250);
    const mid = await trace();
    assert.equal(mid.labels.length, 4);
    for (const l of mid.labels) {
      assert.ok(Math.abs(l.alpha - 0.5) < 0.025);
      assert.ok(Math.abs(l.scale - Math.sqrt(Math.SQRT1_2)) < 0.01);
    }
    // At the same zoom, the slider moves the transition by one half stop.
    const button = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    await button("Graph settings");
    await button("Display");
    const threshold = p.getByRole("slider", { name: "Text fade threshold" });
    await threshold.focus();
    for (let i = 0; i < 5; i++) await threshold.press("ArrowRight");
    await p.waitForTimeout(180);
    assert.ok((await trace()).labels.every((l) => l.alpha < 0.025));
    for (let i = 0; i < 10; i++) await threshold.press("ArrowLeft");
    await p.waitForTimeout(180);
    const solid = (await trace()).labels;
    assert.equal(solid.length, 4);
    assert.ok(solid.every((l) => l.alpha > 0.975));
    await threshold.dblclick();
    assert.equal(Number(await threshold.inputValue()), 0);
    await button("Close graph settings");
    await p.mouse.move(box.x + 25, box.y + 80);
    await p.mouse.wheel(0, 150);
    await p.waitForTimeout(900);
    const hidden = await trace();
    assert.equal(hidden.labels.length, 0);
    await moveTo(hidden.dots[0]);
    await p.waitForTimeout(300);
    const shown = await trace();
    assert.equal(shown.labels.length, 1);
    assert.equal(shown.labels[0].alpha, 1);
    assert.equal(shown.labels[0].scale, 1);
    const hiddenRadius = hidden.dots[0].r;
    await button("Graph settings");
    await button("Forces");
    const sliders = {
      "Text fade threshold": 0,
      "Node size": 1,
      "Link thickness": 1,
      "Center force": Math.log10(20.8) / 2,
      "Repel force": 10,
      "Link force": 1,
      "Link distance": 250,
    };
    for (const [name, expected] of Object.entries(sliders)) {
      const el = p.getByRole("slider", { name, exact: true });
      assert.ok(
        Math.abs(Number(await el.inputValue()) - expected) < 1e-6,
        name,
      );
      await el.press("Home");
    }
    await button("Restore default settings");
    for (const [name, expected] of Object.entries(sliders)) {
      const el = p.getByRole("slider", { name, exact: true });
      assert.ok(
        Math.abs(Number(await el.inputValue()) - expected) < 1e-6,
        name,
      );
    }
    await button("Close graph settings");
    await p.mouse.move(1, 1);
    await p.waitForTimeout(350);
    assert.equal(
      (await trace()).dots[0].r,
      hiddenRadius,
      "Reset preserves zoom",
    );
    await p.reload();
    await graph.waitFor();
    await p.waitForTimeout(400);
    assert.equal(
      (await trace()).dots[0].r,
      hiddenRadius,
      "Zoom persists across reload",
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS graph hover tint, neighborhood, ring, 2x labels, zoom opacity and hover override",
    );
  } finally {
    await browser.close();
  }
}
suite().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
