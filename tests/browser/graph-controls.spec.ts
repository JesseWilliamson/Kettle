// What floats over the graph: the view has no bar at its top.
import type { Page } from "@playwright/test";
import { iso, seed } from "../support/account";
import { at, expect, go, noOverflow, place, test } from "../support/app";
import { graph, locate } from "../support/graph";
import { openGraph } from "../support/graph-view";
import { known } from "../support/knowledge";

type Box = { name: string; x: number; y: number; width: number; height: number };
/** Everything over the graph, from the left edge of the view. */
const floating = (page: Page): Promise<Box[]> =>
  page.getByRole("main").evaluate((main) => {
    const from = main.getBoundingClientRect();
    const things = "button, input, [role=region], [role=listbox], div[role=img], p[aria-live]:not(.sr-only)";
    return [...main.querySelectorAll(things)]
      .filter((el) => el.checkVisibility() && !el.parentElement!.closest("button, [role=region], [role=listbox]"))
      .map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return { name: el.getAttribute("aria-label") ?? el.textContent!, x: x - from.x, y: y - from.y, width, height };
      });
  });
const names = async (page: Page) => (await floating(page)).sort((a, b) => a.x - b.x).map((b) => b.name);
const meet = (a: Omit<Box, "name">, b: Omit<Box, "name">) =>
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0.5;
/** Nothing covers anything else, and all of it is on the screen. */
async function apart(page: Page, when: string) {
  const boxes = await floating(page);
  const { width, height } = (await page.getByRole("main").boundingBox())!;
  const pairs = boxes.flatMap((a, i) => boxes.slice(i + 1).flatMap((b) => (meet(a, b) ? [a.name + " and " + b.name] : [])));
  expect(pairs, when).toEqual([]);
  const out = boxes.filter((b) => b.x < 0 || b.y < 0 || b.x + b.width > width || b.y + b.height > height);
  expect(out.map((b) => b.name), when + ": on the screen").toEqual([]);
  return boxes;
}

test("the search unfolds from its button and folds again", async ({ open }) => {
  const { page, ui } = await open({ db: known(), at: "/graph" });
  await ui.graph.waitFor();
  await expect(page.getByRole("banner").or(page.getByRole("main").locator("header")), "there is no bar").toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Graph" })).toHaveCount(1);
  await expect(page).toHaveTitle("Graph · Fillament");
  expect((await ui.graph.boundingBox())!.y, "the graph reaches the top").toBe(0);
  const field = ui.graphSearch;
  await expect(field).toHaveCount(0);
  await ui.unfoldSearch.click();
  await expect(field, "the cursor is in it").toBeFocused();
  // Left empty it folds, and with something to look for it stays.
  await page.mouse.click(700, 700);
  await expect(field).toHaveCount(0);
  await ui.unfoldSearch.click();
  await field.fill("twin");
  await page.getByRole("option", { name: /Twin primes/ }).waitFor();
  await page.mouse.click(700, 700);
  await expect(page.getByRole("option")).toHaveCount(0);
  await expect(field).toHaveValue("twin");
  await field.press("Escape");
  await expect(field, "Escape folds it").toHaveCount(0);
  await expect(ui.graph).toBeFocused();
  await ui.unfoldSearch.click();
  await expect(field, "and it starts afresh").toHaveValue("");
  // Its button first clears it and then closes it.
  await field.fill("twin");
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(field).toBeFocused();
  await page.getByRole("button", { name: "Close search" }).click();
  await expect(field).toHaveCount(0);
  // The key works wherever the focus is, but not in a field.
  await ui.button("Graph settings").click();
  await page.getByLabel("Filter propositions").fill("a");
  await page.keyboard.type("/b");
  await expect(page.getByLabel("Filter propositions")).toHaveValue("a/b");
  await expect(field).toHaveCount(0);
  await ui.button("Zoom in").focus();
  await page.keyboard.press("/");
  await expect(field).toBeFocused();
  await expect(page.getByRole("region", { name: "Graph settings" }), "the settings stay open").toBeVisible();
});

test("searching, the settings and the key never cover each other", async ({ open }) => {
  for (const [width, height, without] of [
    [1440, 900, false],
    [1106, 800, false],
    [1024, 768, true],
    [1024, 700, false],
    [900, 600, false],
    [780, 620, false],
  ] as const) {
    const { page, ui } = await open({ db: known(), at: "/graph", width, height });
    if (without) await page.getByRole("button", { name: "Hide sidebar" }).click();
    await ui.graph.waitFor();
    const size = width + (without ? ", without the sidebar" : "");
    await apart(page, size);
    await ui.button("Graph settings").click();
    for (const section of ["Groups", "Display", "Forces"]) await page.getByRole("button", { name: section, exact: true }).click();
    await apart(page, size + ", with the settings");
    await ui.unfoldSearch.click();
    await ui.graphSearch.fill("prime");
    await page.getByRole("option", { name: /Twin primes/ }).waitFor();
    const boxes = await apart(page, size + ", with both");
    expect(boxes.map((b) => b.name)).toEqual(expect.arrayContaining(["Matches", "Graph settings", expect.stringMatching(/^How well you know it/)]));
    await ui.graphSearch.press("Escape");
    await ui.button("Start timelapse animation").click();
    await page.getByRole("slider", { name: "Graph timeline" }).waitFor();
    await apart(page, size + ", in the timelapse");
  }
});

test("without the sidebar its buttons and the account are where the other views have them", async ({ open }) => {
  const db = known();
  db.jobs = [{ id: "job_1", kind: "chat", target: "c_PrimeSeed001", state: "running", createdAt: iso(), updatedAt: iso() }] as any;
  const { page, ui } = await open({ db, at: "/library" });
  await page.getByRole("button", { name: "Hide sidebar" }).click();
  const shared = ["Show sidebar", "New chat", ", account menu"];
  const where = async () => (await floating(page)).filter((b) => shared.some((s) => b.name.includes(s))).map(({ name: _, ...box }) => box);
  await page.getByRole("table", { name: "Library" }).waitFor();
  const before = await where();
  expect(before).toHaveLength(3);
  await go(page, "/graph");
  await ui.graph.waitFor();
  expect(await where()).toEqual(before);
  await expect(page.getByRole("button", { name: "Show sidebar" }), "the agents' dot too").toHaveAccessibleDescription(/^Work is going on/);
  const top = (await floating(page)).filter((b) => b.y < 50).sort((a, b) => a.x - b.x);
  expect(top.map((b) => b.name)).toEqual([
    "Show sidebar", "New chat", "7 propositions · 3 chains · 2 notes · Adding more…",
    "Search propositions", "Graph settings", "Start timelapse animation", expect.stringMatching(/, account menu/),
  ]);
  await page.getByRole("button", { name: "Show sidebar" }).click();
  expect((await names(page)).filter((n) => shared.some((s) => n.includes(s)))).toEqual([]);
});

test("loading, failed and empty, the graph has the same buttons and no bar", async ({ open }) => {
  const reply: Record<string, any> = {
    loading: () => new Promise(() => {}),
    failed: () => [500, { error: "The server is busy." }],
    empty: undefined,
  };
  for (const [state, route] of Object.entries(reply))
    for (const phone of [false, true]) {
      const { page } = await open({
        db: seed({ empty: true }),
        at: phone ? "/graph" : "/",
        phone,
        routes: route && { "/v2/graph": route },
        allowErrors: [/status of 500/],
      });
      if (!phone) {
        await page.getByRole("button", { name: "Hide sidebar" }).click();
        await go(page, "/graph");
      }
      await page.getByText({ loading: "Loading your graph…", failed: "Couldn’t load your graph", empty: "Your graph is empty" }[state]!).waitFor();
      await expect(page.getByRole("heading", { level: 1, name: "Graph" })).toHaveCount(1);
      await expect(page.getByRole("main").locator("header")).toHaveCount(0);
      const top = (await apart(page, state)).filter((b) => b.y < 50).map((b) => b.name);
      expect(top, state).toEqual(phone ? ["Open menu", "New chat"] : ["Show sidebar", "New chat", expect.stringMatching(/, account menu/)]);
      await page.close();
    }
});

test("on a phone every button has room, and the search opens over the whole width", async ({ open }) => {
  for (const [width, height] of [
    [390, 844],
    [320, 568],
    [844, 390],
  ]) {
    const size = width + " × " + height;
    const { page, ui } = await open({ db: known(), at: "/graph", phone: true, width, height });
    await ui.graph.waitFor();
    const boxes = await apart(page, size);
    const buttons = boxes.filter((b) => !b.name.includes("propositions ·") && !/^\d/.test(b.name));
    expect(buttons.map((b) => b.name).sort(), size).toEqual(
      ["Fit graph to view", "Graph settings", "New chat", "Open menu", "Search propositions", "Zoom in", "Zoom out"].sort(),
    );
    for (const b of buttons) expect(Math.min(b.width, b.height), size + ": " + b.name).toBeGreaterThanOrEqual(44);
    const low = buttons.filter((b) => b.y > height / 2).map((b) => b.name);
    expect(low, size + ": near the thumb").toEqual(expect.arrayContaining(["Graph settings", "Fit graph to view"]));
    await ui.unfoldSearch.tap();
    await expect(ui.graphSearch).toBeFocused();
    await ui.graphSearch.fill("twin");
    await page.getByRole("option", { name: /Twin primes/ }).waitFor();
    if (width < height) {
      const field = ui.graphSearch.locator("..");
      await expect.poll(async () => (await field.boundingBox())!.width, size + ": once it has unfolded").toBe(width - 20);
    } else await apart(page, size + ", searching");
    await noOverflow(page);
    await page.getByRole("option", { name: /Twin primes/ }).tap();
    await at(page, "/graph/n_TwinPrimes01");
    await page.getByRole("button", { name: "Clear search" }).tap();
    await page.getByRole("button", { name: "Close search" }).tap();
    await ui.openMenu.tap();
    await ui.menu.waitFor();
    await page.close();
  }
});

test("fitting the graph keeps every dot and name clear of what floats", async ({ open }) => {
  const words = "Foundations Consequences Assumptions Observations Definitions Measurements".split(" ");
  const many = (n: number) => {
    const all = Array.from({ length: n }, (_, i) => `${words[i % 6]} of the ${i}th kind`);
    const db: any = graph(all, all.slice(3).map((name, i) => all[i] + " > " + name));
    db.recall = { [db.nodes[0].id]: { now: 0.6, answers: 1 } };
    return db;
  };
  for (const [what, n, options, prepare] of [
    ["a few", 9, {}, []],
    ["many", 60, {}, []],
    ["many beside the settings", 60, { width: 1024, height: 700 }, ["Graph settings"]],
    ["wide above the key", 40, { width: 1000, height: 900, settings: { rise: 0 } }, []],
    ["a phone", 9, { phone: true }, []],
    ["a small phone", 30, { phone: true, width: 320, height: 568 }, []],
    ["a phone on its side", 9, { phone: true, width: 844, height: 390 }, []],
  ] as const) {
    const { page, button, rest, box } = await openGraph(open, many(n), options);
    await rest();
    for (const name of prepare) await button(name).click();
    await button("Fit graph to view").click();
    const { dots, labels } = await rest();
    expect(dots, what).toHaveLength(n);
    const drawn = [
      ...dots.map((d: any) => ({ name: "a dot", x: d.x - d.r, y: d.y - d.r, width: 2 * d.r, height: 2 * d.r })),
      ...labels.filter((l: any) => l.alpha > 0.25).map((l: any) => ({ name: l.name, x: l.x - l.w / 2, y: l.y, width: l.w, height: l.h })),
    ];
    for (const thing of await floating(page))
      expect(drawn.filter((d) => meet(d, thing)).map((d) => d.name), what + ": under " + thing.name).toEqual([]);
    expect(dots.every((d: any) => d.x > d.r && d.x < box.width - d.r && d.y > d.r && d.y < box.height - d.r), what + ": on the screen").toBe(true);
    await page.close();
  }
});

test("a proposition gone to is beside the settings, and opening them only moves a graph that fits", async ({ open }) => {
  const names = ["Hub", "Ay", "Bee", "Sea"];
  const db = graph(names, ["Hub > Ay", "Hub > Bee", "Ay > Sea"]);
  const { page, ui, button, rest, trace, run } = await openGraph(open, db, { width: 1000, height: 700 });
  await button("Fit graph to view").click();
  const fitted = locate(await rest(), "Hub");
  await button("Graph settings").click();
  await run(34);
  const start = locate(await trace(), "Hub");
  const moved = locate(await rest(), "Hub");
  expect(Math.abs(start.x - fitted.x), "it glides").toBeLessThan(Math.abs(moved.x - fitted.x) + 1);
  const panel = (await floating(page)).find((b) => b.name === "Graph settings" && b.width > 100)!;
  await ui.unfoldSearch.click();
  await ui.graphSearch.fill("Bee");
  await page.getByRole("option", { name: /^Bee/ }).click();
  await run(1500);
  const bee = await rest();
  const label = bee.labels.find((l: any) => l.name === "Bee");
  expect(label.x + label.w / 2).toBeLessThan(panel.x);
  const before = locate(bee, "Bee");
  await button("Close graph settings").click();
  await run(500);
  expect(locate(await rest(), "Bee").x, "one that was moved by hand stays").toBeCloseTo(before.x, 0);
  expect(await place(page)).toMatch(/^\/graph\/n_Bee/);
});
