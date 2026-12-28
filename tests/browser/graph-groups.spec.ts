// Groups by meaning: the dots of a topic, and the links to them, have its colour.
import { expect, test } from "../support/app";
import { account } from "../support/account";
import { distance, graph, id, locate } from "../support/graph";
import { openGraph } from "../support/graph-view";
import { blended } from "../../lib/graph-data";
import { grouped, members, names, topic } from "../support/groups";

const settings = async (page) => {
  await page.getByRole("button", { name: "Graph settings" }).click();
  await page.getByRole("button", { name: "Groups", exact: true }).click();
};
const middle = (frame, all: string[]) => {
  const dots = all.map((n) => locate(frame, n));
  return { x: dots.reduce((s, d) => s + d.x / dots.length, 0), y: dots.reduce((s, d) => s + d.y / dots.length, 0) };
};
/** Names of dots at any zoom, so that the tests find them. */
const named = { fade: -3 };

test("topics have their colours and stand apart, related ones nearer, and chains still point up", async ({ open }) => {
  const db = grouped();
  const { rest, box, page } = await openGraph(open, db, { settings: named });
  const frame = await rest();
  expect(frame.names.map((n) => n.text).sort()).toEqual(["Buddhism", "Calculus", "Mandarin", "Shaders", "Trigonometry", "Vietnamese"]);
  expect(frame.tints, "nothing is behind the dots").toEqual([]);
  // The nearest of the topics' hues, however faint: nothing else has any.
  const hue = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return ((Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI + 360) % 360;
  };
  for (const g of db.groups)
    for (const key of g.members) {
      const dot = locate(frame, db.nodes.find((n) => n.id === key).name);
      if (dot.color === "#1e1e1e") continue; // an outline: never tested
      const off = Math.abs(hue(dot.color) - hue(g.color));
      expect(Math.min(off, 360 - off), g.name).toBeLessThan(8);
    }
  expect(new Set(frame.lines.map((l) => l.color)).size, "links have the colours too").toBeGreaterThan(3);
  for (const [i, a] of frame.names.entries()) {
    expect(a.x - a.width / 2 > 0 && a.x + a.width / 2 < box.width && a.y > 0 && a.y < box.height, a.text + " is on the screen").toBe(true);
    for (const b of frame.names.slice(i + 1))
      expect(Math.abs(a.x - b.x) > (a.width + b.width) / 2 || Math.abs(a.y - b.y) > 12, a.text + " and " + b.text).toBe(true);
  }
  const at = (s) => middle(frame, names(s));
  expect(distance(at("Vietnamese"), at("Mandarin"))).toBeLessThan(distance(at("Vietnamese"), at("Calculus")));
  const down = db.chains.flatMap((c) => c.premises.map((p) => [p, c.conclusion])).filter(([p, c]) => {
    const name = (key) => db.nodes.find((n) => n.id === key).name;
    return locate(frame, name(p)).y <= locate(frame, name(c)).y;
  });
  expect(down.length, "links that point down").toBeLessThan(3);
  // Lightness says how well a dot is known, whatever its group.
  expect(new Set(names("Calculus").map((n) => locate(frame, n).color)).size).toBeGreaterThan(5);
  await expect(page.getByText("Groups: Trigonometry, 12 propositions; Calculus, 12 propositions;")).toHaveCount(1);
});

test("a typed topic shows at once what has its words, and then what belongs to it", async ({ open }) => {
  const { page, rest, run, trace, db } = await openGraph(open, grouped([]), { settings: named });
  const before = await rest();
  expect(before.names).toEqual([]);
  await settings(page);
  await page.getByRole("button", { name: "New group" }).click();
  const field = page.getByRole("textbox", { name: "Group 1", exact: true });
  await expect(field).toBeFocused();
  await field.fill("sine");
  await run(400);
  expect((await trace()).names.map((n) => n.text)).toEqual(["sine"]);
  expect(db.groupChanges, "not while typing").toEqual([]);
  await field.fill("trigonometry");
  await field.press("Enter");
  await expect.poll(() => db.groupChanges.length).toBe(1);
  expect(db.groupChanges[0].save).toMatchObject({ name: "trigonometry", color: "#e07b77" });
  db.still = false;
  await expect(async () => {
    await run(1000);
    await expect(field).toHaveAccessibleDescription("12", { timeout: 100 });
  }).toPass({ timeout: 8000 });
  const after = await rest();
  const size = (frame) => Math.max(...names("Trigonometry").map((n) => distance(locate(frame, n), middle(frame, names("Trigonometry")))));
  expect(size(after), "they come together").toBeLessThan(size(before) * 0.85);
  // The words of the old settings go on working.
  await field.fill('"cosine as"');
  await run(1500);
  await expect(field).toHaveAccessibleDescription("1");
});

test("an agent finds groups, and a removed one comes back with Undo", async ({ open }) => {
  const { page, run, rest, trace, db } = await openGraph(open, grouped([]));
  await rest();
  await settings(page);
  await page.getByRole("button", { name: "Find groups" }).click();
  await expect(page.getByRole("button", { name: "Finding…" })).toBeDisabled();
  db.still = false;
  await expect(async () => {
    await run(1000);
    await expect(page.getByText("Found 6 groups.")).toBeVisible({ timeout: 100 });
  }).toPass({ timeout: 8000 });
  await rest();
  expect((await trace()).names).toHaveLength(6);
  await page.getByRole("button", { name: "Remove group Shaders" }).click();
  await run(1500);
  expect((await trace()).names.map((n) => n.text)).not.toContain("Shaders");
  await page.getByRole("button", { name: "Undo" }).click();
  await run(7000);
  expect((await trace()).names.map((n) => n.text)).toContain("Shaders");
  await page.getByRole("button", { name: "Remove group Shaders" }).click();
  await run(7000);
  expect(db.groupChanges.at(-1)).toEqual({ remove: topic("Shaders").id });
  expect(db.groups).toHaveLength(5);
});

test("the account takes over the groups this browser kept", async ({ open }) => {
  const db = Object.assign(graph(["Hub", "Ay", "Bee"], ["Hub > Ay"]), { groups: [] as any[], groupChanges: [] as any[] });
  const old = [{ query: "bee", color: "#73a7e9" }, { query: "source:two", color: "#ecae68" }];
  const { page, rest } = await openGraph(open, db, { settings: { groups: old } });
  await rest();
  await expect.poll(() => db.groupChanges).toEqual([{ take: old }]);
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).groups, "slate-user-" + account + ":learnbetter:graph")).toEqual([]);
  await page.reload();
  await rest();
  expect(db.groupChanges, "only once").toHaveLength(1);
  await settings(page);
  await expect(page.getByRole("textbox", { name: "Group 2", exact: true })).toHaveValue("source:two");
});

test("a dot in two groups has a mix of their colours, and pointing at a dot dims the other names", async ({ open }) => {
  const db = grouped(["Trigonometry", "Mandarin"]);
  const both = members("Mandarin").slice(0, 2);
  db.groups[0].members.push(...both);
  db.groups.push({ ...topic("Buddhism"), name: "Zen", members: [id("Zen")] });
  const { rest, moveTo, run, trace } = await openGraph(open, db, { settings: { ...named, recall: "off" } });
  const frame = await rest();
  expect(frame.names.map((n) => n.text).sort()).toEqual(["Mandarin", "Trigonometry", "Zen"]);
  const nameOf = (key) => db.nodes.find((n) => n.id === key).name;
  const [red, blue, violet] = db.groups.map((g) => g.color);
  const mixed = blended([red, blue]);
  expect([red, blue]).not.toContain(mixed);
  for (const [color, keys] of [[red, members("Trigonometry")], [mixed, both], [blue, members("Mandarin").slice(2)], [violet, [id("Zen")]]] as const)
    for (const key of keys) expect(locate(frame, nameOf(key)).color, nameOf(key)).toBe(color);
  const clear = (f, name) => f.names.find((n) => n.text === name).alpha;
  await moveTo(locate(frame, "Zen"));
  await run(1500);
  const lit = await trace();
  expect(clear(lit, "Zen")).toBeCloseTo(clear(frame, "Zen"), 2);
  expect(clear(lit, "Trigonometry")).toBeLessThan(clear(frame, "Trigonometry") * 0.5);
});

test("every name shows at every zoom, clear of the others, and moves without a jump", async ({ open }) => {
  const db = grouped();
  const { page, rest, run, trace, box } = await openGraph(open, db, { settings: named });
  await rest();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  let last = (await trace()).names;
  for (let i = 0; i < 24; i++) {
    await page.mouse.wheel(0, i < 14 ? 120 : -120);
    await run(48);
    const { names: now } = await trace();
    expect(now.map((n) => n.text).sort(), "step " + i).toEqual(["Buddhism", "Calculus", "Mandarin", "Shaders", "Trigonometry", "Vietnamese"]);
    for (const n of now) {
      const before = last.find((l) => l.text === n.text);
      expect(Math.hypot(n.x - before.x, n.y - before.y), n.text + " glides").toBeLessThan(260);
    }
    last = now;
  }
  const { names: all } = await rest();
  for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) expect(Math.abs(a.x - b.x) > (a.width + b.width) / 2 || Math.abs(a.y - b.y) > 14, a.text + " and " + b.text).toBe(true);
});

test("names stay with their dots while the graph is moved, and only drift while it is zoomed", async ({ open }) => {
  const { page, rest, run, trace, box } = await openGraph(open, grouped(), { settings: named });
  const first = await rest();
  // Dots are drawn in the same order in every frame, and all of them stay in sight here.
  const place = (name) => first.dots.indexOf(locate(first, name));
  const topics = Object.fromEntries(first.names.map((n) => [n.text, names(n.text).map(place)]));
  const [limit, tones] = ["Limit", "Six tones"].map(place);
  /** Where each name is from the middle of its topic's dots, in the graph's own measure. */
  const offsets = async () => {
    const f = await trace();
    expect(f.dots).toHaveLength(first.dots.length);
    const wide = distance(f.dots[limit], f.dots[tones]);
    const mean = (text, axis) => topics[text].reduce((sum, i) => sum + f.dots[i][axis], 0) / topics[text].length;
    return Object.fromEntries(f.names.map((n) => [n.text, { x: (n.x - mean(n.text, "x")) / wide, y: (n.y - mean(n.text, "y")) / wide }]));
  };
  const furthest = (a, b) => Math.max(...Object.keys(a).map((k) => Math.hypot(a[k].x - b[k].x, a[k].y - b[k].y)));
  const start = await offsets();
  await page.mouse.move(box.x + box.width - 200, box.y + box.height - 200);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(box.x + box.width - 200 - 5 * i, box.y + box.height - 200 + 3 * i);
    await run(16);
    expect(furthest(await offsets(), start), "moved, step " + i).toBeLessThan(0.004);
  }
  // Held still first: let go in full swing, the graph would coast off the screen.
  await run(300);
  await page.mouse.move(box.x + box.width - 250, box.y + box.height - 170);
  await page.mouse.up();
  await run(1500);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  let last = await offsets();
  for (let i = 0; i < 60; i++) {
    if (i % 6 === 0) await page.mouse.wheel(0, i < 30 ? 120 : -120);
    await run(16);
    const now = await offsets();
    expect(furthest(now, last), "zoomed, step " + i).toBeLessThan(0.05);
    last = now;
  }
});

test("pressing the graph draws no border around it, coming with Tab does", async ({ open }) => {
  const { page, box } = await openGraph(open, grouped());
  const border = () => page.locator("canvas[tabindex]").evaluate((el) => getComputedStyle(el).boxShadow + " " + getComputedStyle(el).outlineStyle);
  await page.mouse.click(box.x + 20, box.y + box.height - 160);
  expect(await border()).toBe("none none");
  const here = () => page.locator("canvas[tabindex]").evaluate((el) => el === document.activeElement);
  await page.getByRole("link", { name: "Graph", exact: false }).first().focus();
  for (let i = 0; i < 40 && !(await here()); i++) await page.keyboard.press("Tab");
  expect(await here()).toBe(true);
  await expect.poll(border).toContain("inset");
});
