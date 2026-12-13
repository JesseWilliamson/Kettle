// Synthetic local + global display. The command must create its own view and
// leave global options intact, including when migrating the old local flag.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const file = pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href;
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1590, height: 920 } });
    p.setDefaultTimeout(5000);
    const faults = [];
    p.on("pageerror", (e) => faults.push(e.message));
    await p.addInitScript(() => {
      if (localStorage.getItem("slate:notes")) return;
      localStorage.setItem(
        "slate:notes",
        JSON.stringify({
          "Hub.md": "[[A]] [[B]] #topic",
          "A.md": "[[Hub]] [[B]] [[C]]",
          "B.md": "",
          "C.md": "",
          "D.md": "[[Hub]]",
          "Elsewhere.md": "#topic",
        }),
      );
      localStorage.setItem("slate:id", JSON.stringify("Hub.md"));
      localStorage.setItem(
        "slate:graph:demo",
        JSON.stringify({
          local: true,
          depth: 5,
          neighbors: true,
          search: "file:Elsewhere",
        }),
      );
    });
    await p.goto(file);
    const global = p.locator(".graph[data-graph-type=global]");
    const local = p.locator(".graph[data-graph-type=local]");
    const btn = (root, name) => root.getByRole("button", { name, exact: true });
    const check = (root, nodes, links) =>
      root
        .locator(
          'canvas[data-nodes="' + nodes + '"][data-links="' + links + '"]',
        )
        .waitFor();
    const toggle = (name) =>
      local.getByRole("switch", { name, exact: true }).click();
    await check(global, 1, 0);
    await btn(global, "Graph settings").click();
    assert.equal(await global.getByLabel("Depth").count(), 0);
    await btn(global, "Close graph settings").click();
    await p.keyboard.press("Control+p");
    const commands = p.getByRole("dialog", { name: "Commands" });
    await commands.locator("input").first().fill("Open local graph");
    await commands
      .getByText("Open local graph", { exact: true })
      .first()
      .click();
    await check(local, 4, 4);
    await p.evaluate(() => {
      document.body.style.setProperty("--graph-node-focused", "#fa32ae");
      window.dispatchEvent(new Event("slate:theme"));
    });
    await p.waitForFunction(() => {
      const el = document.querySelector(".graph[data-graph-type=local] canvas");
      const data = el
        .getContext("2d")
        .getImageData(0, 0, el.width, el.height).data;
      for (let i = 0; i < data.length; i += 4)
        if (
          data[i] === 250 &&
          data[i + 1] === 50 &&
          data[i + 2] === 174 &&
          data[i + 3] === 255
        )
          return true;
      return false;
    });
    assert.equal(await local.getAttribute("data-root"), "Hub.md");
    assert.equal(await p.locator(".note .inline-title").innerText(), "Hub");
    await btn(local, "Graph settings").click();
    const depth = local.getByRole("slider", { name: "Depth" });
    assert.equal(await depth.inputValue(), "1");
    assert.equal(await local.getByLabel("Search files").inputValue(), "");
    assert(
      !(await local
        .getByRole("switch", { name: "Neighbor links" })
        .isChecked()),
    );
    // Track actual fills, including the first paint after each slider input.
    const localCanvas = local.locator("canvas");
    await p.waitForTimeout(1450);
    await localCanvas.evaluate((canvas) => {
      const ctx = canvas.getContext("2d");
      const { clearRect, arc, fill } = ctx;
      canvas.samples = [];
      let radius = 0;
      ctx.clearRect = function (...args) {
        canvas.samples.push({ opacity: 0, radius: 0 });
        return clearRect.apply(this, args);
      };
      ctx.arc = function (...args) {
        radius = args[2];
        return arc.apply(this, args);
      };
      ctx.fill = function (...args) {
        const frame = canvas.samples.at(-1);
        if (frame && radius > frame.radius)
          Object.assign(frame, { radius, opacity: this.globalAlpha });
        return fill.apply(this, args);
      };
    });
    for (const action of [
      "ArrowRight",
      "ArrowRight",
      "ArrowLeft",
      "ArrowLeft",
    ]) {
      await depth.press(action);
      await p.waitForTimeout(95);
    }
    await toggle("Neighbor links");
    await check(local, 4, 5);
    await p.waitForTimeout(140);
    const frames = await localCanvas.evaluate((canvas) => canvas.samples);
    assert.ok(frames.length >= 4);
    assert.ok(
      frames.every(
        (f, i) =>
          f.opacity > 0.96 && f.radius > 1 &&
          (!i || Math.abs(f.radius / frames[i - 1].radius - 1) < 0.12),
      ),
      JSON.stringify(frames.slice(0, 10)),
    );
    console.log(
      "PASS no dimming, empty frames or scale jumps in",
      frames.length,
      "depth and filter frames",
    );
    await toggle("Neighbor links");
    await toggle("Incoming links");
    await check(local, 3, 2);
    await depth.press("ArrowRight");
    await check(local, 4, 3);
    await toggle("Incoming links");
    await check(local, 5, 5);
    await toggle("Tags");
    await check(local, 6, 6);
    await toggle("Outgoing links");
    await check(local, 3, 2);
    await toggle("Incoming links");
    await check(local, 1, 0);
    await toggle("Orphans");
    await check(local, 0, 0);
    await btn(local, "Restore default settings").click();
    await check(local, 4, 4);
    await btn(local, "Display").click();
    assert.equal(await btn(local, "Animate").count(), 0);
    await btn(local, "Close graph settings").click();
    await btn(p, "Pin local graph").click();
    await p.locator('.left .file[title="A.md"]').click();
    await p.locator(".note .inline-title").filter({ hasText: /^A$/ }).waitFor();
    assert.equal(await local.getAttribute("data-root"), "Hub.md");
    await btn(p, "Unpin local graph").click();
    await local.locator('canvas[data-root="A.md"]').waitFor();
    await check(local, 4, 4);
    const saved = await p.evaluate(() =>
      JSON.parse(localStorage.getItem("slate:graph:demo")),
    );
    assert.equal(saved.search, "file:Elsewhere");
    assert.equal(saved.local, false);
    await btn(local, "Graph settings").click();
    await depth.press("ArrowRight");
    await toggle("Tags");
    await btn(local, "Close graph settings").click();
    await p.reload();
    await btn(local, "Graph settings").click();
    assert.equal(await depth.inputValue(), "2");
    assert(await local.getByRole("switch", {name: "Tags", exact: true}).isChecked());
    assert.equal(await p.locator('.dock-tab[data-key=":local"]').count(), 0);
    assert.deepEqual(faults, []);
    console.log(
      "PASS global scope migration, local command, independent filters, depth, directional edges, optional interlinks, terminal tags, orphan removal, reset, pinning and linked file changes",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
