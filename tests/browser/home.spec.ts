// The home page: who gets it and where, that its parts work and ask the server
// for nothing, and that nothing on it moves when they arrive.
import type { Page } from "@playwright/test";
import { noOverflow } from "../support/app";
import { expect, readThrough, test } from "../support/visitor";

const claim = "An AI teacher that finds the lemma you are missing";
const title = (page: Page) => page.getByRole("heading", { level: 1 });
const card = (page: Page) => page.locator("[data-question-card]");
const down = (page: Page) => page.getByRole("button", { name: "Down" });
const idea = (page: Page) => page.getByRole("group", { name: "The chosen idea" });
const tall = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight);
const chain = ["Convergence of gradient descent", "Descent lemma", "Fundamental theorem of calculus", "Mean value theorem", "Rolle’s theorem", "Extreme value theorem", "Bolzano–Weierstrass theorem", "Least upper bounds", "Dedekind cuts", "ℚ, the rational numbers", "ℤ, the integers", "ℕ, the natural numbers", "The empty set"];

test("is what someone who isn't signed in gets, and the sign-in page everywhere else", async ({ visit, site }) => {
  for (const at of ["/", "/home"]) {
    const { page } = await visit(at);
    await expect(title(page)).toHaveText(claim);
    await expect(page).toHaveTitle("Learnbetter · " + claim);
    // The page is the same at both, and says which address is its own.
    await expect(page.locator("link[rel=canonical]")).toHaveAttribute("href", /^http:\/\/127\.0\.0\.1:\d+\/?$/);
    await expect(page.getByRole("heading", { name: "Learnbetter is invite-only" })).toBeAttached();
    for (const link of await page.getByRole("link", { name: "Sign in" }).all()) await expect(link).toHaveAttribute("href", "/auth/login");
    await expect(page.getByRole("link", { name: "Open Learnbetter" })).toHaveCount(0);
  }
  const signIn = async (at: string, signedIn?: "over") => {
    const { page } = await visit(at, { signedIn });
    await expect(title(page), at).toHaveText("Welcome to Learnbetter");
    expect(page.url(), at).toBe(site.origin + "/auth/login");
  };
  for (const at of ["/graph", "/library", "/settings/usage", "/c/c_000000000000"]) await signIn(at);
  // Someone who was signed in knows what this is.
  for (const at of ["/", "/graph"]) await signIn(at, "over");
});

test("signed in, / is the app and /home is still there", async ({ visit, open }) => {
  const { ui, page: app } = await open();
  await expect(ui.message).toBeVisible();
  await expect(app).toHaveTitle("New chat · Learnbetter");
  const { page } = await visit("/home", { signedIn: true });
  await expect(title(page)).toHaveText(claim);
  await expect(page.getByText(/invite-only/i)).toHaveCount(0);
  for (const link of await page.getByRole("link", { name: "Open Learnbetter" }).all()) await expect(link).toHaveAttribute("href", "/");
});

test("a shared link shows its title, its words and a picture that exists", async ({ visit, site }) => {
  const { page } = await visit("/");
  const says = (name: string) => page.locator(`meta[property="${name}"], meta[name="${name}"]`).getAttribute("content");
  expect(await says("og:title")).toBe("Learnbetter · " + claim);
  expect(await says("og:description")).toBe(await says("description"));
  expect(await says("twitter:card")).toBe("summary_large_image");
  const picture = await page.request.get((await says("og:image"))!);
  expect(new URL(picture.url()).origin).toBe(site.origin);
  expect(picture.headers()["content-type"]).toBe("image/png");
  const png = await picture.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
});

for (const [size, o] of [
  ["a large desktop", { width: 2550, height: 1450 }],
  ["a desktop", {}],
  ["a tablet", { width: 820, height: 1180 }],
  ["a phone", { phone: true }],
  ["a small phone", { phone: true, width: 340, height: 700 }],
] as const)
  test("nothing moves when its parts arrive, on " + size, async ({ visit }) => {
    const { page } = await visit("/home", {
      ...o,
      before: (page) =>
        page.addInitScript(() => {
          // Until the test says so, nothing is told that it is near the window.
          const waiting: (() => void)[] = [];
          let told = false;
          (window as any).__near = () => {
            told = true;
            waiting.forEach((go) => go());
          };
          window.IntersectionObserver = class extends IntersectionObserver {
            observe(el: Element) {
              if (told) super.observe(el);
              else waiting.push(() => super.observe(el));
            }
          };
        }),
    });
    // The graph is the one part with words under it that aren't there before, below 1100 px.
    const upTo = (page: Page) => page.evaluate(() => [...document.querySelectorAll("main > section")].slice(0, innerWidth < 1100 ? 4 : 9).map((el) => Math.round(el.getBoundingClientRect().top + scrollY)));
    const before = await upTo(page);
    await page.evaluate(() => (window as any).__near());
    await readThrough(page);
    const after = await upTo(page);
    after.forEach((y, i) => expect(Math.abs(y - before[i]), "part " + i + " of the page").toBeLessThanOrEqual(2));
    await noOverflow(page);
  });

test("its question is answered on the page itself, and the day's ring counts it", async ({ visit }) => {
  const { page, asked } = await visit("/");
  await readThrough(page);
  const ring = page.getByText(/^\d left today\.$/);
  await expect(ring).toHaveText("4 left today.");
  const before = await tall(page);
  for (const [choice, sure, says] of [
    ["Yes, that is the fundamental theorem", 90, "Not quite, and you were 90 % sure"],
    ["Yes, that is the fundamental theorem", 40, "You were 40 % sure, and right to have doubts"],
    ["Only if F′ is continuous", 80, "Continuity is enough, but it isn’t needed"],
    ["Only if F′ is Riemann integrable", 30, "Yes, and you were only 30 % sure"],
    ["Only if F′ is Riemann integrable", 95, "Yes. And it can fail"],
    ["I don't know", undefined, "Then start with what you do know"],
  ] as const) {
    const index = ["Yes", "Only if F′ is c", "Only if F′ is R", "I don't"].findIndex((start) => choice.startsWith(start));
    await card(page).locator("label", { has: page.getByRole("radio") }).nth(index).click();
    if (sure !== undefined) await page.getByRole("slider", { name: "How sure are you?" }).fill(String(sure));
    await page.getByRole("button", { name: "Submit answer" }).click();
    await expect(page.getByRole("status").filter({ hasText: says })).toBeVisible();
    await expect(ring).toHaveText("3 left today.");
    expect(await tall(page), "the page's height after “" + choice + "”").toBe(before);
    await page.getByRole("button", { name: "Try another answer" }).click();
    await expect(card(page).getByRole("radio").first()).toBeFocused();
  }
  await expect(ring).toHaveText("4 left today.");
  expect(asked).toEqual([]);
});

test("one can walk down the graph's line, and leave it", async ({ visit }) => {
  const { page, asked } = await visit("/home");
  await readThrough(page);
  for (const [i, name] of chain.entries()) {
    await expect(idea(page).getByRole("heading")).toHaveText(name);
    await expect(idea(page)).toContainText(`${i + 1} of 13`);
    await expect(idea(page).locator(".katex-error")).toHaveCount(0);
    if (i < 12) await down(page).click();
  }
  await expect(down(page)).toBeDisabled();
  await page.getByRole("button", { name: "Up" }).click();
  await expect(idea(page).getByRole("heading")).toHaveText(chain[11]);
  await idea(page).getByRole("button", { name: "Axiom of infinity" }).click();
  await expect(idea(page).getByRole("heading")).toHaveText("Axiom of infinity");
  await page.getByRole("button", { name: "Back to the line" }).click();
  await expect(idea(page).getByRole("heading")).toHaveText(chain[0]);
  expect(asked).toEqual([]);
});

test("the graph answers the pointer, and the keyboard alone does as well", async ({ visit }) => {
  const { page } = await visit("/home");
  await readThrough(page);
  const canvas = page.locator(".graph-lit");
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  const drawn = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
  const before = await drawn();
  // Somewhere on this line there is an idea to point at.
  const found = async () => {
    for (let x = 0.2; x < 0.5; x += 0.004) {
      await page.mouse.move(box.x + box.width * x, box.y + box.height * 0.5);
      if ((await canvas.evaluate((el) => (el as HTMLElement).style.cursor)) === "pointer") return true;
    }
  };
  expect(await found()).toBe(true);
  await expect.poll(drawn).not.toBe(before);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.getByRole("button", { name: "Back to the line" })).toBeVisible();

  await page.getByRole("button", { name: "Back to the line" }).focus();
  await page.keyboard.press("Enter");
  await expect(idea(page).getByRole("heading")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(idea(page).getByRole("button", { name: "Descent lemma" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(idea(page).getByRole("heading", { name: "Descent lemma" })).toBeFocused();
  for (let i = 0; i < 14; i++) await down(page).press("Enter");
  await expect(idea(page).getByRole("heading")).toHaveText("The empty set");
  await expect(down(page)).toBeFocused();
});

test("the graph's data is fetched once one is near it", async ({ visit }) => {
  const { page } = await visit("/home");
  const has = () => page.evaluate(async () => {
    const files = performance.getEntriesByType("resource").map((e) => e.name).filter((n) => /\.js$/.test(n));
    return (await Promise.all(files.map((f) => fetch(f, { cache: "force-cache" }).then((r) => r.text())))).some((t) => t.includes("Bolzano–Weierstrass theorem") && t.includes("Nielsen–Schreier theorem"));
  });
  await page.waitForLoadState("networkidle");
  expect(await has()).toBe(false);
  await readThrough(page);
  expect(await has()).toBe(true);
});

test("reads well without scripts", async ({ visit }) => {
  for (const o of [{}, { phone: true }]) {
    const { page } = await visit("/", { ...o, scripts: "off" });
    for (const text of ["Yes, that is the fundamental theorem", "never asked again", "What you could prove tomorrow"]) await expect(page.getByText(text)).toBeVisible();
    await page.getByText("The line as a list").click();
    for (const name of chain) await expect(page.locator(".home-chain").getByText(name, { exact: true })).toBeVisible();
    await noOverflow(page);
  }
});

test("has one main part, one title, and names for what can be operated", async ({ visit }) => {
  const { page } = await visit("/home");
  await readThrough(page);
  for (const part of ["banner", "main", "contentinfo"] as const) await expect(page.getByRole(part)).toHaveCount(1);
  await expect(title(page)).toHaveCount(1);
  // No level is left out on the way down.
  const levels = await page.locator("h1, h2, h3, h4").evaluateAll((all) => all.map((el) => Number(el.tagName[1])));
  levels.forEach((level, i) => expect(level, "heading " + i).toBeLessThanOrEqual((levels[i - 1] ?? 0) + 1));
  const nameless = await page.locator("a, button, input, [role=button], [role=slider]").evaluateAll((all) =>
    all.filter((el) => {
      const labels = (el as HTMLInputElement).labels;
      return el.checkVisibility() && !(el.textContent?.trim() || el.getAttribute("aria-label") || labels?.length || el.closest("[aria-hidden=true]"));
    }).map((el) => el.outerHTML.slice(0, 120)),
  );
  expect(nameless).toEqual([]);
  await expect(page.getByRole("img", { name: /^A lesson called Why gradient descent converges/ })).toBeVisible();
});
