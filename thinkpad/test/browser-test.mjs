// The thinkpad in a real browser: drawn on with a pointer and with touch.
// SHOTS=<folder> saves screenshots.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { chromium } from "playwright-core";
import binary from "@sparticuz/chromium";
import { buildPage } from "./build.mjs";
import { checkDrawing } from "../server/drawings.ts";

const origin = "https://pad.test";
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" };
const policy =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src data: blob:; connect-src 'self'";
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const dir = mkdtempSync(join(tmpdir(), "thinkpad-"));
let browser;
before(async () => {
  await buildPage(dir);
  browser = await chromium.launch({ executablePath: await binary.executablePath(), args: ["--no-sandbox"] });
});
after(async () => {
  await browser?.close();
  rmSync(dir, { recursive: true, force: true });
});

async function open({ width = 1280, height = 820, touch = false, theme = "dark" } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  const errors = [];
  const net = { down: null, asked: [] };
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    net.asked.push(url.href);
    if (url.origin !== origin) {
      errors.push("asked " + url.origin);
      return route.abort();
    }
    if (net.down?.test(url.pathname)) return route.abort();
    const file = join(dir, url.pathname === "/" ? "index.html" : url.pathname);
    if (!existsSync(file)) return route.fulfill({ status: 404 });
    return route.fulfill({ body: readFileSync(file), contentType: types[extname(file)], headers: { "content-security-policy": policy } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/ERR_FAILED|Refused to load the font .https:..esm.sh/.test(m.text()) && errors.push(m.text()));
  await page.goto(origin + "/?theme=" + theme);
  const pad = {
    page,
    context,
    errors,
    net,
    shot: (name) => shots && page.screenshot({ path: join(shots, name + ".png") }),
    async start() {
      await page.getByRole("button", { name: "Thinkpad" }).click();
      await page.locator(".excalidraw canvas.interactive").waitFor();
      await page.waitForTimeout(300);
    },
    // Draws through points given as fractions of the canvas.
    async stroke(points, steps = 8) {
      const box = await page.locator(".pad-body").boundingBox();
      const at = ([x, y]) => [box.x + x * box.width, box.y + y * box.height];
      if (touch) {
        const cdp = (pad.cdp ??= await context.newCDPSession(page));
        const send = (type, p) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] });
        await send("touchStart", at(points[0]));
        for (let i = 1; i < points.length; i++)
          for (let s = 1; s <= steps; s++) {
            const [a, b] = [at(points[i - 1]), at(points[i])];
            await send("touchMove", [a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps]);
          }
        await send("touchEnd");
        return;
      }
      await page.mouse.move(...at(points[0]));
      await page.mouse.down();
      for (const p of points.slice(1)) await page.mouse.move(...at(p), { steps });
      await page.mouse.up();
    },
    async block() {
      await pad.stroke([[0.35, 0.45], [0.55, 0.45], [0.55, 0.62], [0.35, 0.62], [0.35, 0.45]]);
      await pad.stroke([[0.45, 0.62], [0.45, 0.85]]);
    },
    thumbs: () => page.locator(".pad-foot .drawing-thumb").count(),
    async wait(n) {
      await page.waitForFunction((n) => document.querySelectorAll(".pad-foot .drawing-thumb").length === n, n);
    },
  };
  return pad;
}
const done = async ({ errors, context }) => {
  assert.deepEqual(errors, []);
  await context.close();
};
const turnOf = (page) => page.evaluate(() => window.turn);

test("Draw, see what goes, send it, and open it large in the chat", async () => {
  const pad = await open();
  const { page, net } = pad;
  assert(!net.asked.some((u) => /Editor/.test(u)), "the editor isn't loaded with the page");
  await pad.shot("wide-closed");
  await pad.start();
  await pad.shot("wide-empty");
  await pad.block();
  await pad.wait(1);
  await page.waitForTimeout(3000);
  // A wrong arrow, left standing for a while, then rubbed out and redrawn.
  await pad.stroke([[0.55, 0.53], [0.7, 0.53]]);
  await page.waitForTimeout(3400);
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(400);
  await pad.stroke([[0.35, 0.53], [0.12, 0.53]]);
  await pad.wait(2);
  await pad.shot("wide-drawn");
  assert.match(await page.locator(".pad-foot").innerText(), /Finished drawing and 1 earlier version/);
  await page.locator(".pad-foot").getByRole("button", { name: /View: After/ }).click();
  await page.getByRole("dialog").waitFor();
  await page.waitForTimeout(250);
  await pad.shot("viewer-draft");
  await page.keyboard.press("ArrowRight");
  await page.getByRole("dialog").getByRole("heading", { name: "Finished drawing" }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Submit answer" }).click();
  await page.locator(".drawing-card").waitFor();
  assert.equal(await page.locator(".pad").count(), 0);
  const turn = await turnOf(page);
  assert.equal(turn.images.length, 2);
  assert.deepEqual(turn.images.map((i) => i.change), ["erased", undefined]);
  // The server's own check accepts what the browser made.
  const checked = checkDrawing(turn);
  assert(checked.scene.length && checked.images.every((i) => Math.max(i.w, i.h) <= 1568));
  await page.waitForTimeout(200);
  await pad.shot("wide-sent");
  await page.getByRole("button", { name: "Open your drawing, with 1 earlier version" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Continue from this drawing" }).waitFor();
  await page.waitForTimeout(250);
  await pad.shot("viewer-sent");
  await page.getByRole("button", { name: "Continue from this drawing" }).click();
  await page.locator(".excalidraw canvas.interactive").waitFor();
  await pad.wait(1);
  await done(pad);
});

test("Earlier versions can be left out, and stay left out", async () => {
  const pad = await open();
  const { page } = pad;
  await pad.start();
  await pad.block();
  await page.waitForTimeout(3200);
  for (let i = 0; i < 2; i++) await pad.stroke([[0.35, 0.67 + i * 0.05], [0.95, 0.68 + i * 0.05]]);
  await pad.wait(2);
  await page.getByRole("switch", { name: "Include earlier versions" }).click();
  await pad.wait(1);
  await page.getByRole("button", { name: "Done" }).click();
  assert.match(await page.locator(".pad-draft").innerText(), /^Finished drawing\s+Edit/);
  await page.reload();
  await page.locator(".pad-draft").waitFor();
  assert.equal(await page.locator(".pad-draft .drawing-thumb").count(), 1);
  await page.getByRole("button", { name: "Submit answer" }).click();
  await page.locator(".drawing-card").waitFor();
  assert.equal((await turnOf(page)).images.length, 1);
  await done(pad);
});

test("A draft survives closing and reloading; discarding it can be undone", async () => {
  const pad = await open();
  const { page } = pad;
  await pad.start();
  await pad.block();
  // Closed at once: the last stroke is still in it.
  await page.getByRole("button", { name: "Done" }).click();
  await page.locator(".pad-draft .drawing-thumb").waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Thinkpad");
  await page.reload();
  await page.locator(".pad-draft").waitFor();
  await pad.shot("wide-draft");
  await page.getByRole("button", { name: "Edit" }).click();
  await page.locator(".excalidraw canvas.interactive").waitFor();
  await pad.wait(1);
  await page.getByRole("button", { name: "Discard drawing" }).click();
  await page.getByText("Write, sketch or work it out here").waitFor();
  assert.equal(await pad.thumbs(), 0);
  await page.locator(".page-row").getByText("Undo").click();
  await pad.wait(1);
  await page.getByRole("button", { name: "Submit answer" }).click();
  await page.locator(".drawing-card").waitFor();
  assert.equal(await page.locator(".pad-draft").count(), 0);
  await page.reload();
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".pad-draft").count(), 0);
  await done(pad);
});

test("Typed text goes along as text, and hidden features stay hidden", async () => {
  const pad = await open();
  const { page } = pad;
  await pad.start();
  const box = await page.locator(".pad-body").boundingBox();
  await page.keyboard.press("t");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.type("Friction = mg sin θ?");
  await page.getByRole("button", { name: "Submit answer" }).click();
  await page.locator(".drawing-card").waitFor();
  assert.equal((await turnOf(page)).text, "Friction = mg sin θ?");
  await pad.start();
  await page.mouse.click(box.x + 40, box.y + box.height - 90);
  for (const key of ["Shift+?", "0", "9", "Control+Shift+E", "Control+s", "Control+k", "Alt+r"]) await page.keyboard.press(key);
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".excalidraw .Modal, .excalidraw .sidebar").count(), 0);
  for (const hidden of [".main-menu-trigger", ".sidebar-trigger", ".App-toolbar__extra-tools-trigger", ".help-icon"])
    assert.equal(await page.locator(".excalidraw " + hidden).filter({ visible: true }).count(), 0, hidden);
  assert.equal(await page.locator('.excalidraw a[href^="http"]').filter({ visible: true }).count(), 0);
  await done(pad);
});

test("A failed load says so and can be tried again", async () => {
  const pad = await open();
  const { page, net, errors } = pad;
  net.down = /\/assets\/Editor/;
  await page.getByRole("button", { name: "Thinkpad" }).click();
  await page.getByText("The thinkpad didn’t load.").waitFor();
  await pad.shot("wide-failed");
  await page.getByRole("button", { name: "Try again" }).click();
  await page.getByRole("button", { name: "Reload the page" }).waitFor();
  net.down = null;
  await page.getByRole("button", { name: "Reload the page" }).click();
  await page.getByRole("button", { name: "Thinkpad" }).click();
  await page.locator(".excalidraw canvas.interactive").waitFor();
  errors.length = 0;
  await done(pad);
});

for (const width of [390, 320])
  test(`On a ${width} px phone it covers the chat, keeps the question and takes touch`, async () => {
    const pad = await open({ width, height: width === 390 ? 844 : 568, touch: true, theme: width === 390 ? "light" : "dark" });
    const { page } = pad;
    await pad.start();
    assert.equal(await page.locator(".pad").getAttribute("data-mode"), "sheet");
    await page.locator(".pad-question").getByText("A block slides").waitFor();
    await pad.stroke([[0.3, 0.3], [0.7, 0.3], [0.7, 0.5], [0.3, 0.5], [0.3, 0.3]]);
    await pad.stroke([[0.5, 0.5], [0.5, 0.65]]);
    await pad.wait(1);
    await pad.shot("phone-" + width);
    assert.deepEqual(await page.evaluate(() => [scrollX, scrollY, document.documentElement.scrollWidth - innerWidth]), [0, 0, 0]);
    // Nothing in the header, footer or toolbar is cut off.
    const cut = await page.evaluate(() =>
      [...document.querySelectorAll(".pad-head *, .pad-foot *, .pad .App-toolbar button, .pad .App-toolbar label")]
        .filter((el) => el.getBoundingClientRect().width && (el.getBoundingClientRect().right > innerWidth + 1 || el.getBoundingClientRect().left < -1))
        .map((el) => el.className),
    );
    assert.deepEqual(cut, []);
    await page.getByRole("button", { name: "Show the whole question" }).click();
    await page.getByRole("button", { name: "Done" }).click();
    await page.locator(".pad-draft").waitFor();
    await pad.shot(`phone-${width}-draft`);
    await done(pad);
  });
