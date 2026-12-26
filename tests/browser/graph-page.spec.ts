import { iso, seed, sourceId } from "../support/account";
import { at, expect, go, place, test } from "../support/app";
import { atRest, nodePoint } from "../support/graph";

test("the graph draws, searches, opens details and deletes a proposition", async ({ open }) => {
  const { page, ui, db } = await open({ at: "/graph", clock: "flow" });
  const canvas = ui.graph;
  await canvas.waitFor();
  await expect(canvas).toHaveAttribute("data-nodes", "6");
  await expect(canvas).toHaveAttribute("data-chains", "3");
  await page.getByText("6 propositions · 3 chains", { exact: true }).waitFor();
  await atRest(page, canvas);
  await ui.legend.getByText("Primes.md").waitFor();
  // Click a proposition on the canvas.
  const point = await nodePoint(canvas);
  expect(point, "found a proposition on the canvas").toBeTruthy();
  await canvas.click({ position: point });
  await at(page, /^\/graph\/n_/);
  await ui.details().getByRole("heading", { level: 2 }).waitFor();
  await page.keyboard.press("Escape");
  await at(page, "/graph");
  // Search.
  const search = page.getByRole("combobox", { name: "Search propositions" });
  await search.fill("twin");
  await page.getByRole("option", { name: /Twin primes/ }).waitFor();
  await search.press("Enter");
  await at(page, "/graph/n_TwinPrimes01");
  const detail = ui.details("Twin primes");
  await detail.getByText("Nothing in your graph supports this yet.").waitFor();
  await detail.getByRole("link", { name: "Prime numbers" }).waitFor();
  // Delete with a confirmation.
  await detail.getByRole("button", { name: "Delete" }).click();
  const dialog = page.getByRole("alertdialog", {
    name: "Delete this proposition?",
  });
  await dialog.getByText("“Twin primes” will be removed from your graph. This can’t be undone.").waitFor();
  await dialog.getByRole("button", { name: "Delete proposition" }).click();
  await page.getByText("Proposition deleted.").waitFor();
  await at(page, "/graph");
  expect(db.nodes.some((n) => n.id === "n_TwinPrimes01")).toBeFalsy();
  await expect(canvas).toHaveAttribute("data-nodes", "5");
  // Tools and keys.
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
  await page.getByText(/the ideas you show you understand appear here\. So do the key claims in files you import/).waitFor();
  await page.getByRole("main").getByRole("link", { name: "Import sources" }).waitFor();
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
  // A click still selects, and regrouping only changes colours.
  const again = await nodePoint(canvas);
  await canvas.click({ position: again });
  await at(page, /^\/graph\/n_/);
  await page.keyboard.press("Escape");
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
  db.nodes.push({ ...db.nodes[0], id: "n_Arrival00001", name: "Arrival" });
  await page.clock.fastForward(3000);
  await expect(ui.graph).toHaveAttribute("data-nodes", "7");
  expect(await page.evaluate(() => (window as any).engines)).toBe(1);
});
