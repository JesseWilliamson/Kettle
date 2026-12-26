// Playwright fixtures for the signed-in app. Every spec imports `test` and
// `expect` from here:
//
//   test("does something", async ({ open }) => {
//     const { page, db } = await open({ at: "/library" });
//     ...
//   });
//
// `open` starts a fresh browser context on a mock account (account.ts). When the
// test ends, it fails if a page logged an error that `allowErrors` doesn't match.
import { rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, expect, type Page } from "@playwright/test";
import { chromiumPath } from "./browser";
import { account, mock, seed } from "./account";
import { builtPage, nextSite, type Site } from "./site";
import { fakeSpeech, micFlags, speechWav } from "./speech";
import { controls, graphLink } from "./controls";

export { expect, graphLink };

export type OpenOptions = {
  /** The account's data; see account.ts. */
  db?: any;
  /** Which view to start on: "/", "/c/<id>[/<message>]", "/graph[/<id>]", "/library", "/note/<id>", "/settings/<section>". */
  at?: string;
  phone?: boolean;
  width?: number;
  height?: number;
  /** Fake speech recognition: "ok", "denied", "quiet-level", "no-media" or "none". */
  speech?: string;
  reducedMotion?: "reduce" | "no-preference";
  theme?: "light" | "dark" | "system";
  /** The pad beside the chat, which is open unless the person closed it. */
  pad?: "closed";
  /**
   * "flow": timers can be skipped with page.clock while time still passes.
   * "paused": nothing moves until page.clock.runFor().
   */
  clock?: "flow" | "paused";
  /** What the page's clock starts at (with `clock`). */
  now?: number;
  /** Device pixels per CSS pixel. */
  scale?: number;
  /** Runs in the page before its own scripts. */
  init?: (() => void) | string;
  /** Extra or replacement API routes, and scripted replies; see account.ts. */
  routes?: Record<string, any>;
  reply?: (input: any, about: { db: any; chat: any }) => any[] | undefined;
  /** Replies are streamed by the test, event by event, with `stream`. */
  live?: boolean;
  allowErrors?: RegExp[];
};
export type Opened = { page: Page; db: any; ui: ReturnType<typeof controls> };

export const phoneSize = { width: 390, height: 844 };

export const test = base.extend<{ open: (options?: OpenOptions) => Promise<Opened> }, { site: Site; wav: string }>({
  wav: [
    async ({}, use) => {
      const temp = mkdtempSync(join(tmpdir(), "fillament-mic-"));
      await use(speechWav(join(temp, "speech.wav")));
      rmSync(temp, { recursive: true, force: true });
    },
    { scope: "worker" },
  ],
  browser: [
    async ({ playwright, wav }, use) => {
      const browser = await playwright.chromium.launch({
        executablePath: chromiumPath(),
        args: ["--no-sandbox", ...micFlags(wav)],
      });
      await use(browser);
      await browser.close();
    },
    { scope: "worker" },
  ],
  site: [
    async ({}, use) => {
      const site = process.env.TEST_APP === "old" ? await builtPage() : nextSite();
      await use(site);
      await site.close();
    },
    { scope: "worker" },
  ],
  open: async ({ browser, site }, use) => {
    const ending: (() => Promise<void>)[] = [];
    const errors: string[] = [];
    await use(async (o = {}) => {
      const { db = seed(), at = "/", phone, clock } = o;
      const context = await browser.newContext({
        viewport: phone
          ? {
              width: o.width ?? phoneSize.width,
              height: o.height ?? phoneSize.height,
            }
          : { width: o.width ?? 1360, height: o.height ?? 860 },
        deviceScaleFactor: o.scale ?? (phone ? 2 : 1),
        isMobile: phone,
        hasTouch: phone,
        reducedMotion: o.reducedMotion ?? "no-preference",
        locale: "en-AU",
        timezoneId: "Australia/Sydney",
      });
      await context.addCookies([
        { name: "__Secure-neon-auth.session_token", value: "test", domain: "127.0.0.1", path: "/", secure: true },
      ]);
      if (o.speech) await context.addInitScript(fakeSpeech, o.speech);
      if (o.theme) await context.addInitScript(setTheme, { theme: o.theme, account });
      if (o.pad) await context.addInitScript((key) => localStorage.setItem(key, "off"), "slate-user-" + account + ":draw:open");
      await context.grantPermissions(["clipboard-read", "clipboard-write"], {
        origin: site.origin,
      });
      let release = () => {};
      const closed = new Promise<void>((r) => (release = r));
      await mock(context, db, {
        origin: site.origin,
        closed,
        routes: o.routes,
        reply: o.reply,
      });
      const page = await context.newPage();
      const now = o.now ?? Date.now();
      if (clock) await page.clock.install({ time: now - 1000 });
      if (clock === "paused") await page.clock.pauseAt(now);
      if (o.live) await page.addInitScript(liveChat);
      if (o.init) await page.addInitScript(o.init as any);
      const allowed = o.allowErrors ?? [];
      const report = (text: string) => allowed.some((a) => a.test(text)) || errors.push(text);
      page.on("pageerror", (e) => report(e.message));
      page.on("console", (m) => m.type() === "error" && report(m.text()));
      ending.push(async () => {
        if (!page.isClosed()) await fitsWindow(page);
        release();
        await context.close();
      });
      await page.goto(site.origin + site.path(at));
      const main = page.getByRole("main");
      // React shows a page that loads in parts on the next frame, so a paused
      // clock has to be moved for it.
      if (clock === "paused")
        await expect(async () => {
          await page.clock.runFor(20);
          expect(await main.isVisible()).toBe(true);
        }).toPass({ intervals: [20], timeout: 6_000 });
      await main.waitFor();
      return { page, db, ui: controls(page) };
    });
    for (const end of ending) await end();
    expect(errors, "errors in the page").toEqual([]);
  },
});

function setTheme({ theme, account }: { theme: string; account: string }) {
  const key = "slate-user-" + account + ":fillament:appearance";
  if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ theme }));
}
/** Where the app is, whether it keeps its place in the path or the hash. */
export const place = (page: Page) =>
  page.evaluate(() => (location.hash.startsWith("#/") ? location.hash.slice(1) : location.pathname));
export const at = (page: Page, where: string | RegExp) =>
  typeof where === "string" ? expect.poll(() => place(page)).toBe(where) : expect.poll(() => place(page)).toMatch(where);
/** Goes to another view by its address, as following a link in the page does. */
export const go = (page: Page, where: string) =>
  page.evaluate((to) => {
    if (document.querySelector('meta[name="slate-site"]')) location.hash = "#" + to;
    else history.pushState(null, "", to);
  }, where);
/** The page is as tall as the window: only what is inside it scrolls. */
export const fitsWindow = async (page: Page) => {
  const [tall, window] = await page.evaluate(() => [document.documentElement.scrollHeight, innerHeight]);
  expect(tall, "the page's height").toBeLessThanOrEqual(window);
};
/** Nothing is wider than the screen. */
export async function noOverflow(page: Page) {
  const wide = await page.evaluate(() => {
    const w = innerWidth;
    const out: string[] = [];
    for (const el of document.querySelectorAll("body *")) {
      const r = el.getBoundingClientRect();
      if (!r.width || r.right <= w + 1) continue;
      let clipped = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement)
        if (getComputedStyle(p).overflowX !== "visible" && p.getBoundingClientRect().right <= w + 1) {
          clipped = true;
          break;
        }
      if (!clipped) out.push(el.tagName.toLowerCase() + "." + [...el.classList].join(".") + " → " + Math.round(r.right));
    }
    return out.slice(0, 6);
  });
  expect(wide, "content wider than the screen").toEqual([]);
}

function liveChat() {
  const real = window.fetch;
  const text = new TextEncoder();
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.pathname !== "/chat") return real(input, init);
    const body = new ReadableStream({
      start(controller) {
        (window as any).__stream = (event: unknown) =>
          event ? controller.enqueue(text.encode(JSON.stringify(event) + "\n")) : controller.close();
        init?.signal?.addEventListener("abort", () => controller.error(init.signal!.reason));
      },
    });
    return new Response(body, {
      headers: { "Content-Type": "application/x-ndjson" },
    });
  };
}
/** Sends events of the reply under way in a page opened with `live`; null ends it. */
export async function stream(page: Page, ...events: (object | null)[]) {
  await page.waitForFunction(() => (window as any).__stream);
  await page.evaluate((events) => events.forEach((e) => (window as any).__stream(e)), events);
}

/** A chat whose reply has just asked a multiple-choice question. */
export async function quiz(open: (o?: OpenOptions) => Promise<Opened>, options?: OpenOptions) {
  const opened = await open(options);
  const { ui, page } = opened;
  await ui.message.fill("Quiz me on primes");
  await ui.send.click();
  await page.getByRole("radio", { name: /its prime factors are new/ }).waitFor();
  return { ...opened, submit: ui.submit };
}
