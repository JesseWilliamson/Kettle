// Chats with interactive pages, on the mock account.
import { expect, type Frame, type Page } from "@playwright/test";
import { sealPage } from "../../lib/server/interactive/page";
import { iso, seed } from "./account";
import type { OpenOptions } from "./app";

export const chatId = "c_Interactive1";
type Made = { title?: string; html: string };

/** An account whose one chat has a reply with these pages, and their routes. */
export function withPages(...pages: (string | Made)[]): OpenOptions & { db: any } {
  const db: any = seed();
  db.pages = {};
  db.rated = [];
  const interactives = pages.map((p, i) => {
    const { title = "Test page", html } = typeof p === "string" ? { html: p } : p;
    return addPage(db, "i_" + String(i + 1).padStart(12, "0"), 1, html, title);
  });
  db.chats.unshift({
    id: chatId,
    title: "Pages",
    createdAt: iso(),
    updatedAt: iso(),
    messages: [
      { id: "m_ask000000001", role: "user", text: "Show me", at: iso() },
      { id: "m_reply0000001", role: "assistant", at: iso(), text: interactives.map((p) => `Before\n\n[[${p.id}]]\n\nAfter`).join("\n\n"), interactives },
    ],
  });
  return { db, at: "/c/" + chatId, routes: pageRoutes };
}
/** Stores a page, as the server would once it passed its checks. */
export function addPage(db: any, id: string, version: number, html: string, title = "Test page") {
  const ref = { id, version, title, kind: "page" as const };
  (db.pages ??= {})[id + "@" + version] = { ...ref, html: sealPage(html) };
  return ref;
}
const find = (db: any, { id, version }: any) => db.pages[id + "@" + version];
export const pageRoutes: OpenOptions["routes"] = {
  "/v2/interactives/get": (db: any, input: any) => {
    const page = find(db, input);
    return page ? [200, page] : [400, { error: "This page no longer exists." }];
  },
  "/v2/interactives/state": (db: any, input: any) => {
    find(db, input).state = input.state;
    return [200, { ok: true }];
  },
  "/v2/interactives/feedback": (db: any, { id, version, vote, reason }: any) => {
    find(db, { id, version }).vote = vote;
    db.rated.push([vote, reason]);
    return [200, { ok: true }];
  },
};

/** The inside of the nth page, once it is ready (hook: `data-ready`). */
export async function frameOf(page: Page, n = 0): Promise<Frame> {
  const frame = await page.locator(".ia-frame[data-ready] iframe").nth(n).elementHandle({ timeout: 15_000 });
  return (await frame!.contentFrame())!;
}
/** Moves the mouse onto the nth page. While someone writes in the app, that is
    what makes a page take clicks again. */
export async function reach(page: Page, n = 0) {
  await page.locator(".ia-frame[data-ready]").nth(n).waitFor();
  let x = 0;
  await expect(async () => {
    // The message box takes the focus back when a reply ends.
    const frame = page.locator(".ia-frame").nth(n);
    await frame.hover();
    const box = (await frame.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2 + (++x % 9), box.y + box.height / 2);
    await expect(page.locator(".ia-frame iframe").nth(n)).not.toHaveAttribute("inert", { timeout: 200 });
  }).toPass({ timeout: 15_000 });
  return page.frameLocator(".ia-frame iframe >> nth=" + n);
}
/** Whether the app answers within the time given. */
export const answers = (page: Page, ms: number) =>
  Promise.race([page.evaluate(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), ms))]);
/** Presses Tab until the element in the page's frame has the focus. */
export async function tabTo(page: Page, frame: Frame, selector: string) {
  for (let n = 0; n < 60; n++) {
    await page.keyboard.press("Tab");
    // As quick as a person.
    if (await frame.evaluate((s) => document.hasFocus() && !!document.activeElement?.matches(s), selector)) return page.waitForTimeout(100);
  }
  throw Error("Tab never reached " + selector);
}
