import { iso, seed, sourceId } from "../support/account";
import { at, expect, go, place, test } from "../support/app";
import { atRest, graph, locate, nodePoint } from "../support/graph";
import { openGraph } from "../support/graph-view";

test("the graph draws, searches, opens details and deletes a proposition", async ({ open }) => {
  const { page, ui, db } = await open({ at: "/graph", clock: "flow" });
  const canvas = ui.graph;
  await canvas.waitFor();
  await expect(canvas).toHaveAttribute("data-nodes", "6");
  await expect(canvas).toHaveAttribute("data-chains", "3");
  await page.getByText("6 propositions · 3 chains · 1 note", { exact: true }).waitFor();
  await atRest(page, canvas);
  await ui.legend.getByText("Primes.md").waitFor();
  // A click on a proposition starts a chat about it, and about nothing clicked before.
  const point = await nodePoint(canvas);
  expect(point, "found a proposition on the canvas").toBeTruthy();
  const attached = ui.composer.getByRole("list", { name: "Attached propositions" }).getByRole("listitem");
  for (let i = 0; i < 2; i++) {
    await canvas.click({ position: point });
    await at(page, "/");
    await expect(attached).toHaveCount(1);
    await expect(ui.message).toBeFocused();
    await page.goBack();
    await at(page, "/graph");
    await atRest(page, canvas);
  }
  // Search.
  const search = page.getByRole("combobox", { name: "Search propositions" });
  await search.fill("twin");
  await page.getByRole("option", { name: /Twin primes/ }).waitFor();
  await search.press("Enter");
  await at(page, "/graph/n_TwinPrimes01");
  const detail = ui.details("Twin primes");
  await detail.waitFor();
  await atRest(page, canvas);
  // Delete with a confirmation.
  const twin = await canvas.boundingBox();
  await page.mouse.click(twin!.x + twin!.width / 2, twin!.y + twin!.height / 2, { button: "right" });
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const dialog = page.getByRole("alertdialog", {
    name: "Delete this proposition?",
  });
  await dialog.getByText("“Twin primes” will be removed from your graph. This can’t be undone.").waitFor();
  await dialog.getByRole("button", { name: "Delete proposition" }).click();
  await page.getByText("Proposition deleted.").waitFor();
  await at(page, "/graph");
  expect(db.nodes.some((n) => n.id === "n_TwinPrimes01")).toBeFalsy();
  await expect(canvas).toHaveAttribute("data-nodes", "5");
  // Tools and keys, once the message is no longer over them.
  await expect(page.getByText("Proposition deleted.")).toHaveCount(0);
  const group = page.getByRole("button", { name: "Group by source" });
  await expect(group).toHaveAttribute("aria-pressed", "true");
  await group.click();
  await expect(group).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Zoom in" }).click();
  await page.getByRole("button", { name: "Fit graph to view" }).click();
  await canvas.focus();
  for (const key of ["+", "-", "ArrowLeft", "0"]) await page.keyboard.press(key);
});

test("an empty graph explains what will appear", async ({ open }) => {
  const { page, ui } = await open({ db: seed({ empty: true }), at: "/graph" });
  await page.getByRole("heading", { name: "Your graph is empty" }).waitFor();
  await page.getByText(/the ideas you show you understand appear here, along with ones still to learn/).waitFor();
  await page.getByRole("main").getByRole("link", { name: "Open Library" }).waitFor();
  await page.getByRole("main").getByRole("button", { name: "New chat" }).click();
  await at(page, "/");
  await page.getByText("Your chats will appear here.").waitFor();
  await page.getByRole("link", { name: "Import them into your library" }).waitFor();
});

test("a large graph lays out in a worker and stays interactive", async ({ open }) => {
  test.slow(); // about 14 s of drawing without a GPU, more on a busy machine
  // 1,100 propositions over 12 sources, chains mostly within a source.
  const db = seed();
  let s = 11;
  const rand = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const added = iso(Date.now() - 86400e3);
  db.sources = Array.from({ length: 12 }, (_, i) => ({
    id: sourceId(`Notes/Topic ${i + 1}.md`),
    name: `Topic ${i + 1}.md`,
    path: `Notes/Topic ${i + 1}.md`,
    chars: 9000,
    importedAt: added,
    status: "done",
    stats: { propositions: 0, chains: 0, linked: 0 },
  }));
  const words = "energy field proof cell market limit series vector theorem price gene ring".split(" ");
  db.nodes = Array.from({ length: 1100 }, (_, i) => {
    const source = db.sources[Math.floor(Math.pow(rand(), 1.5) * 12)];
    const name = [0, 1, 2].map(() => words[Math.floor(rand() * words.length)]).join(" ");
    return {
      id: "n_" + i.toString(36).padStart(12, "0"),
      name: name[0].toUpperCase() + name.slice(1),
      statement: name + ".",
      aliases: [],
      createdAt: added,
      provenance: [{ source: "src:" + source.id }],
    };
  });
  db.chains = [];
  db.nodes.forEach((n, i) => {
    const same = db.nodes.filter((m) => m.provenance[0].source === n.provenance[0].source);
    const pool = rand() < 0.92 ? same : db.nodes;
    const premises = [...new Set([0, 1, 2].slice(0, rand() < 0.3 ? 2 : 1).map(() => pool[Math.floor(rand() * pool.length)].id))]
      .filter((id) => id !== n.id)
      .sort();
    if (premises.length)
      db.chains.push({
        id: "arg_big" + i,
        premises,
        conclusion: n.id,
        createdAt: added,
        provenance: n.provenance,
      });
  });
  const { page, ui } = await open({ db, at: "/graph", clock: "flow" });
  const canvas = ui.graph;
  await canvas.waitFor();
  await expect(canvas).toHaveAttribute("data-nodes", "1100");
  await expect.poll(() => page.workers().length).toBe(1);
  const settled = () => atRest(page, canvas);
  await settled();
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Zoom in" }).click();
  await settled();
  // Dragging a proposition pins it in the worker's layout, then lets it go.
  const point = await nodePoint(canvas);
  expect(point, "found a proposition on the canvas").toBeTruthy();
  const box = await canvas.boundingBox();
  await page.mouse.move(box.x + point.x, box.y + point.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + point.x + i * 6, box.y + point.y + i * 4);
  await page.mouse.up();
  expect(await place(page), "a drag doesn’t open the proposition").toBe("/graph");
  await settled();
  // Regrouping only changes colours.
  await page.getByRole("button", { name: "Group by source" }).click();
  await settled();
  expect(page.workers().length, "one layout worker for the view").toBe(1);
});

test("one engine draws the graph through navigation, themes and new data", async ({ open }) => {
  const db = seed();
  db.jobs = [{ id: "job_1", kind: "chat", target: "c_1", state: "running", createdAt: "", updatedAt: "" }];
  const { page, ui } = await open({
    db: Object.assign(db, { still: true }),
    at: "/graph/n_InfPrimes001",
    clock: "flow",
    init: () => {
      // The engine asks for its canvas's context once, when it starts.
      const original = HTMLCanvasElement.prototype.getContext as any;
      (window as any).engines = 0;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: any[]) {
        if ("nodes" in this.dataset) (window as any).engines++;
        return original.apply(this, args);
      } as any;
    },
  });
  await ui.details("Infinitely many primes").waitFor();
  await go(page, "/graph/n_TwinPrimes01");
  await ui.details("Twin primes").waitFor();
  await page.keyboard.press("Escape");
  await at(page, "/graph");
  await page.evaluate(() => (document.documentElement.dataset.theme = "light"));
  // While a job runs, the graph that is looked at grows now and then.
  db.nodes.push({ ...db.nodes[0], id: "n_Arrival00001", name: "Arrival" });
  await page.clock.fastForward(10_000);
  await expect(ui.graph).toHaveAttribute("data-nodes", "7");
  expect(await page.evaluate(() => (window as any).engines)).toBe(1);
});

test("the selected proposition and what it is linked to stand out, and nothing glows", async ({ open }) => {
  const names = ["Alpha", "Beta", "Gamma", "Lone"];
  const { page, soon, trace, rest } = await openGraph(open, graph(names, ["Alpha > Beta", "Alpha > Gamma"]), { settings: { arrows: false } });
  await rest();
  const bright = (frame: any, ...shown: string[]) =>
    names.every((n) => (shown.includes(n) ? locate(frame, n).alpha > 0.95 : locate(frame, n).alpha < 0.3));
  // Searching shows what matches; choosing from it shows the choice.
  const search = page.getByRole("combobox");
  await search.fill("Alpha");
  await soon((f) => bright(f, "Alpha"), "only the match stands out");
  await page.getByRole("option", { name: /^Alpha/ }).click();
  await soon((f) => bright(f, "Alpha", "Beta", "Gamma"), "the choice and its neighbours stand out");
  const frame = await trace();
  expect(frame.lines.some((l: any) => l.alpha > 0.95), "its links are drawn in full").toBe(true);
  // A plain surface, without dots.
  expect(await page.locator(".graph-surface").evaluate((el) => getComputedStyle(el).backgroundImage)).toBe("none");
  await page.getByRole("button", { name: "Clear search" }).click();
  await soon((f) => bright(f, "Alpha", "Beta", "Gamma"), "it still does without the search");
});

test("a proposition's card says what it states and how well it is known", async ({ open }) => {
  const db = graph(["Alpha", "Beta"], ["Alpha > Beta"]);
  db.nodes[0].statement = "The hypotenuse is the opposite side divided by $\\sin\\theta$.";
  db.nodes[0].aliases = ["First letter"];
  const { page, ui, canvas, box, soon, rest, moveTo, run, trace } = await openGraph(open, db, { settings: { arrows: true } });
  const accent = "#0099ff";
  await canvas.evaluate((el, c) => el.style.setProperty("--graph-accent", c), accent);
  const alpha = locate(await rest(), "Alpha");
  await moveTo(alpha);
  await run(1250);
  const card = ui.details("Alpha");
  await expect(card.locator(".katex")).toHaveCount(1);
  await expect(card).not.toContainText("$");
  await expect(card.locator("p"), "nothing else").toHaveCount(2);
  await expect(card.locator("p").nth(1)).toHaveText("Not tested yet");
  await soon((f) => f.tipColors.length > 0 && f.tipColors.every((c: string) => c === accent), "its arrow has the colour of its line");
  const beside = (await card.boundingBox())!;
  expect(beside.x, "it is to the right of the dot").toBeGreaterThan(box.x + alpha.x + alpha.r);
  expect(Math.abs(beside.y + beside.height / 2 - box.y - alpha.y), "and level with it").toBeLessThan(40);
  // Opened by its address, the card stays without the pointer and follows its dot.
  await page.mouse.move(1, 1);
  await run(100);
  await expect(card).toHaveCount(0);
  await go(page, "/graph/" + db.nodes[0].id);
  await rest();
  await canvas.focus();
  const [dot, was] = [locate(await trace(), "Alpha"), (await card.boundingBox())!];
  await page.keyboard.press("ArrowRight");
  await run(100);
  const [moved, is] = [locate(await trace(), "Alpha"), (await card.boundingBox())!];
  expect(Math.abs(is.x - was.x - (moved.x - dot.x))).toBeLessThan(2);
  expect(await canvas.boundingBox()).toEqual(box);
  await page.keyboard.press("Escape");
  await at(page, "/graph");
  // The page may draw the change only after a moment.
  await expect(async () => {
    await run(200);
    await expect(card).toHaveCount(0, { timeout: 100 });
  }).toPass({ timeout: 6000 });
});

test("a link to a deleted proposition says so", async ({ open }) => {
  const { page, ui } = await open({ at: "/graph/n_Gone00000001", allowErrors: [/status of 404/] });
  await page.getByText("That proposition was deleted.").waitFor();
  await at(page, "/graph");
  await ui.graph.waitFor();
});
