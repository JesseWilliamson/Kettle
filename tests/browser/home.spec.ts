// The home page: who gets it and where, that its parts work and ask the server
// for nothing, and that nothing on it moves when they arrive.
import type { Page } from "@playwright/test";
import { noOverflow } from "../support/app";
import { expect, readThrough, test } from "../support/visitor";

const claim = "An AI teacher that asks before it explains";
const title = (page: Page) => page.getByRole("heading", { level: 1 });
const card = (page: Page) => page.locator("[data-question-card]");
const section = (page: Page, name: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name }) });
const tall = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight);
async function reply(page: Page, choice: string, sure?: number) {
  await card(page).getByText(choice, { exact: true }).click();
  if (sure !== undefined) await page.getByRole("slider", { name: "How sure are you?" }).fill(String(sure));
  await page.getByRole("button", { name: "Submit answer" }).click();
}

test("is what someone who isn't signed in gets, and the sign-in page everywhere else", async ({ visit, site }) => {
  for (const at of ["/", "/home"]) {
    const { page } = await visit(at);
    await expect(title(page)).toHaveText(claim);
    await expect(page).toHaveTitle("Learnbetter · " + claim);
    // The page is the same at both, and says which address is its own.
    await expect(page.locator("link[rel=canonical]")).toHaveAttribute("href", /^http:\/\/127\.0\.0\.1:\d+\/?$/);
    await expect(page.getByRole("banner").getByText("Invite-only for now")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Learnbetter is invite-only for now" })).toBeAttached();
    for (const link of await page.getByRole("link", { name: "Sign in" }).all()) await expect(link).toHaveAttribute("href", "/auth/login");
    await expect(page.getByRole("link", { name: "Open Learnbetter" })).toHaveCount(0);
  }
  const signIn = async (at: string, signedIn?: "over") => {
    const { page } = await visit(at, { signedIn });
    await expect(title(page), at).toHaveText("Welcome to Learnbetter");
    await expect(page, at).toHaveTitle("Sign in · Learnbetter");
    expect(page.url(), at).toBe(site.origin + "/auth/login");
  };
  for (const at of ["/graph", "/library", "/settings/usage", "/c/c_000000000000"]) await signIn(at);
  // Someone who was signed in knows what Learnbetter is.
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
  ["a desktop", {}],
  ["a tablet", { width: 820, height: 1180 }],
  ["a phone", { phone: true }],
  ["a small phone", { phone: true, width: 320, height: 640 }],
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
    await card(page).waitFor();
    const places = () => page.evaluate(() => [...document.querySelectorAll("main > section, footer")].map((el) => Math.round(el.getBoundingClientRect().top + scrollY)));
    const before = [...(await places()), await tall(page)];
    // The card lies exactly over its look-alike.
    const [real, outline] = await page.evaluate(() => {
      const form = document.querySelector<HTMLElement>("[data-question-card]")!;
      const box = (el: Element) => el.getBoundingClientRect().height;
      const other = form.parentElement!.parentElement!.querySelector(".invisible > *")!;
      return [box(form), box(other)];
    });
    expect(Math.abs(real - outline), "the card and its look-alike").toBeLessThan(1.5);
    await page.evaluate(() => (window as any).__near());
    await readThrough(page);
    const after = [...(await places()), await tall(page)];
    after.forEach((y, i) => expect(Math.abs(y - before[i]), "part " + i + " of the page").toBeLessThanOrEqual(2));
    await noOverflow(page);
  });

test("the question at the top is answered on the page itself", async ({ visit }) => {
  const { page, asked } = await visit("/");
  await card(page).waitFor();
  const before = await tall(page);
  for (const [choice, sure, says, row, dot] of [
    ["One", 85, "Not quite, and you were 85 % sure", "Wrong, and sure", "Its dot is faint"],
    ["One", 40, "You were 40 % sure, and right to have doubts", "Wrong, and unsure", "Its dot is faint"],
    ["Half a turn", 60, "half a turn is just what you would see a quarter of the way round", "Wrong, and unsure", "Its dot is faint"],
    ["It depends on how big the coins are", 90, "These two are equal, and then it is the same for every size", "Wrong, and sure", "Its dot is faint"],
    ["Two", 30, "Yes, it is two. You were only 30 % sure", "Right, but unsure", "Its dot is faint"],
    ["Two", 60, "Yes, it is two. You were only 60 % sure", "Right, but unsure", "Its dot stands out"],
    ["Two", 95, "Yes, two.", "Right, and sure", "Its dot stands out"],
    ["I don't know", undefined, "let’s start from something you do know", "“I don’t know”", "Its dot is faint"],
  ] as const) {
    await reply(page, choice, sure);
    await expect(page.getByRole("status").filter({ hasText: says })).toBeVisible();
    // The rest of the page takes the answer up.
    await expect(page.getByText("Your answer", { exact: true })).toHaveCount(1);
    await expect(page.locator("dl > div", { has: page.getByText("Your answer", { exact: true }) })).toContainText(row);
    await expect(section(page, "Only what you show counts as known")).toContainText("“Two equal coins”. " + dot);
    expect(await tall(page), "the page's height after “" + choice + "”").toBe(before);
    await page.getByRole("button", { name: "Try another answer" }).click();
    await expect(card(page).getByRole("radio").first()).toBeFocused();
  }
  await expect(page.getByText("Your answer", { exact: true })).toHaveCount(0);
  await expect(section(page, "Only what you show counts as known")).toContainText("“Two equal coins”. It is an empty ring");
  expect(asked).toEqual([]);
});

test("the diagram turns the coin as the page says", async ({ visit }) => {
  const { page } = await visit("/home");
  await section(page, "Roll it and see").scrollIntoViewIfNeeded();
  const diagram = page.getByRole("figure", { name: "Roll one coin round the other" });
  const way = diagram.getByRole("slider", { name: "Way round" });
  const turns = diagram.locator(".dg-notes");
  await expect(turns).toHaveText("Turns made: 0.00");
  // "Stop a quarter of the way … its arrow has made half a turn."
  for (const [degrees, made] of [[90, "0.50"], [360, "2.00"]] as const) {
    await way.fill(String(degrees));
    await expect(turns).toHaveText("Turns made: " + made);
  }
  // In the graph: round one three times as wide it turns four times.
  await diagram.getByRole("radio", { name: "three times" }).check({ force: true });
  await expect(turns).toHaveText("Turns made: 4.00");
  // The point can be dragged, with the keyboard too.
  const point = diagram.getByRole("slider", { name: /^Move/ });
  await point.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(turns).toHaveText("Turns made: 3.94");
  await page.getByText("Where does the other turn come from?").click();
  await expect(page.getByText("Rolling along an edge as long as its own adds the other one.")).toBeVisible();
});

test("a pathway can be looked through and changed, on this page only", async ({ visit }) => {
  const { page, asked } = await visit("/home");
  const part = section(page, "A big subject becomes a map");
  await part.scrollIntoViewIfNeeded();
  const map = page.getByRole("group", { name: "Map of Why music sounds in tune" });
  await expect(map).toBeVisible();
  const panel = (name: string) => part.getByRole("region", { name });
  // It opens on a piece that is done, with what showed it.
  await expect(panel("Octaves")).toContainText("You worked out that half a string swings twice as fast");
  await expect(part.getByRole("button", { name: "Close details" })).toBeHidden();
  const foot = () => part.getByRole("region").evaluate((el) => Math.round(el.getBoundingClientRect().bottom + scrollY));
  const before = await foot();
  await map.getByRole("button", { name: /^Many notes in one string/ }).click();
  await panel("Many notes in one string").getByRole("button", { name: "I know this already" }).click();
  await expect(panel("Many notes in one string")).toContainText("You said you know this");
  // Work goes on at the first piece that is open.
  await expect(map.getByRole("button", { name: /^Notes that fit together\. Working on it/ })).toBeVisible();
  await map.getByRole("button", { name: /^How a piano is tuned/ }).click();
  await panel("How a piano is tuned").getByRole("button", { name: "Work on this" }).click();
  await expect(panel("How a piano is tuned")).toContainText("Working on it");
  expect(await foot(), "the panel's foot stays where it was").toBe(before);
  expect(asked).toEqual([]);
});

test("draws its sketches while one looks, and its graph grows", async ({ visit }) => {
  const { page, asked } = await visit("/home", { motion: "no-preference" });
  const first = page.locator("main canvas").first();
  // It draws itself, stroke by stroke, and then it is done.
  await expect(first).not.toHaveAttribute("data-drawn");
  await expect(first).toHaveAttribute("data-drawn", "", { timeout: 15_000 });
  const graph = page.locator("canvas[data-nodes]");
  await expect(graph).toHaveCount(0);
  await section(page, "Only what you show counts as known").scrollIntoViewIfNeeded();
  await expect(graph).toHaveAttribute("data-nodes", "16");
  await page.getByText("Read them as a list").click();
  await expect(section(page, "Only what you show counts as known").getByText("A coin that rolls round an equal coin turns twice.")).toBeVisible();
  await expect(section(page, "Only what you show counts as known").locator("details li")).toHaveCount(16);
  expect(asked).toEqual([]);
});

test("reads well without scripts", async ({ visit }) => {
  for (const o of [{}, { phone: true }]) {
    const { page } = await visit("/", { ...o, scripts: "off" });
    for (const text of ["How many full turns does it make?", "It depends on how big the coins are", "The parts of this page that work need JavaScript"]) await expect(page.getByText(text)).toBeVisible();
    // Words stand in for the drawings, and nothing says that they were drawn.
    await expect(page.getByText("A mountain in cross-section.")).toBeVisible();
    await expect(page.getByText("drawn just now")).toBeHidden();
    await expect(page.getByText("Two coins that touch.")).toBeVisible();
    await expect(page.getByRole("list", { name: "Pieces of Why music sounds in tune" })).toBeVisible();
    await page.getByText("Read them as a list").click();
    await expect(page.getByText("The Moon always has the same side towards us.")).toBeVisible();
    await noOverflow(page);
  }
});

test("with the keyboard alone", async ({ visit, site }) => {
  const { page } = await visit("/");
  await card(page).waitFor();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("banner").getByRole("link", { name: "Sign in" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: "One" })).toBeChecked();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: "Two" })).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("slider", { name: "How sure are you?" })).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Yes, two." })).toBeVisible();
  // The focus stays on the card, whose options have folded up.
  await page.keyboard.press("Tab");
  await expect(card(page).getByText("All options")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Roll the coin" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Roll it and see" })).toBeInViewport();
  expect(page.url()).toBe(site.origin + "/#roll");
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
  await expect(page.getByRole("img", { name: /^A heart in two halves/ })).toBeVisible();
});
