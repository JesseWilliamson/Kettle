// Someone who isn't signed in, on the two pages outside the app. Nothing is
// mocked: `asked` lists what a page wants from the server beside its own files,
// and a test that signs in answers those requests itself, with `answer`.
import { type Page, type Request, type Route } from "@playwright/test";
import { expect, phoneSize, test as app } from "./app";

export { expect };

export type VisitOptions = {
  phone?: boolean;
  width?: number;
  height?: number;
  theme?: "light" | "dark";
  /** "reduce" unless a test is about what moves. */
  motion?: "reduce" | "no-preference";
  /** "over": they were, until the sign-in ran out. */
  signedIn?: boolean | "over";
  /** "off": the page as it is without scripts. */
  scripts?: "off";
  /** Before the page is opened. */
  before?: (page: Page) => Promise<unknown>;
  allowErrors?: RegExp[];
};

export const test = app.extend<{ visit: (at: string, o?: VisitOptions) => Promise<{ page: Page; asked: string[] }> }>({
  visit: async ({ browser, site }, use) => {
    const errors: string[] = [];
    const ending: (() => Promise<void>)[] = [];
    await use(async (at, o = {}) => {
      const { width, height } = o.phone ? phoneSize : { width: 1360, height: 860 };
      const context = await browser.newContext({
        viewport: { width: o.width ?? width, height: o.height ?? height },
        isMobile: o.phone,
        hasTouch: o.phone,
        colorScheme: o.theme ?? "dark",
        reducedMotion: o.motion ?? "reduce",
        javaScriptEnabled: o.scripts !== "off",
      });
      ending.push(() => context.close());
      if (o.signedIn)
        await context.addCookies([{ name: "__Secure-neon-auth.session_token", value: o.signedIn === "over" ? "over" : "test", domain: "127.0.0.1", path: "/", secure: true }]);
      const page = await context.newPage();
      const asked: string[] = [];
      page.on("request", (r) => {
        const { origin, pathname, protocol } = new URL(r.url());
        if (protocol === "data:" || protocol === "blob:" || r.resourceType() === "document") return;
        if (origin !== site.origin || !/^\/(_next\/static|excalidraw\/fonts|images)\/|^\/icon\.svg$/.test(pathname)) asked.push(r.method() + " " + r.url().replace(site.origin, ""));
      });
      const report = (text: string) => o.allowErrors?.some((a) => a.test(text)) || errors.push(text);
      page.on("pageerror", (e) => report(e.message));
      page.on("console", (m) => m.type() === "error" && report(m.text()));
      await o.before?.(page);
      await page.goto(site.origin + at);
      await page.getByRole("heading", { level: 1 }).waitFor();
      return { page, asked };
    });
    for (const end of ending) await end();
    expect(errors, "errors in the page").toEqual([]);
  },
});

/** Answers a sign-in request, once `until` says so, and keeps what was sent. */
export async function answer(page: Page, path: "/auth/code" | "/auth/social" | "/auth/verify", status: number, body: object = {}, until?: Promise<unknown>) {
  const sent: unknown[] = [];
  const one = async (route: Route, request: Request) => {
    sent.push(request.postDataJSON());
    await until;
    await route.fulfill({ status, json: body });
  };
  // The newest answer to a path is the one that counts.
  await page.route("**" + path, one);
  return sent;
}

/** Goes down the home page as someone reading it would, until all of it is there. */
export async function readThrough(page: Page) {
  await page.locator("[data-question-card]").waitFor();
  for (const part of await page.locator("main h2, main [role=img], .home-room").all()) await part.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  // The six sketches and the one at the top.
  for (const part of await page.locator("main [role=img].relative").all()) {
    await part.scrollIntoViewIfNeeded();
    await part.locator("canvas[data-drawn]").waitFor({ timeout: 15_000 });
  }
  await page.locator(".dg-stage svg").waitFor();
  await page.locator(".pw-map svg").first().waitFor();
}
