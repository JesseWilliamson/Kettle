// Behaviour of the graph view in a real browser: drawing, motion, pointer,
// touch and keyboard, and how chains with several premises are shown.
//
//   npm run build && node graph-test.mjs
//   SHOTS=/some/folder node graph-test.mjs     also saves screenshots
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import http from "node:http";
import { join } from "node:path";
import chromiumBin from "@sparticuz/chromium";
import { chromium } from "playwright-core";

const account = "cd".repeat(32);
const shots = process.env.SHOTS || "";
if (shots) mkdirSync(shots, { recursive: true });
const html = readFileSync(new URL("./dist/index.html", import.meta.url), "utf8")
  .replace(
    "<head>",
    `<head><meta name="slate-site" content="accounts"><meta name="fillament-ai" content="1"><meta name="slate-account" content="${account}">`,
  )
  .replace(/connect-src blob:[^;]*;/, "connect-src 'self' blob:;");
const server = http.createServer((req, res) => {
  if (req.url === "/") return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html);
  res.writeHead(404).end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = "http://127.0.0.1:" + server.address().port;

// Graphs ---------------------------------------------------------------------
const day = Date.parse("2026-12-01T00:00:00Z");
const id = (name) => "n_" + name.replace(/\W/g, "").padEnd(12, "0");
const node = (name, i = 0, source = "one") => ({
  id: id(name),
  name,
  statement: name + ", stated in full.",
  aliases: [],
  createdAt: new Date(day + i * 60000).toISOString(),
  provenance: [{ source: "src:" + source }],
});
/** "A > B" is a chain from A to B; "A + B > C" needs both premises. */
const chain = (text) => {
  const [from, to] = text.split(" > ");
  return {
    id: "arg_" + text.replace(/\W/g, ""),
    premises: from.split(" + ").map(id),
    conclusion: id(to),
    createdAt: new Date(day).toISOString(),
    provenance: [],
  };
};
const graph = (names, chains, source) => ({
  nodes: names.map((n, i) => node(n, i, source?.(i))),
  chains: chains.map(chain),
  sources: ["one", "two"].map((s) => ({
    id: s,
    name: "Source " + s,
    path: s + ".md",
    chars: 9,
    importedAt: new Date(day).toISOString(),
    status: "done",
  })),
  jobs: [],
});
const small = () => graph(["Hub", "Ay", "Bee", "Sea"], ["Hub > Ay", "Hub > Bee", "Ay > Sea"]);

// Harness ----------------------------------------------------------------------
const browser = await chromium.launch({ executablePath: await chromiumBin.executablePath(), args: ["--no-sandbox"] });
/** Records what each frame draws, while real pointer events drive the page. */
function spy() {
  const proto = CanvasRenderingContext2D.prototype;
  const close = Path2D.prototype.closePath;
  Path2D.prototype.closePath = function () {
    this.tips = (this.tips || 0) + 1;
    return close.call(this);
  };
  window.history60 = [];
  for (const method of ["clearRect", "arc", "fillText", "drawImage", "stroke", "fill"]) {
    const original = proto[method];
    proto[method] = function (...args) {
      const el = this.canvas;
      if (method === "fillText") {
        el.label = (el.label ? el.label + " " : "") + args[0];
        el.font = this.font;
      }
      if (el.classList.contains("fa-graph-canvas")) {
        if (method === "clearRect") {
          el.trace = { time: performance.now(), dots: [], lines: [], labels: [], tips: 0 };
          window.history60.push(el.trace);
        }
        const alpha = this.globalAlpha;
        if (method === "fill") {
          if (args[0]) el.trace.tips += args[0].tips || 0;
          else if (el.trace.arc) el.trace.dots.push({ ...el.trace.arc, alpha, color: this.fillStyle });
          el.trace.arc = undefined;
        }
        if (method === "arc") el.trace.arc = { x: args[0], y: args[1], r: args[2] };
        if (method === "stroke" && args[0])
          el.trace.lines.push({ alpha, color: this.strokeStyle, width: this.lineWidth });
        if (method === "drawImage") {
          const [image, x, y, w] = args;
          el.trace.labels.push({
            name: image.label,
            x: x + w / 2,
            y,
            alpha,
            scale: (w / image.width) * 2,
            font: image.font,
          });
        }
      }
      return original.apply(this, args);
    };
  }
}
async function open(
  db,
  { hash = "#/graph", settings, phone, viewport = { width: 1440, height: 900 }, init, reducedMotion } = {},
) {
  const context = await browser.newContext(
    phone
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
      : { viewport, reducedMotion },
  );
  await context.route(
    (url) => url.origin === origin && /^\/(v1|v2|auth)\b/.test(url.pathname),
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      const json = (data, status = 200) =>
        route.fulfill({ status, contentType: "application/json", body: JSON.stringify(data) }).catch(() => {});
      if (path === "/v1/session") return json({ account, email: "ada@example.com", signedIn: true });
      if (path === "/v2/graph") return json(db);
      if (path === "/v2/chats") return json({ chats: [] });
      if (path === "/v2/graph/search") return json({ nodes: [] });
      if (path === "/v2/graph/node") {
        const { id } = route.request().postDataJSON();
        return json({
          node: db.nodes.find((n) => n.id === id),
          supports: db.chains.filter((c) => c.premises.includes(id)),
          supportedBy: db.chains.filter((c) => c.conclusion === id),
        });
      }
      return json({ error: "Not mocked." }, 404);
    },
  );
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(spy);
  if (init) await page.addInitScript(init);
  await page.addInitScript(
    ({ key, settings }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(settings));
    },
    { key: "slate-user-" + account + ":fillament:graph", settings: { sources: false, ...settings } },
  );
  await page.goto(origin + "/" + hash);
  const canvas = page.locator("canvas.fa-graph-canvas");
  await canvas.waitFor();
  const box = await canvas.boundingBox();
  const trace = () => canvas.evaluate((el) => el.trace);
  const button = (name) => page.getByRole("button", { name, exact: true }).first();
  return {
    page,
    canvas,
    box,
    trace,
    button,
    async count(nodes, chains) {
      await page
        .locator(`canvas[data-nodes="${nodes}"]` + (chains === undefined ? "" : `[data-chains="${chains}"]`))
        .waitFor();
    },
    async rest() {
      let last;
      for (let i = 0; i < 100; i++) {
        const next = (await trace()).time;
        if (next === last) return trace();
        last = next;
        await page.waitForTimeout(250);
      }
      throw Error("The graph never came to rest");
    },
    moveTo: (d) => page.mouse.move(box.x + d.x, box.y + d.y),
    async shot(name) {
      if (shots) await page.screenshot({ path: join(shots, name + ".png") });
    },
    async close() {
      assert.deepEqual(errors, []);
      await context.close();
    },
  };
}
/** The dot above a label. */
function locate(frame, name) {
  const label = frame.labels.find((l) => l.name === name);
  assert.ok(label, name + " has a label");
  const dot = frame.dots.filter((d) => Math.abs(d.x - label.x) < 0.1 && d.y < label.y).sort((a, b) => b.y - a.y)[0];
  assert.ok(dot, name + " has a dot");
  return dot;
}
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const big = (dots) => dots.filter((d) => d.r >= 7.9);

/**
 * Frames run only when asked, 60 to the second on the page's clock, so the same
 * input always gives the same motion. A frame ends once the worker has answered.
 */
function steady() {
  let queue = [],
    next = 0,
    now = 1000,
    waiting = 0;
  window.requestAnimationFrame = (f) => (queue.push([++next, f]), next);
  window.cancelAnimationFrame = (id) => (queue = queue.filter((q) => q[0] !== id));
  performance.now = () => now;
  Element.prototype.setPointerCapture = () => {};
  if (window.Worker)
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", () => waiting--);
      }
      postMessage(message, transfer) {
        if (message.type === "start" || message.type === "tick") waiting++;
        super.postMessage(message, transfer);
      }
    };
  const el = () => document.querySelector("canvas.fa-graph-canvas");
  window.feel = {
    async frames(n = 1) {
      for (let i = 0; i < n; i++) {
        now += 1000 / 60;
        const run = queue;
        queue = [];
        for (const [, f] of run) f(now);
        do await new Promise((r) => setTimeout(r, 0));
        while (waiting > 0);
      }
    },
    pointer(type, x, y, buttons = 1) {
      const box = el().getBoundingClientRect();
      const e = new PointerEvent(type, {
        pointerId: 1,
        pointerType: "mouse",
        button: type === "pointermove" ? -1 : 0,
        buttons,
        clientX: box.x + x,
        clientY: box.y + y,
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(e, "timeStamp", { value: now });
      el().dispatchEvent(e);
    },
    wheel(x, y, deltaY) {
      const box = el().getBoundingClientRect();
      const at = { clientX: box.x + x, clientY: box.y + y };
      el().dispatchEvent(new WheelEvent("wheel", { ...at, deltaY, bubbles: true, cancelable: true }));
    },
    /** What the last frame drew, without the dragged node's halo. */
    seen() {
      const { dots, labels } = el().trace;
      const same = (a, b) => a.x === b.x && a.y === b.y;
      return { dots: dots.filter((d, i) => !dots.slice(Math.max(0, i - 2), i).some((e) => same(d, e))), labels };
    },
  };
}
/** Drags the first dot 180px right and 90px down over half a second, holds it, and lets go. */
const scriptedDrag = (page) =>
  page.evaluate(async () => {
    const { frames, pointer, seen } = window.feel;
    const at = seen().dots[0];
    const track = [];
    const step = async () => {
      await frames();
      track.push(seen());
    };
    pointer("pointermove", at.x, at.y, 0);
    await frames(50);
    pointer("pointerdown", at.x, at.y);
    await step();
    for (let i = 1; i <= 40; i++) {
      pointer("pointermove", at.x + Math.min(i, 30) * 6, at.y + Math.min(i, 30) * 3);
      await step();
    }
    pointer("pointerup", at.x + 180, at.y + 90, 0);
    for (let i = 0; i < 120; i++) await step();
    pointer("pointermove", 3, 300, 0);
    return track;
  });
// Where the original graph (Graph.tsx at 42f521e) put these nodes, relative to
// where Alpha began, that many frames into the scripted drag; let go after 40.
const original = {
  names: ["Alpha", "Beta", "Delta", "Epsilon", "Eta", "Gamma", "Theta", "Zeta"],
  chains: ["Beta > Alpha", "Delta > Alpha", "Epsilon > Beta", "Eta > Epsilon", "Gamma > Delta", "Theta > Gamma"],
  drag: {
    3: [
      [18, 9],
      [-241.8, 57],
      [-187.9, -169],
      [-2.8, 122.6],
      [-191, -50.7],
      [52.8, -108.9],
      [-124.1, 78.5],
      [-70.2, -118.1],
    ],
    6: [
      [36, 18],
      [-242.1, 54.4],
      [-186.1, -168.4],
      [-4.1, 125.7],
      [-192, -51.3],
      [53.9, -107.2],
      [-125.7, 80.2],
      [-69.4, -116.6],
    ],
    15: [
      [90, 45],
      [-235.5, 50.5],
      [-167.8, -166.9],
      [-9.9, 124],
      [-192, -54.4],
      [56.8, -99.6],
      [-123, 83.3],
      [-64.1, -107.5],
    ],
    30: [
      [180, 90],
      [-209.5, 43.6],
      [-124.9, -156.6],
      [6.3, 97.9],
      [-203.8, -69.5],
      [74.2, -79.4],
      [-112.6, 99.8],
      [-46.1, -71.9],
    ],
    40: [
      [180, 90],
      [-191.5, 35.5],
      [-108.1, -148],
      [16.2, 78.2],
      [-204.9, -79.1],
      [82.3, -68.7],
      [-107.7, 114.5],
      [-48.6, -47.8],
    ],
    70: [
      [34.4, 14.8],
      [-239.3, 32.2],
      [-139.7, -182.9],
      [-17.7, 120.9],
      [-194.7, -77.2],
      [64.7, -99.5],
      [-129.5, 79],
      [-74.5, -56.9],
    ],
    160: [
      [9.5, 14],
      [-246.8, 33.9],
      [-150.9, -184.2],
      [-27.8, 127.9],
      [-186.6, -69.8],
      [63.1, -93.3],
      [-131.9, 68.3],
      [-66.3, -79],
    ],
  },
  // Radius after wheeling in at frame 0 and back out at frame 60.
  zoom: { 0: 9.74, 3: 10.67, 10: 11.59, 30: 12, 59: 12, 63: 9.7, 80: 8.12 },
  // How far a flick carried the graph; the button goes up after frame 5.
  pan: { 5: 45, 8: 69.3, 15: 101.4, 30: 122, 65: 125.5 },
  // Opacity of what isn't next to the pointer.
  fade: { 0: 0.783, 3: 0.625, 8: 0.451, 15: 0.32, 30: 0.225 },
};

const results = [];
async function test(name, run) {
  const start = Date.now();
  try {
    await run();
    results.push(true);
    console.log("✓ " + name + " (" + ((Date.now() - start) / 1000).toFixed(1) + "s)");
  } catch (e) {
    results.push(false);
    console.log("✗ " + name + "\n  " + (e.stack || e).toString().split("\n").slice(0, 7).join("\n  "));
  }
}

// Tests ------------------------------------------------------------------------
await test("filters, colour groups, arrows, animation and reset", async () => {
  const db = graph(["Hub", "Ay", "Bee", "Sea", "Lone"], ["Hub > Ay", "Hub > Bee", "Ay + Bee > Sea"]);
  const { page, count, button, trace, rest, close } = await open(db);
  await count(5, 3);
  await button("Graph settings").click();
  const toggle = (name) => page.getByRole("switch", { name, exact: true });
  await toggle("Orphans").click();
  await count(4, 3);
  await toggle("Orphans").click();
  const filter = page.getByLabel("Filter propositions");
  await filter.fill("hub OR ay");
  await count(2, 1);
  await filter.fill("-sea");
  await count(4, 2); // the joint chain goes with its conclusion
  await filter.fill("source:two");
  await count(0, 0);
  await page.getByText("No propositions match the filter").waitFor();
  await filter.fill('"stated in full"');
  await count(5, 3);
  await filter.fill("");
  await button("Groups").click();
  await button("New group").click();
  await page.getByLabel("Group 1 search").fill("bee");
  await button("Display").click();
  assert.ok(await toggle("Arrows").isChecked(), "arrows are on by default");
  assert.equal((await rest()).tips, 3, "an arrow for each chain, none into a junction");
  await toggle("Arrows").click();
  await page.waitForTimeout(150);
  assert.equal((await trace()).tips, 0);
  await button("Close graph settings").click();
  await page.reload();
  await count(5, 3);
  assert.equal(locate(await rest(), "Bee").color, "#e07b77", "groups colour what they match");
  await button("Graph settings").click();
  await button("Groups").click();
  assert.equal(await page.getByLabel("Group 1 search").inputValue(), "bee");
  await button("Display").click();
  assert.equal(await toggle("Arrows").isChecked(), false);
  await button("Animate").click();
  await count(1);
  await button("Pause animation").click();
  assert.ok((await trace()).dots.length < 6, "the timeline hides what came later");
  await button("Stop animation").click();
  await count(5);
  await button("Graph settings").click();
  await button("Restore default settings").click();
  assert.ok(await toggle("Arrows").isChecked());
  assert.equal(await page.getByLabel("Group 1 search").count(), 0);
  await close();
});

await test("hover tints the neighbourhood, and labels fade with zoom", async () => {
  const { page, canvas, box, button, trace, moveTo, rest, count, close } = await open(small(), {
    settings: { arrows: false },
  });
  await count(4, 3);
  await canvas.evaluate((el) => {
    el.style.setProperty("--graph-accent", "#0099ff");
  });
  const initial = await rest();
  const hub = locate(initial, "Hub");
  assert.equal(hub.r, 8, "a fresh graph starts at 1x");
  await moveTo(hub);
  await page.waitForTimeout(1250);
  const hovered = await trace();
  assert.equal(hovered.dots.filter((d) => d.alpha < 0.22).length, 1);
  assert.ok(hovered.lines.some((l) => l.alpha === 1 && l.color === "#0099ff"));
  assert.ok(hovered.lines.some((l) => l.alpha < 0.22));
  const pointed = locate(hovered, "Hub");
  assert.equal(pointed.color, "#0099ff");
  const label = hovered.labels.find((l) => l.name === "Hub");
  assert.ok(Math.abs(label.y - pointed.y - pointed.r - 5 * label.scale - 15) < 0.1, "the label drops by 15px");
  assert.match(label.font, /16px/);
  assert.equal(await canvas.getAttribute("title"), "Hub, stated in full.");
  // Between 1x and 0.5x labels fade out; at the square root of a half, by half.
  await page.mouse.move(box.x + 25, box.y + 80);
  await page.mouse.wheel(0, (120 * Math.log(Math.SQRT2)) / Math.log(1.5));
  await page.waitForTimeout(1250);
  const mid = await trace();
  assert.equal(mid.labels.length, 4);
  for (const l of mid.labels) {
    assert.ok(Math.abs(l.alpha - 0.5) < 0.025);
    assert.ok(Math.abs(l.scale - Math.sqrt(Math.SQRT1_2)) < 0.01);
  }
  await button("Graph settings").click();
  await button("Display").click();
  const threshold = page.getByRole("slider", { name: "Text fade threshold" });
  await threshold.focus();
  for (let i = 0; i < 5; i++) await threshold.press("ArrowRight");
  await page.waitForTimeout(180);
  assert.ok((await trace()).labels.every((l) => l.alpha < 0.025));
  for (let i = 0; i < 10; i++) await threshold.press("ArrowLeft");
  await page.waitForTimeout(180);
  const solid = (await trace()).labels;
  assert.equal(solid.length, 4);
  assert.ok(solid.every((l) => l.alpha > 0.975));
  await threshold.dblclick();
  assert.equal(Number(await threshold.inputValue()), 0);
  await button("Close graph settings").click();
  await page.mouse.move(box.x + 25, box.y + 80);
  await page.mouse.wheel(0, 150);
  await page.waitForTimeout(900);
  const hidden = await trace();
  assert.equal(hidden.labels.length, 0);
  await moveTo(hidden.dots[0]);
  await page.waitForTimeout(300);
  const shown = await trace();
  assert.deepEqual(
    shown.labels.map((l) => [l.alpha, l.scale]),
    [[1, 1]],
    "pointing shows a name at any zoom",
  );
  await button("Graph settings").click();
  await button("Forces").click();
  const sliders = {
    "Text fade threshold": 0,
    "Node size": 1,
    "Link thickness": 1,
    "Center force": Math.log10(20.8) / 2,
    "Repel force": 10,
    "Link force": 1,
    "Link distance": 250,
  };
  for (const phase of ["defaults", "reset"]) {
    for (const [name, expected] of Object.entries(sliders)) {
      const el = page.getByRole("slider", { name, exact: true });
      assert.ok(Math.abs(Number(await el.inputValue()) - expected) < 1e-6, phase + ": " + name);
      if (phase === "defaults") await el.press("Home");
    }
    if (phase === "defaults") await button("Restore default settings").click();
  }
  await button("Close graph settings").click();
  await page.mouse.move(1, 1);
  await page.waitForTimeout(350);
  const radius = hidden.dots[0].r;
  assert.equal((await trace()).dots[0].r, radius, "reset keeps the zoom");
  await page.reload();
  await count(4, 3);
  await page.waitForTimeout(400);
  assert.equal((await trace()).dots[0].r, radius, "the zoom survives a reload");
  await close();
});

await test("dragging, coasting, keys and the context menu", async () => {
  const { page, canvas, box, trace, moveTo, rest, close } = await open(small());
  const before = locate(await rest(), "Hub");
  await moveTo(before);
  await page.mouse.down();
  await page.mouse.move(box.x + before.x + 100, box.y + before.y + 80, { steps: 10 });
  await page.waitForTimeout(60);
  const dragged = locate(await trace(), "Hub");
  assert.ok(distance(dragged, { x: before.x + 100, y: before.y + 80 }) < 2, "a node tracks the pointer");
  await page.waitForTimeout(110);
  await page.mouse.up();
  await page.mouse.move(1, 1);
  const settled = locate(await rest(), "Hub");
  assert.ok(distance(settled, dragged) > 2, "it springs back once let go");
  assert.equal(await page.evaluate(() => location.hash), "#/graph", "a drag opens nothing");
  await canvas.focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(80);
  const panned = locate(await trace(), "Hub");
  assert.ok(Math.abs(panned.x - settled.x + 38) < 0.5, "arrow keys pan");
  // A quick flick of the background coasts.
  await page.mouse.move(box.x + 500, box.y + 90);
  await page.mouse.down();
  await page.mouse.move(box.x + 543, box.y + 110, { steps: 5 });
  await page.mouse.up();
  const flicked = locate(await trace(), "Hub");
  await page.waitForTimeout(250);
  assert.ok(locate(await trace(), "Hub").x - flicked.x > 1, "a fast pan coasts after release");
  await page.keyboard.press("0");
  const fitted = await rest();
  assert.ok(locate(fitted, "Hub").r > 8, "0 fits the graph");
  const hub = locate(fitted, "Hub");
  await page.mouse.click(box.x + hub.x, box.y + hub.y, { button: "right" });
  await page.getByRole("menuitem", { name: "Ask about this" }).waitFor();
  await page.keyboard.press("Escape");
  await page.mouse.click(box.x + 40, box.y + 300, { button: "right" });
  await page.getByRole("menuitem", { name: "Graph settings" }).waitFor();
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.activeElement?.matches("canvas.fa-graph-canvas"));
  await page.keyboard.press("/");
  const search = page.getByRole("combobox", { name: "Search propositions" });
  const focused = () => search.evaluate((el) => el === document.activeElement);
  // The menu gives focus back as it closes, so allow a moment.
  for (let i = 0; i < 20 && !(await focused()); i++) await page.waitForTimeout(50);
  assert.ok(await focused(), "/ goes to the search");
  await page.mouse.click(box.x + 40, box.y + 300, { button: "right" });
  await page.getByRole("menuitem", { name: "Search propositions" }).click();
  await page.waitForTimeout(200);
  assert.ok(await focused(), "so does the menu, and the search keeps the focus");
  await close();
});

await test("premises that hold together meet in a junction", async () => {
  const db = graph(["Ay", "Bee", "Sea", "Dee"], ["Ay + Bee > Sea", "Sea > Dee"]);
  const { page, moveTo, rest, trace, shot, close } = await open(db);
  const frame = await rest();
  const [junction, ...more] = frame.dots.filter((d) => d.r < 5);
  assert.ok(junction && !more.length, "one small dot");
  assert.equal(frame.labels.length, 4, "a junction has no name");
  assert.equal(frame.tips, 2);
  const [a, b, c] = ["Ay", "Bee", "Sea"].map((n) => locate(frame, n));
  const middle = { x: ((a.x + b.x) / 2 + c.x) / 2, y: ((a.y + b.y) / 2 + c.y) / 2 };
  assert.ok(distance(junction, middle) < distance(a, c) * 0.35, "it rests between what it joins");
  await moveTo(a);
  await page.waitForTimeout(1000);
  await shot("graph-junction");
  const lit = await trace();
  for (const name of ["Ay", "Bee", "Sea"]) assert.equal(locate(lit, name).alpha, 1, name + " belongs to the argument");
  assert.ok(locate(lit, "Dee").alpha < 0.22);
  assert.equal(lit.dots.find((d) => d.r < 5).color, "#339cff");
  // The junction isn't something to point at or drag.
  await moveTo(junction);
  await page.waitForTimeout(1000);
  assert.ok(big((await trace()).dots).every((d) => d.alpha === 1));
  await close();
});

await test("arrivals grow beside what they link to, and nothing else resets", async () => {
  const db = graph(["Hub", "Ay", "Bee", "Sea"], ["Hub > Ay", "Hub > Bee", "Ay > Sea"]);
  db.jobs = [{ id: "job_1", kind: "chat", target: "c_1", state: "running", createdAt: "", updatedAt: "" }];
  const { page, count, rest, trace, shot, close } = await open(db);
  const before = await rest();
  await page.evaluate(() => (window.history60 = []));
  db.nodes.push(node("New", 9));
  db.chains.push(chain("New > Hub"));
  await count(5, 4);
  await page.waitForTimeout(1100);
  const frames = (await page.evaluate(() => window.history60)).filter((f) => f.labels.some((l) => l.name === "New"));
  const arrivals = frames.map((f) => locate(f, "New"));
  const last = arrivals.at(-1);
  assert.ok(arrivals.length >= 5 && arrivals[0].r < last.r * 0.35, "it starts small");
  assert.ok(Math.max(...arrivals.map((d) => d.r)) > last.r * 1.04, "it overshoots, then settles");
  const gap = (f) => distance(locate(f, "New"), locate(f, "Hub"));
  assert.ok(gap(frames[0]) < gap(frames.at(-1)) * 0.7, "it starts next to its neighbour, then moves away");
  for (const name of ["Hub", "Ay", "Bee", "Sea"])
    assert.ok(distance(locate(frames[0], name), locate(before, name)) < 40, name + " stays where it was");
  // A whole argument can arrive at once.
  const placed = await rest();
  await page.evaluate(() => (window.history60 = []));
  db.nodes.push(node("Extra", 10), node("Far", 11));
  db.chains.push(chain("Extra + Sea > Far"));
  await count(7, 5);
  await rest();
  const first = (await page.evaluate(() => window.history60)).find((f) => f.labels.some((l) => l.name === "Far"));
  // The first frame already has a tick of repulsion, but none starts elsewhere.
  for (const name of ["Extra", "Far"])
    assert.ok(distance(locate(first, name), locate(placed, "Sea")) < 100, name + " starts by the argument it joins");
  await shot("graph-arrivals");
  // Reduced motion skips the entrance.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => (window.history60 = []));
  db.nodes.push(node("Quiet", 12));
  db.chains.push(chain("Quiet > Hub"));
  await count(8, 6);
  await page.waitForTimeout(350);
  const quiet = (await page.evaluate(() => window.history60)).filter((f) => f.labels.some((l) => l.name === "Quiet"));
  assert.ok(quiet.length && quiet.every((f) => locate(f, "Quiet").r > 7));
  assert.ok((await trace()).dots.length);
  await close();
});

await test("filtering and resizing never blank or dim the graph", async () => {
  const db = graph(["Hub", "Ay", "Bee", "Sea", "Lone"], ["Hub > Ay", "Hub > Bee", "Ay > Sea"]);
  const { page, canvas, button, rest, close } = await open(db);
  await rest();
  await button("Graph settings").click();
  await page.evaluate(() => (window.history60 = []));
  const orphans = page.getByRole("switch", { name: "Orphans" });
  for (let i = 0; i < 4; i++) {
    await orphans.click();
    await page.waitForTimeout(90);
  }
  const frames = await page.evaluate(() => window.history60);
  assert.ok(frames.length >= 4);
  assert.ok(frames.every((f) => locate(f, "Hub").alpha > 0.96 && Math.abs(locate(f, "Hub").r - 8) < 0.01));
  // Read the bitmap after the graph's own ResizeObserver, before it's shown.
  await canvas.evaluate((el) => {
    window.samples = [];
    new ResizeObserver(() => {
      const { data } = el.getContext("2d").getImageData(0, 0, el.width, el.height);
      window.samples.push({ width: el.width, ink: new Uint32Array(data.buffer).some((x) => x >>> 24 > 200) });
    }).observe(el);
  });
  for (let w = 1420; w >= 1200; w -= 20) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.waitForTimeout(30);
  }
  const samples = await page.evaluate(() => window.samples);
  assert.ok(new Set(samples.map((s) => s.width)).size >= 8);
  assert.ok(
    samples.every((s) => s.ink),
    "every size is drawn",
  );
  await close();
});

await test("search fades the rest, sources colour nodes, and links centre a proposition", async () => {
  const names = Array.from({ length: 24 }, (_, i) => "Node " + String(i).padStart(2, "0"));
  const db = graph(
    names,
    names.slice(1).map((n, i) => n + " > " + names[Math.floor(i / 3)]),
    (i) => (i % 3 ? "one" : "two"),
  );
  const { page, canvas, rest, trace, box, shot, close } = await open(db, {
    settings: { sources: true },
    hash: "#/graph/" + id("Node 07"),
  });
  await page.getByRole("heading", { name: "Node 07" }).waitFor();
  const linked = await rest();
  const width = (await canvas.boundingBox()).width;
  const at = locate(linked, "Node 07");
  assert.ok(Math.abs(at.x - width / 2) < 2 && Math.abs(at.y - box.height / 2) < 2, "it opens in the middle");
  assert.equal(at.color, "#339cff", "the open proposition is marked");
  const colours = new Set(big(linked.dots).map((d) => d.color));
  assert.deepEqual([...colours].sort(), ["#339cff", "#e07b77", "#ecae68"], "each source has a colour");
  await page.locator(".fa-legend", { hasText: "Source two" }).waitFor();
  await shot("graph-linked");
  // Another one picked in the panel eases into the middle too.
  await page.locator(".fa-detail").getByRole("button", { name: "Node 02" }).click();
  await page.getByRole("heading", { name: "Node 02" }).waitFor();
  await page.waitForTimeout(900);
  assert.ok(Math.abs(locate(await trace(), "Node 02").x - width / 2) < 2);
  await page.keyboard.press("Escape");
  await page.getByRole("combobox", { name: "Search propositions" }).fill("node 1");
  await page.waitForTimeout(1000);
  const found = await trace();
  for (const l of found.labels) assert.equal(l.alpha > 0.9, l.name.startsWith("Node 1"), l.name);
  await page.getByRole("button", { name: "Clear search" }).click();
  await page.waitForTimeout(1000);
  assert.ok((await trace()).dots.every((d) => d.alpha > 0.4));
  await page.getByRole("button", { name: "Group by source" }).click();
  await page.waitForTimeout(100);
  assert.ok(
    big((await trace()).dots).every((d) => d.color === "#b3b3b3"),
    "without grouping, nodes share a colour",
  );
  assert.equal(await page.locator(".fa-legend").count(), 0);
  await close();
});

await test("a large graph moves the same in a worker as on the page", async () => {
  let s = 5;
  const rand = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const names = Array.from({ length: 1100 }, (_, i) => "P" + i);
  const db = graph(
    names,
    names.slice(1).map((n, i) => {
      const [a, b] = [0, 0].map(() => names[Math.floor(rand() * rand() * (i + 1))]);
      return n + (i % 5 === 0 && a !== b ? " + " + a + " > " + b : " > " + a);
    }),
  );
  const far = await open(db);
  await far.count(1100, 1099);
  assert.equal(far.page.workers().length, 1);
  const near = await open(db, { init: () => delete window.Worker });
  assert.equal(near.page.workers().length, 0);
  const [a, b] = [await far.rest(), await near.rest()];
  assert.equal(a.dots.length, b.dots.length);
  assert.ok(Math.max(...a.dots.map((d, i) => distance(d, b.dots[i]))) < 0.01, "both settle in the same places");
  // The node under the pointer never lags behind the worker.
  const { page, box } = far;
  const start = a.dots[0];
  await page.mouse.move(box.x + start.x, box.y + start.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + start.x + i * 10, box.y + start.y + i * 6);
  await page.waitForTimeout(300);
  assert.ok(distance((await far.trace()).dots[0], { x: start.x + 80, y: start.y + 48 }) < 1);
  await page.mouse.up();
  await page.mouse.move(1, 1);
  assert.ok(distance((await far.rest()).dots[0], { x: start.x + 80, y: start.y + 48 }) > 2);
  assert.equal(page.workers().length, 1);
  await far.close();
  await near.close();
});

await test("it moves like the original graph, frame by frame", async () => {
  const { page, close } = await open(graph(original.names, original.chains), {
    init: steady,
    settings: { arrows: false },
    viewport: { width: 1446, height: 865 },
  });
  const fade = await page.evaluate(async () => {
    const { frames, pointer, seen } = window.feel;
    await frames(340);
    const hub = seen().dots[0];
    pointer("pointermove", hub.x, hub.y, 0);
    const lowest = [];
    for (let i = 0; i < 31; i++) {
      await frames();
      lowest.push(Math.min(...seen().dots.map((d) => d.alpha)));
    }
    return lowest;
  });
  const same = (got, want, by, what) => assert.ok(Math.abs(got - want) <= by, `${what}: ${got}, was ${want}`);
  for (const [f, want] of Object.entries(original.fade)) same(fade[f], want, 0.01, "fade at frame " + f);
  const track = await scriptedDrag(page);
  const from = locate(track[0], "Alpha");
  for (const [f, places] of Object.entries(original.drag))
    places.forEach(([x, y], i) => {
      const at = locate(track[f], original.names[i]);
      const off = distance({ x: at.x - from.x, y: at.y - from.y }, { x, y });
      assert.ok(off < 1.5, `${original.names[i]} is ${off.toFixed(1)}px off at frame ${f}`);
    });
  // Neighbours answer at once; they don't wait for the graph to warm up.
  assert.ok(distance(locate(track[6], "Beta"), locate(track[0], "Beta")) > 1.5);
  assert.ok(distance(locate(track[15], "Delta"), locate(track[0], "Delta")) > 15);
  const { zoom, pan } = await page.evaluate(async () => {
    const { frames, pointer, wheel, seen } = window.feel;
    await frames(340);
    const zoom = [],
      pan = [];
    for (const by of [-240, 240]) {
      wheel(355, 325, by);
      for (let i = 0; i < 60; i++) {
        await frames();
        zoom.push(seen().dots[0].r);
      }
    }
    pointer("pointerdown", 3, 300);
    for (let i = 1; i <= 66; i++) {
      if (i <= 6) pointer("pointermove", 3 + i * 9, 300 + i * 4);
      if (i === 7) pointer("pointerup", 57, 324, 0);
      await frames();
      pan.push(seen().dots[0].x);
    }
    return { zoom, pan };
  });
  for (const [f, want] of Object.entries(original.zoom)) same(zoom[f], want, 0.03, "zoom at frame " + f);
  for (const [f, want] of Object.entries(original.pan)) same(pan[f] - pan[0], want, 0.5, "pan at frame " + f);
  await close();
});

await test("dragging in a large graph feels the same from the worker", async () => {
  const names = Array.from({ length: 1050 }, (_, i) => "P" + i);
  const db = graph(
    names,
    names.slice(1).map((n, i) => n + " > " + names[Math.floor(i / 4)]),
  );
  const drag = async (init, workers) => {
    const { page, close } = await open(db, { init, settings: { arrows: false } });
    await page.evaluate(async () => {
      await window.feel.frames(340);
      window.feel.wheel(500, 400, 200); // room, so that nothing leaves the screen
      await window.feel.frames(60);
    });
    assert.equal(page.workers().length, workers);
    const track = await scriptedDrag(page);
    await close();
    return track.map((t) => t.dots);
  };
  const near = await drag(`delete window.Worker; (${steady})()`, 0);
  const far = await drag(steady, 1);
  let held = 0,
    rest = 0,
    count = 0;
  for (let f = 0; f <= 40; f++) held = Math.max(held, distance(near[f][0], far[f][0]));
  for (let f = 0; f < 160; f++)
    near[f].forEach((d, i) => {
      if (!i) return;
      rest += distance(d, far[f + 1][i]);
      count++;
    });
  assert.ok(held < 0.01, "the dragged node is under the pointer in every frame");
  assert.ok(rest / count < 0.05, "the others move the same, a frame later: " + rest / count);
  assert.ok(
    near[40].some((d, i) => i && distance(d, near[0][i]) > 20),
    "and they do move",
  );
});

await test("touch: pinch, drag, coast, long press and sheets", async () => {
  const names = ["Index", "Ay", "Bee", "Sea", ...Array.from({ length: 10 }, (_, i) => "Page " + i)];
  const db = graph(
    names,
    names.slice(1).map((n) => n + " > Index"),
  );
  const { page, canvas, box, button, trace, rest, shot, close } = await open(db, { phone: true });
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...points) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map(([x, y, id = 1]) => ({
        x: x + box.x,
        y: y + box.y,
        id,
        radiusX: 6,
        radiusY: 6,
        force: 0.8,
      })),
    });
  const hub = async () => (await trace()).dots.filter((d) => d.r > 1).sort((a, b) => b.r - a.r)[0];
  await rest();
  for (const name of ["Graph settings", "Fit graph to view", "Group by source", "Zoom in", "Zoom out"]) {
    const b = await button(name).boundingBox();
    assert.ok(b.width >= 43 && b.height >= 43, name + " is a large target");
  }
  const start = await hub();
  await button("Zoom in").tap();
  await page.waitForTimeout(600);
  assert.ok(Math.abs(((await hub()).r / start.r) ** 2 - 1.4) < 0.01);
  await button("Fit graph to view").tap();
  await page.waitForTimeout(100);
  const fitted = await hub();
  const left = fitted.x - 52,
    right = fitted.x + 52;
  await touch("touchStart", [left, fitted.y, 1], [right, fitted.y, 2]);
  for (let i = 1; i <= 6; i++) await touch("touchMove", [left - i * 4, fitted.y, 1], [right + i * 4, fitted.y, 2]);
  await page.waitForTimeout(80);
  const pinched = await hub();
  assert.ok(Math.abs((pinched.r / fitted.r) ** 2 - 1.46) < 0.03, "a pinch scales");
  assert.ok(distance(pinched, fitted) < 4, "around the fingers");
  await touch("touchEnd");
  assert.equal(await page.evaluate(() => location.hash), "#/graph", "a pinch opens nothing");
  await button("Fit graph to view").tap();
  await page.waitForTimeout(100);
  const held = await hub();
  await touch("touchStart", [held.x, held.y]);
  for (let i = 1; i <= 5; i++) await touch("touchMove", [held.x + 9 * i, held.y + 5 * i]);
  await page.waitForTimeout(50);
  assert.ok(distance(await hub(), { x: held.x + 45, y: held.y + 25 }) < 3, "a node follows the fingertip");
  await touch("touchEnd");
  await rest();
  assert.equal(await page.evaluate(() => location.hash), "#/graph");
  await button("Fit graph to view").tap();
  await page.waitForTimeout(100);
  await touch("touchStart", [26, 90]);
  for (let i = 1; i <= 5; i++) await touch("touchMove", [26 + 4 * i, 90 + 4 * i]);
  await touch("touchEnd");
  const coasting = await hub();
  await page.waitForTimeout(250);
  assert.ok((await hub()).x > coasting.x + 1, "a quick swipe coasts");
  await button("Fit graph to view").tap();
  await page.waitForTimeout(100);
  const target = await hub();
  await touch("touchStart", [target.x, target.y]);
  await page.waitForTimeout(810);
  await touch("touchEnd");
  const actions = page.getByRole("dialog", { name: "Index" });
  await actions.getByRole("button", { name: "Ask about this" }).waitFor();
  assert.equal(await page.getByRole("menu").count(), 0, "one menu, not two");
  await shot("phone-graph-actions");
  await actions.getByRole("button", { name: "Close graph actions" }).tap();
  assert.equal(await page.evaluate(() => location.hash), "#/graph", "letting go of a long press opens nothing");
  await button("Graph settings").tap();
  const settings = page.getByRole("dialog", { name: "Graph settings" });
  await settings.getByRole("button", { name: "Forces" }).tap();
  await shot("phone-graph-settings");
  const grip = await settings.locator(".fa-graph-grip").boundingBox();
  const gx = grip.x + 90 - box.x,
    gy = grip.y + 12 - box.y;
  await touch("touchStart", [gx, gy]);
  for (let i = 1; i <= 8; i++) await touch("touchMove", [gx, gy + i * 15]);
  await touch("touchEnd");
  await settings.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 844, height: 390 });
  await button("Graph settings").tap();
  await settings.waitFor();
  assert.ok(
    await settings.evaluate(
      (el) => el.getBoundingClientRect().height <= innerHeight && el.scrollWidth <= el.clientWidth + 1,
    ),
  );
  await settings.getByRole("button", { name: "Close graph settings" }).tap();
  await page.setViewportSize({ width: 390, height: 844 });
  await button("Fit graph to view").tap();
  await page.waitForTimeout(150);
  const tapped = await hub();
  await page.touchscreen.tap(box.x + tapped.x, box.y + tapped.y);
  await page.getByRole("heading", { name: "Index" }).waitFor();
  await page.waitForTimeout(700);
  assert.ok(
    (await hub()).y < (await page.locator(".fa-detail").boundingBox()).y - box.y,
    "it isn't left under the sheet",
  );
  assert.ok(await canvas.isVisible());
  await close();
});

await browser.close();
server.close();
const passed = results.filter(Boolean).length;
console.log("\n" + passed + " of " + results.length + " passed");
process.exit(passed === results.length ? 0 : 1);
