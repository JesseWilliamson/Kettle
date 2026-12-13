// Run node mobile-graph-test.cjs [built HTML file] [optional screenshot directory].
const { chromium } = require("playwright-core");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
const { mkdirSync } = require("node:fs");
const assert = require("node:assert/strict");
const file = pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href;
const shots = process.argv[3];
if (shots) mkdirSync(shots, { recursive: true });
async function test() {
  const b = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    await testSpringsAndResize(b);
    const p = await b.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    });
    const cdp = await p.context().newCDPSession(p);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(4500);
    const shot = async (name) => {
      if (shots)
        await p.screenshot({
          path: resolve(shots, name + ".png"),
          scale: "css",
          animations: "disabled",
        });
    };
    const frame = () =>
      p.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(() => done())),
          ),
      );
    const touch = (type, ...points) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: points.map(([x, y, id]) => ({
          x,
          y,
          id: id || 1,
          radiusX: 6,
          radiusY: 6,
          force: 0.8,
        })),
      });
    const btn = (name) => p.getByRole("button", { name, exact: true }).first();
    const graph = p.locator('canvas[aria-label="Knowledge graph"]');
    async function open() {
      if (await graph.isVisible()) return;
      const toggle = p
        .getByRole("button", { name: /^(Open graph view|Graph)$/i })
        .first();
      if (await toggle.isVisible()) await toggle.tap();
      else await p.keyboard.press("Control+g");
      await graph.waitFor();
      await p.waitForTimeout(1250);
    }
    async function node() {
      await frame();
      return graph.evaluate((el) => {
        const r = el.getBoundingClientRect(),
          w = el.width,
          h = el.height;
        const a = el.getContext("2d").getImageData(0, 0, w, h).data;
        let x = 0,
          y = 0,
          t = 0;
        for (let k = 0; k < a.length; k += 4)
          if (
            a[k] === 250 &&
            a[k + 1] === 50 &&
            a[k + 2] === 174 &&
            a[k + 3] === 255
          ) {
            x += (k / 4) % w;
            y += Math.floor(k / 4 / w);
            t++;
          }
        if (!t) throw Error("Active note is outside the graph.");
        return {
          x: r.left + ((x / t) * r.width) / w,
          y: r.top + ((y / t) * r.height) / h,
          area: t,
        };
      });
    }
    await p.addInitScript(() => {
      const notes = {
        "Index.md": "[[A]] [[B]] [[C]]",
        "A.md": "[[Index]] #design",
        "B.md": "[[A]]",
        "C.md": "[[B]]",
      };
      for (let i = 0; i < 17; i++)
        notes["Notes/Page " + i + ".md"] = "[[Index]] [[A]]";
      localStorage.setItem("slate:notes", JSON.stringify(notes));
      localStorage.setItem("slate:id", JSON.stringify("Index.md"));
      localStorage.setItem(
        "slate:graph:demo",
        JSON.stringify({
          forceVersion: 3,
          groups: [{ query: "file:Index", color: "#fa32ae" }],
        }),
      );
    });
    await p.goto(file);
    await open();
    await p.evaluate(() => {
      document.body.style.setProperty("--graph-node-focused", "#fa32ae");
      window.dispatchEvent(new Event("slate:theme"));
    });
    await shot("01-graph");
    for (const key of [
      "Browse graph nodes",
      "Fit graph",
      "Graph settings",
      "Zoom in graph",
      "Zoom out graph",
    ]) {
      const box = await btn(key).boundingBox();
      assert.ok(
        box && box.width >= 43 && box.height >= 43,
        key + " should be a large tap target",
      );
    }
    const target = await node();
    await btn("Zoom in graph").tap();
    await p.waitForTimeout(500);
    const zoomed = await node();
    assert.ok(
      Math.abs(zoomed.area / target.area - 1.4) < 0.12,
      "Zoom button scales the view",
    );
    await btn("Fit graph").tap();
    const original = await node();
    const a = [original.x - 52, original.y, 1],
      d = [original.x + 52, original.y, 2];
    await touch("touchStart", a, d);
    for (let i = 1; i <= 6; i++)
      await touch(
        "touchMove",
        [a[0] - i * 4, a[1], 1],
        [d[0] + i * 4, d[1], 2],
      );
    const pinched = await node();
    assert.ok(
      Math.abs(pinched.area / original.area - 1.46) < 0.12,
      "pinch zoom changes the scale",
    );
    assert.ok(
      Math.hypot(pinched.x - original.x, pinched.y - original.y) < 4,
      "pinch anchor is stable",
    );
    await touch("touchEnd");
    await p.waitForTimeout(80);
    assert.ok(await graph.isVisible(), "pinch must not activate a note");
    await btn("Fit graph").tap();
    const dragged = await node();
    await touch("touchStart", [dragged.x, dragged.y]);
    for (let i = 1; i <= 5; i++)
      await touch("touchMove", [dragged.x + 9 * i, dragged.y + 5 * i]);
    const moved = await node();
    assert.ok(
      Math.abs(moved.x - dragged.x - 45) < 5 &&
        Math.abs(moved.y - dragged.y - 25) < 5,
      "node follows the fingertip",
    );
    await touch("touchEnd");
    await p.waitForTimeout(400);
    assert.ok(await graph.isVisible(), "drag must not activate a note");
    await btn("Fit graph").tap();
    const box = await graph.boundingBox();
    const sx = box.x + 26,
      sy = box.y + 84;
    await touch("touchStart", [sx, sy]);
    for (let i = 1; i <= 5; i++)
      await touch("touchMove", [sx + 4 * i, sy + 4 * i]);
    await touch("touchEnd");
    const coast = await node();
    await p.waitForTimeout(230);
    const settled = await node();
    assert.ok(settled.x > coast.x + 1, "quick swipe coasts");
    await btn("Fit graph").tap();
    const current = await node();
    await touch("touchStart", [current.x, current.y]);
    await p.waitForTimeout(810);
    await touch("touchEnd");
    await p.locator(".sheet-actions").waitFor();
    await shot("02-note-actions");
    await btn("Close graph actions").tap();
    assert.ok(await graph.isVisible(), "long press never navigates on release");
    console.log(
      "PASS touch targets, pinch anchor, pan inertia, dragging and hold menu",
    );
    await btn("Graph settings").tap();
    const settings = p.locator(".sheet-settings");
    await settings.waitFor();
    await p.getByRole("switch", { name: "Tags", exact: true }).tap();
    assert.equal(await graph.getAttribute("data-nodes"), "22");
    await btn("Forces").tap();
    await shot("03-settings");
    const handle = await settings.locator(".graph-grip").boundingBox();
    await touch("touchStart", [handle.x + 90, handle.y + 12]);
    for (let i = 1; i <= 8; i++)
      await touch("touchMove", [handle.x + 90, handle.y + 12 + i * 15]);
    await touch("touchEnd");
    await settings.waitFor({ state: "hidden" });
    await btn("Browse graph nodes").tap();
    await p.locator(".sheet-nodes").waitFor();
    assert.equal(
      await p.evaluate(() => document.activeElement.tagName === "INPUT"),
      false,
      "sheet opening must not summon the keyboard",
    );
    await shot("04-navigator");
    await btn("Next").tap();
    await btn("Previous").tap();
    await p.setViewportSize({ width: 844, height: 390 });
    await p.waitForTimeout(240);
    await shot("05-landscape");
    assert.ok(
      await p
        .locator(".sheet-nodes")
        .evaluate(
          (el) =>
            el.getBoundingClientRect().height <= window.innerHeight &&
            el.scrollWidth <= el.clientWidth + 1,
        ),
    );
    await p.getByRole("combobox", { name: "Find graph nodes" }).fill("Page 14");
    await p.getByRole("option", { name: /Page 14/ }).tap();
    await p
      .locator('.tabs .current[title="Notes/Page 14.md"]')
      .waitFor({ state: "attached" });
    await p
      .locator(".note .inline-title")
      .filter({ hasText: "Page 14" })
      .waitFor();
    await p.locator(".note .cm-content").first().waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "PASS mobile sheet settings, swipe dismissal, node pagination, landscape and opening a note",
    );
  } finally {
    await b.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
async function testSpringsAndResize(b) {
  const p = await b.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: "no-preference",
  });
  p.setDefaultTimeout(4500);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.addInitScript(() => {
    localStorage.setItem(
      "slate:notes",
      JSON.stringify({ "Hub.md": "Central node.", "Neighbor.md": "[[Hub]]" }),
    );
    localStorage.setItem("slate:id", JSON.stringify("Hub.md"));
    localStorage.setItem(
      "slate:graph:demo",
      JSON.stringify({
        forceVersion: 3,
        groups: [{ query: "file:Hub", color: "#ef4d98" }],
      }),
    );
    const original = CanvasRenderingContext2D.prototype.arc;
    window.traces = [];
    CanvasRenderingContext2D.prototype.arc = function (x, y, r, ...other) {
      if (this.canvas.getAttribute("aria-label") === "Knowledge graph")
        window.traces.push({
          time: performance.now(),
          x,
          y,
          r,
          tint: this.fillStyle,
        });
      return original.call(this, x, y, r, ...other);
    };
  });
  await p.goto(file);
  const graph = p.locator('canvas[aria-label="Knowledge graph"]');
  await graph.waitFor();
  await p.evaluate(() => {
    document.body.style.setProperty("--graph-node-focused", "#ef4d98");
    document.body.style.setProperty("--graph-node-unresolved", "#33cc44");
    window.dispatchEvent(new Event("slate:theme"));
  });
  await p.waitForTimeout(400);
  const editor = p.locator(".note .cm-content").first();
  await editor.click();
  await p.keyboard.press("Control+End");
  await p.keyboard.insertText(" [[First arrival]]");
  await p.locator('canvas[data-nodes="3"]').waitFor();
  await p.waitForTimeout(1100);
  const traces = await p.evaluate(() => window.traces);
  const arrivals = traces.filter((t) => t.tint === "#33cc44");
  const first = arrivals[0],
    last = arrivals.at(-1);
  const near = (t) =>
    traces
      .filter((a) => a.tint === "#ef4d98")
      .sort((a, b) => Math.abs(a.time - t.time) - Math.abs(b.time - t.time))[0];
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  assert.ok(
    first && last && arrivals.length >= 5,
    "Need multiple visible arrival frames",
  );
  assert.ok(
    first.r < 0.25 * last.r &&
      Math.max(...arrivals.map((a) => a.r)) > last.r * 1.04,
    "New radius grows, overshoots and settles",
  );
  assert.ok(
    distance(first, near(first)) < distance(last, near(last)) * 0.7,
    "Join starts close to linked node then moves toward rest length",
  );
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.evaluate(() => {
    document.body.style.setProperty("--graph-node-unresolved", "#2193aa");
    window.traces = [];
  });
  await p.keyboard.insertText(" [[Second arrival]]");
  await p.locator('canvas[data-nodes="4"]').waitFor();
  await p.waitForTimeout(350);
  const quiet = await p.evaluate(() =>
    window.traces.filter((a) => a.tint === "#2193aa"),
  );
  assert.ok(
    quiet.length > 0 && quiet.every((t) => t.r > last.r * 0.8),
    "Reduced motion bypasses spring entrance",
  );
  console.log(
    "PASS new node launches from connected neighbor, spring radius overshoots and settles, reduced motion bypass",
  );
  // Read the actual bitmap inside a ResizeObserver registered AFTER the graph's.
  // Reading one rAF later would miss a blank frame shown during live resizing.
  await graph.evaluate((el) => {
    window.resizeSamples = [];
    const ro = new ResizeObserver(() => {
      const ctx = el.getContext("2d");
      const rgba = ctx.getImageData(0, 0, el.width, el.height).data;
      window.resizeSamples.push({
        width: el.width,
        ink: new Uint32Array(rgba.buffer).some((x) => x >>> 24 > 200),
      });
    });
    ro.observe(el);
  });
  const divider = await p.locator(".graphGroup .divider").first().boundingBox();
  await p.mouse.move(divider.x + 3, divider.y + 200);
  await p.mouse.down();
  await p.mouse.move(divider.x - 182, divider.y + 202, { steps: 15 });
  await p.mouse.move(divider.x + 132, divider.y + 206, { steps: 15 });
  await p.mouse.up();
  const samples = await p.evaluate(() => window.resizeSamples);
  assert.ok(
    new Set(samples.map((v) => v.width)).size >= 10,
    "Expected continuous resize samples",
  );
  assert.ok(
    samples.every((v) => v.ink),
    "Every splitter resize must keep a nonempty bitmap",
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS all " +
      samples.length +
      " observed live-resize bitmaps contain graph content",
  );
  await p.close();
}
