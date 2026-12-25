// The stand-in app in a browser, with pages put straight into a chat.
// BROWSER=<path to Chrome or Playwright's Firefox> runs the same tests there.
// Playwright turns Firefox's site isolation off; this puts it back as shipped.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, firefox } from "playwright-core";
import { sealPage } from "../page.ts";
import { newInteractiveId } from "../store.ts";
import { ACCOUNT, parts, serve } from "./app.mjs";
import { executablePath } from "./browser.mjs";
import { buildPage } from "./build.mjs";
import { clientFor } from "./script.mjs";

export async function openApp({ args = [], client = clientFor(), ...options } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "interactive-page-"));
  await buildPage(dir);
  const app = parts({ client, ...options });
  const site = await serve({ dir, app });
  const path = process.env.BROWSER;
  const browser = path?.includes("firefox") ? await firefox.launch({ executablePath: path, firefoxUserPrefs: { "fission.webContentIsolationStrategy": 1, "fission.autostart": true } }) : await chromium.launch({ executablePath: path || executablePath, args: ["--no-sandbox", ...args] });
  /** Puts pages into a chat as a finished reply. Raw html skips sealing. */
  async function seed(...pages) {
    const chat = await app.chats.create(ACCOUNT, "Test");
    const interactives = [];
    for (const p of pages) {
      const { title = "Test page", html, sealed } = typeof p === "string" ? { html: p } : p;
      const page = await app.store.add(ACCOUNT, { id: newInteractiveId(), chatId: chat.id, kind: "page", title, html: sealed ?? sealPage(html), facts: [], checks: [] });
      interactives.push({ id: page.id, version: page.version, title, kind: "page" });
    }
    await app.chats.append(ACCOUNT, chat.id, { role: "assistant", text: interactives.map((i) => `Before\n\n[[${i.id}]]\n\nAfter`).join("\n\n"), interactives });
    return { chatId: chat.id, interactives };
  }
  const url = (chatId, theme = "dark") => `${site.origin}/?loader=${encodeURIComponent(site.loaderUrl)}&theme=${theme}${chatId ? "&chat=" + chatId : ""}`;
  async function show({ chatId, context, width = 900, height = 800, theme, touch } = {}) {
    context ??= await browser.newContext({ viewport: { width, height }, ...(touch ? { hasTouch: true, isMobile: true } : {}) });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.errors = [];
    page.on("pageerror", (e) => page.errors.push(e.message));
    await page.goto(url(chatId, theme));
    return page;
  }
  const frameOf = async (page, n = 0) => {
    const handle = await page.locator(".ia-frame[data-ready] iframe").nth(n).elementHandle();
    return handle.contentFrame();
  };
  return { app, site, browser, seed, show, frameOf, async close() {
    await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))]);
    site.close();
    rmSync(dir, { recursive: true, force: true });
  } };
}
/** Whether the app answers within the time given. */
export const answers = (page, ms) => Promise.race([page.evaluate(() => true), new Promise((r) => setTimeout(() => r(false), ms))]);
/** Presses Tab until the element in the page's frame has the focus. */
export async function tabTo(page, frame, selector) {
  for (let n = 0; n < 40; n++) {
    await page.keyboard.press("Tab");
    if (await frame.evaluate((s) => document.hasFocus() && !!document.activeElement?.matches(s), selector)) return page.waitForTimeout(100); // as quick as a person
  }
  throw Error("Tab never reached " + selector);
}
