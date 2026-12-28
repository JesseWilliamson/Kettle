import { expect, go, place, test } from "../support/app";
import { chain, distance, graph, id, locate, big, node, small } from "../support/graph";
import { openGraph } from "../support/graph-view";

test("filters, colour groups, arrows, animation and reset", async ({ open }) => {
  const db = graph(["Hub", "Ay", "Bee", "Sea", "Lone"], ["Hub > Ay", "Hub > Bee", "Ay + Bee > Sea"]);
  const { page, run, count, button, trace, rest } = await openGraph(open, db);
  await count(5, 3);
  await button("Graph settings").click();
  const toggle = (name) => page.getByRole("switch", { name, exact: true });
  await toggle("Orphans").click();
  await count(4, 3);
  await toggle("Orphans").click();
  const filter = page.getByLabel("Filter propositions");
  await filter.fill("hub OR ay");
  await count(2, 1);
  await filter.fill("-sea");
  await count(4, 2); // the joint chain goes with its conclusion
  await filter.fill("source:two");
  await count(0, 0);
  await page.getByText("No propositions match the filter").waitFor();
  await filter.fill('"stated in full"');
  await count(5, 3);
  await filter.fill("");
  await button("Groups").click();
  await button("New group").click();
  await page.getByRole("textbox", { name: "Group 1", exact: true }).fill("bee");
  await button("Display").click();
  await expect(toggle("Arrows"), "arrows are on by default").toBeChecked();
  expect((await rest()).tips, "an arrow from each premise").toBe(4);
  await toggle("Arrows").click();
  await run(150);
  expect((await trace()).tips).toBe(0);
  await button("Close graph settings").click();
  await page.reload();
  await count(5, 3);
  const grouped = await rest();
  expect(grouped.names.map((n) => n.text), "a group has its name").toEqual(["bee"]);
  // Never tested, so they are outlines.
  const outline = (name: string) => grouped.rings.find((r: any) => Math.abs(r.x - locate(grouped, name).x) < 0.1 && Math.abs(r.y - locate(grouped, name).y) < 0.1)?.color;
  expect(outline("Bee"), "its dots have a colour of their own").not.toBe(outline("Ay"));
  await button("Graph settings").click();
  await button("Groups").click();
  await expect(page.getByRole("textbox", { name: "Group 1", exact: true })).toHaveValue("bee");
  await button("Display").click();
  await expect(toggle("Arrows")).not.toBeChecked();
  await button("Animate").click();
  await count(1);
  await button("Pause animation").click();
  expect((await trace()).dots.length, "the timeline hides what came later").toBeLessThan(6);
  await button("Stop animation").click();
  await count(5);
  await button("Graph settings").click();
  await button("Restore default settings").click();
  await expect(toggle("Arrows")).toBeChecked();
  await expect(page.getByRole("textbox", { name: "Group 1", exact: true }), "groups are no setting").toHaveValue("bee");
});

test("hover tints the neighbourhood, and labels fade with zoom", async ({ open }) => {
  const { page, ui, run, canvas, box, button, trace, moveTo, rest, count } = await openGraph(open, small(), {
    settings: { arrows: false },
  });
  await count(4, 3);
  await canvas.evaluate((el) => {
    el.style.setProperty("--graph-accent", "#0099ff");
  });
  const initial = await rest();
  const hub = locate(initial, "Hub");
  expect(hub.r, "a fresh graph starts at 1x").toBe(8);
  await moveTo(hub);
  await run(1250);
  const hovered = await trace();
  expect(hovered.dots.filter((d) => d.alpha < 0.22).length).toBe(1);
  expect(hovered.lines.some((l) => l.alpha === 1 && l.color === "#0099ff")).toBeTruthy();
  expect(hovered.lines.some((l) => l.alpha < 0.22)).toBeTruthy();
  const pointed = locate(hovered, "Hub");
  expect(pointed.color).toBe("#0099ff");
  const label = hovered.labels.find((l) => l.name === "Hub");
  expect(Math.abs(label.y - pointed.y - pointed.r - 5 * label.scale - 15), "the label drops by 15px").toBeLessThan(0.1);
  expect(label.font).toMatch(/16px/);
  await expect(ui.details("Hub")).toContainText("Hub, stated in full.");
  // Between 1x and 0.5x labels fade out; at the square root of a half, by half.
  await page.mouse.move(box.x + 25, box.y + 80);
  await page.mouse.wheel(0, (120 * Math.log(Math.SQRT2)) / Math.log(1.5));
  await run(1250);
  const mid = await trace();
  expect(mid.labels.length).toBe(4);
  for (const l of mid.labels) {
    expect(Math.abs(l.alpha - 0.5)).toBeLessThan(0.025);
    expect(Math.abs(l.scale - Math.sqrt(Math.SQRT1_2))).toBeLessThan(0.01);
  }
  await button("Graph settings").click();
  await button("Display").click();
  const threshold = page.getByRole("slider", { name: "Text fade threshold" });
  await threshold.focus();
  for (let i = 0; i < 5; i++) await threshold.press("ArrowRight");
  await run(180);
  expect((await trace()).labels.every((l) => l.alpha < 0.025)).toBeTruthy();
  for (let i = 0; i < 10; i++) await threshold.press("ArrowLeft");
  await run(180);
  const solid = (await trace()).labels;
  expect(solid.length).toBe(4);
  expect(solid.every((l) => l.alpha > 0.975)).toBeTruthy();
  await threshold.dblclick();
  expect(Number(await threshold.inputValue())).toBe(0);
  await button("Close graph settings").click();
  await page.mouse.move(box.x + 25, box.y + 80);
  await page.mouse.wheel(0, 150);
  await run(900);
  const hidden = await trace();
  expect(hidden.labels.length).toBe(0);
  await moveTo(hidden.dots[0]);
  await run(300);
  const shown = await trace();
  expect(
    shown.labels.map((l) => [l.alpha, l.scale]),
    "pointing shows a name at any zoom",
  ).toEqual([[1, 1]]);
  await button("Graph settings").click();
  await button("Forces").click();
  const sliders = {
    "Text fade threshold": 0,
    "Node size": 1,
    "Link thickness": 1,
    "Center force": Math.log10(20.8) / 2,
    "Repel force": 10,
    "Link force": 1,
    "Link distance": 250,
    "Upward force": 0.75,
  };
  for (const phase of ["defaults", "reset"]) {
    for (const [name, expected] of Object.entries(sliders)) {
      const el = page.getByRole("slider", { name, exact: true });
      expect(Math.abs(Number(await el.inputValue()) - expected), phase + ": " + name).toBeLessThan(1e-6);
      if (phase === "defaults") await el.press("Home");
    }
    if (phase === "defaults") await button("Restore default settings").click();
  }
  await button("Close graph settings").click();
  await page.mouse.move(1, 1);
  await run(350);
  const radius = hidden.dots[0].r;
  expect((await trace()).dots[0].r, "reset keeps the zoom").toBe(radius);
  await page.reload();
  await count(4, 3);
  await run(400);
  expect((await trace()).dots[0].r, "the zoom survives a reload").toBe(radius);
});

test("each premise has its own arrow to the conclusion", async ({ open }) => {
  const db = graph(["Ay", "Bee", "Sea", "Dee"], ["Ay + Bee > Sea", "Ay > Sea", "Sea > Dee"]);
  const { run, moveTo, rest, trace } = await openGraph(open, db);
  const frame = await rest();
  expect(frame.dots.length, "a dot for each proposition and no others").toBe(4);
  expect(frame.tips, "one arrow for a pair, however many chains share it").toBe(3);
  await moveTo(locate(frame, "Ay"));
  await run(1000);
  const lit = await trace();
  expect(locate(lit, "Sea").alpha).toBe(1);
  for (const name of ["Bee", "Dee"]) expect(locate(lit, name).alpha, name + " isn't linked to it").toBeLessThan(0.22);
});

test("arrivals grow beside what they link to, and nothing else resets", async ({ open }) => {
  const db = graph(["Hub", "Ay", "Bee", "Sea"], ["Hub > Ay", "Hub > Bee", "Ay > Sea"]);
  db.jobs = [
    {
      id: "job_1",
      kind: "chat",
      target: "c_1",
      state: "running",
      createdAt: "",
      updatedAt: "",
    },
  ];
  const { page, run, count, rest, trace } = await openGraph(open, db);
  const before = await rest();
  await page.evaluate(() => (window.history60 = []));
  db.nodes.push(node("New", 9));
  db.chains.push(chain("New > Hub"));
  await count(5, 4);
  await run(1100);
  const frames = (await page.evaluate(() => window.history60)).filter((f) => f.labels.some((l) => l.name === "New"));
  const arrivals = frames.map((f) => locate(f, "New"));
  const last = arrivals.at(-1);
  expect(arrivals.length >= 5 && arrivals[0].r < last.r * 0.35, "it starts small").toBeTruthy();
  expect(Math.max(...arrivals.map((d) => d.r)), "it overshoots, then settles").toBeGreaterThan(last.r * 1.04);
  const gap = (f) => distance(locate(f, "New"), locate(f, "Hub"));
  expect(gap(frames[0]), "it starts next to its neighbour, then moves away").toBeLessThan(gap(frames.at(-1)) * 0.7);
  expect(
    frames.every((f) => locate(f, "New").y > locate(f, "Hub").y),
    "below what it supports, from the first frame",
  ).toBeTruthy();
  for (const name of ["Hub", "Ay", "Bee", "Sea"])
    expect(distance(locate(frames[0], name), locate(before, name)), name + " stays where it was").toBeLessThan(40);
  // A whole argument can arrive at once.
  const placed = await rest();
  await page.evaluate(() => (window.history60 = []));
  db.nodes.push(node("Extra", 10), node("Far", 11));
  db.chains.push(chain("Extra + Sea > Far"));
  await count(7, 5);
  await rest();
  const argued = (await page.evaluate(() => window.history60)).filter((f) => f.labels.some((l) => l.name === "Far"));
  const first = argued[0];
  for (const name of ["Extra", "Sea"])
    expect(argued.every((f) => locate(f, name).y > locate(f, "Far").y), "its conclusion comes in above " + name).toBeTruthy();
  // The first frame already has a tick of repulsion, and Extra starts a step
  // lower, but neither starts elsewhere.
  for (const name of ["Extra", "Far"])
    expect(distance(locate(first, name), locate(placed, "Sea")), name + " starts by the argument it joins").toBeLessThan(130);
  // Reduced motion skips the entrance.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => (window.history60 = []));
  db.nodes.push(node("Quiet", 12));
  db.chains.push(chain("Quiet > Hub"));
  await count(8, 6);
  await run(350);
  const quiet = (await page.evaluate(() => window.history60)).filter((f) => f.labels.some((l) => l.name === "Quiet"));
  expect(quiet.length && quiet.every((f) => locate(f, "Quiet").r > 7)).toBeTruthy();
  expect((await trace()).dots.length).toBeTruthy();
});

test("a small graph opens at full size, unless its chains are taller than the screen", async ({ open }) => {
  const steps = (n: number) => {
    const names = Array.from({ length: n }, (_, i) => "Step " + i);
    return graph(names, names.slice(1).map((name, i) => names[i] + " > " + name));
  };
  for (const phone of [false, true])
    for (const [n, whole] of [
      [4, false],
      [16, true],
    ] as const) {
      const { rest, box } = await openGraph(open, steps(n), { phone });
      const { dots, tips } = await rest();
      expect(dots.length).toBe(n);
      expect(tips).toBe(n - 1);
      expect(dots[0].r < 8, "zoomed out").toBe(whole);
      expect(dots.every((d) => d.y > d.r && d.y < box.height - d.r && d.x > d.r && d.x < box.width - d.r)).toBeTruthy();
    }
});

test("filtering and resizing never blank or dim the graph", async ({ open }) => {
  const db = graph(["Hub", "Ay", "Bee", "Sea", "Lone"], ["Hub > Ay", "Hub > Bee", "Ay > Sea"]);
  const { page, run, canvas, button, rest } = await openGraph(open, db);
  await rest();
  await button("Graph settings").click();
  await page.evaluate(() => (window.history60 = []));
  const orphans = page.getByRole("switch", { name: "Orphans" });
  for (let i = 0; i < 4; i++) {
    await orphans.click();
    await run(90);
  }
  const frames = await page.evaluate(() => window.history60);
  expect(frames.length).toBeGreaterThanOrEqual(4);
  expect(frames.every((f) => locate(f, "Hub").alpha > 0.96 && Math.abs(locate(f, "Hub").r - 8) < 0.01)).toBeTruthy();
  // Read the bitmap after the graph's own ResizeObserver, before it's shown.
  await canvas.evaluate((el: HTMLCanvasElement) => {
    window.samples = [];
    new ResizeObserver(() => {
      const { data } = el.getContext("2d").getImageData(0, 0, el.width, el.height);
      window.samples.push({
        width: el.width,
        ink: new Uint32Array(data.buffer).some((x) => x >>> 24 > 200),
      });
    }).observe(el);
  });
  for (let w = 1420; w >= 1200; w -= 20) {
    const before = await page.evaluate(() => window.samples.length);
    await page.setViewportSize({ width: w, height: 900 });
    await run(30);
    // The browser reports a size in its own time; the next would replace it.
    await expect.poll(() => page.evaluate(() => window.samples.length), "the new size was seen").toBeGreaterThan(before);
  }
  const samples = await page.evaluate(() => window.samples);
  expect(new Set(samples.map((s) => s.width)).size).toBeGreaterThanOrEqual(12);
  expect(
    samples.every((s) => s.ink),
    "every size is drawn",
  ).toBeTruthy();
});

test("search fades the rest, and links centre a proposition", async ({ open }) => {
  const names = Array.from({ length: 24 }, (_, i) => "Node " + String(i).padStart(2, "0"));
  const db = graph(
    names,
    names.slice(1).map((n, i) => n + " > " + names[Math.floor(i / 3)]),
    (i) => (i % 3 ? "one" : "two"),
  );
  const { page, ui, canvas, rest, soon, box } = await openGraph(open, db, {
    // Saved when dots still had the colour of their source.
    settings: { sources: true, size: 1.2 },
    at: "/graph/" + id("Node 07"),
  });
  const linked = await rest();
  await ui.details("Node 07").waitFor();
  const width = (await canvas.boundingBox()).width;
  const at = locate(linked, "Node 07");
  expect(Math.abs(at.x - width / 2) < 2 && Math.abs(at.y - box.height / 2) < 2, "it opens in the middle").toBeTruthy();
  expect(at.color, "the open proposition is marked").toBe("#339cff");
  // They were never tested, so they are outlines in the plain colour.
  const outlines = linked.rings.filter((r) => distance(r, at) > 1);
  expect(outlines.length).toBeGreaterThan(10);
  expect([...new Set(outlines.map((r) => r.color))], "all others share a colour, whatever their source").toEqual(["#b3b3b3"]);
  expect(Math.min(...big(linked.dots).map((d) => d.r)), "the other settings saved with it still count").toBeGreaterThan(9);
  // Another one opened from elsewhere eases into the middle too.
  await go(page, "/graph/" + id("Node 02"));
  await soon((frame) => Math.abs(locate(frame, "Node 02").x - width / 2) < 2, "the chosen one is in the middle");
  await ui.details("Node 02").waitFor();
  await page.keyboard.press("Escape");
  await rest();
  await expect(ui.details()).toHaveCount(0);
  await ui.unfoldSearch.click();
  await ui.graphSearch.fill("node 1");
  await soon(
    ({ labels }) => labels.length > 0 && labels.every((l) => l.alpha > 0.9 === l.name.startsWith("Node 1")),
    "only what matches stays bright",
  );
  await page.getByRole("button", { name: "Clear search" }).click();
  await soon(({ dots }) => dots.every((d) => d.alpha > 0.4), "the rest comes back");
});
