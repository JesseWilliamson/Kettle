import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, place, test } from "../support/app";
import { big, distance, graph, locate, original, scriptedDrag, steady } from "../support/graph";
import { openGraph } from "../support/graph-view";

// The upward force came later: without it, nothing about the motion has changed.
const before = { arrows: false, rise: 0 };
// So did the view without a bar at its top, and a sidebar 16 pixels wider: this
// window's canvas is as large as it was in one of 1446 by 865 pixels, when the
// motion was recorded.
const size = { width: 1462, height: 813 };

test("it moves like the original graph, frame by frame", async ({ open }) => {
  const { page } = await openGraph(open, graph(original.names, original.chains), {
    init: steady,
    realTime: true,
    settings: before,
    ...size,
  });
  const fade = await page.evaluate(async () => {
    const { frames, pointer, seen } = window.feel;
    await frames(340);
    const hub = seen().dots[0];
    pointer("pointermove", hub.x, hub.y, 0);
    const lowest = [];
    for (let i = 0; i < 31; i++) {
      await frames();
      lowest.push(Math.min(...seen().dots.map((d) => d.alpha)));
    }
    return lowest;
  });
  const same = (got, want, by, what) => expect(Math.abs(got - want), `${what}: ${got}, was ${want}`).toBeLessThanOrEqual(by);
  for (const [f, want] of Object.entries(original.fade)) same(fade[f], want, 0.01, "fade at frame " + f);
  const track = await scriptedDrag(page);
  const from = locate(track[0], "Alpha");
  for (const [f, places] of Object.entries(original.drag))
    places.forEach(([x, y], i) => {
      const at = locate(track[f], original.names[i]);
      const off = distance({ x: at.x - from.x, y: at.y - from.y }, { x, y });
      expect(off, `${original.names[i]} is ${off.toFixed(1)}px off at frame ${f}`).toBeLessThan(1.5);
    });
  // Neighbours answer at once; they don't wait for the graph to warm up.
  expect(distance(locate(track[6], "Beta"), locate(track[0], "Beta"))).toBeGreaterThan(1.5);
  expect(distance(locate(track[15], "Delta"), locate(track[0], "Delta"))).toBeGreaterThan(15);
  const { zoom, pan } = await page.evaluate(async () => {
    const { frames, pointer, wheel, seen } = window.feel;
    await frames(340);
    const zoom = [],
      pan = [];
    for (const by of [-240, 240]) {
      wheel(355, 325, by);
      for (let i = 0; i < 60; i++) {
        await frames();
        zoom.push(seen().dots[0].r);
      }
    }
    pointer("pointerdown", 3, 300);
    for (let i = 1; i <= 66; i++) {
      if (i <= 6) pointer("pointermove", 3 + i * 9, 300 + i * 4);
      if (i === 7) pointer("pointerup", 57, 324, 0);
      await frames();
      pan.push(seen().dots[0].x);
    }
    return { zoom, pan };
  });
  for (const [f, want] of Object.entries(original.zoom)) same(zoom[f], want, 0.03, "zoom at frame " + f);
  for (const [f, want] of Object.entries(original.pan)) same(pan[f] - pan[0], want, 0.5, "pan at frame " + f);
});

// Every frame of the app as it was on 26 December 2026 (28a2c1d): where each
// proposition is while one is dragged and let go, then zooming and panning.
// Never update this unless the user asks for the graph to move differently.
// (npx playwright test graph-motion -u all)
test("it moves as recorded, in every frame", async ({ open }, info) => {
  const { page } = await openGraph(open, graph(original.names, original.chains), {
    init: steady,
    realTime: true,
    settings: before,
    ...size,
  });
  await page.evaluate(() => window.feel.frames(340));
  const drag = await scriptedDrag(page);
  const [zoom, pan] = await page.evaluate(async () => {
    const { frames, pointer, wheel, seen } = window.feel;
    await frames(340);
    const zoom = [];
    for (const by of [-240, -120, 360]) {
      wheel(355, 325, by);
      for (let i = 0; i < 40; i++) {
        await frames();
        zoom.push(seen());
      }
    }
    const pan = [];
    pointer("pointerdown", 3, 300);
    for (let i = 1; i <= 90; i++) {
      if (i <= 6) pointer("pointermove", 3 + i * 9, 300 + i * 4);
      if (i === 7) pointer("pointerup", 57, 324, 0);
      await frames();
      pan.push(seen());
    }
    return [zoom, pan];
  });
  const round = (n: number) => Math.round(n * 100) / 100;
  const places = (track: any[]) => track.map(({ dots }) => dots.map((d) => [round(d.x), round(d.y), round(d.r)]));
  const got = { drag: places(drag), zoom: places(zoom), pan: places(pan) };
  const file = join(import.meta.dirname, "graph-motion.json");
  if (info.config.updateSnapshots === "all") writeFileSync(file, JSON.stringify(got));
  const recorded = JSON.parse(readFileSync(file, "utf8"));
  for (const [part, frames] of Object.entries(got)) {
    expect(frames.length).toBe(recorded[part].length);
    let off = { by: 0, frame: 0 };
    frames.forEach((dots, frame) => {
      expect(dots.length, `${part}: dots in frame ${frame}`).toBe(recorded[part][frame].length);
      dots.forEach((d, i) =>
        d.forEach((n, k) => {
          const by = Math.abs(n - recorded[part][frame][i][k]);
          if (by > off.by) off = { by, frame };
        }),
      );
    });
    expect(off.by, `${part}: ${off.by.toFixed(2)}px off at frame ${off.frame}`).toBeLessThan(0.1);
  }
});

test("a large graph moves the same in a worker as on the page", async ({ open }) => {
  test.slow(); // two pages, hundreds of frames each
  // Joint chains among 1,050 propositions, enough for the worker, some of them
  // in a note, and all run upwards.
  let s = 5;
  const rand = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const names = Array.from({ length: 1050 }, (_, i) => "P" + i);
  const db = graph(
    names,
    names.slice(1).map((n, i) => {
      const [a, b] = [0, 0].map(() => names[Math.floor(rand() * rand() * (i + 1))]);
      return n + (i % 5 === 0 && a !== b ? " + " + a + " > " + b : " > " + a);
    }),
    (i) => (i % 80 ? "none" : "two"),
  );
  const drag = async (init, workers) => {
    const { page } = await openGraph(open, db, {
      init,
      realTime: true,
      settings: { arrows: false, notes: true },
    });
    await page.evaluate(async () => {
      await window.feel.frames(340);
      window.feel.wheel(500, 400, 200); // room, so that nothing leaves the screen
      await window.feel.frames(60);
    });
    expect(page.workers().length).toBe(workers);
    const track = await scriptedDrag(page);
    return track.map((t) => t.dots);
  };
  const [near, far] = await Promise.all([drag(`delete window.Worker; (${steady})()`, 0), drag(steady, 1)]);
  let settled = 0,
    held = 0,
    rest = 0,
    count = 0;
  near[0].forEach((d, i) => (settled = Math.max(settled, distance(d, far[0][i]))));
  expect(settled, "both settle in the same places").toBeLessThan(0.1);
  for (let f = 0; f <= 40; f++) held = Math.max(held, distance(near[f][0], far[f][0]));
  for (let f = 0; f < 160; f++)
    near[f].forEach((d, i) => {
      if (!i) return;
      rest += distance(d, far[f + 1][i]);
      count++;
    });
  expect(held, "the dragged node is under the pointer in every frame").toBeLessThan(0.01);
  expect(distance(far[40][0], { x: far[0][0].x + 180, y: far[0][0].y + 90 })).toBeLessThan(1);
  expect(rest / count, "the others move the same, a frame later: " + rest / count).toBeLessThan(0.05);
  expect(
    near[40].some((d, i) => i && distance(d, near[0][i]) > 20),
    "and they do move",
  ).toBeTruthy();
  expect(distance(far[160][0], far[40][0]), "let go, it moves back").toBeGreaterThan(2);
});

test("chains run upwards, from what they rest on to what follows from it", async ({ open }) => {
  const names = "Ay Bee Sea Dee Eff Gee Aitch Eye Jay Kay Lone".split(" ");
  // The last ones rest on each other in a circle, which has no upper end.
  const chains = ["Ay + Bee > Sea", "Sea > Dee", "Dee + Eff > Gee", "Jay > Kay", "Aitch > Eye", "Eye > Jay", "Jay > Aitch"];
  // These settings were saved before there was an upward force.
  const { page, button, rest, count } = await openGraph(open, graph(names, chains), { settings: { distance: 200 } });
  const rising = (frame: any) =>
    chains.slice(0, 4).filter((c) => {
      const [from, to] = c.split(" > ");
      return from.split(" + ").every((p) => locate(frame, p).y > locate(frame, to).y + 40);
    });
  expect(rising(await rest())).toEqual(chains.slice(0, 4));
  const settings = async () => {
    await button("Graph settings").click();
    await button("Forces").click();
    return page.getByRole("slider", { name: "Upward force", exact: true });
  };
  await expect(await settings()).toHaveValue("0.75");
  /** How far anything moved in each frame since the last time, until all came to rest. */
  const pace = async () => {
    await rest();
    const steps = await page.evaluate(() => {
      const frames = window.history60.splice(0).map((f) => f.labels);
      const moved = (l: any, was: any) => (was ? Math.hypot(l.x - was.x, l.y - was.y) : 0);
      return frames.slice(1).map((f, i) => Math.max(...f.map((l: any) => moved(l, frames[i].find((o: any) => o.name === l.name)))));
    });
    return { fastest: Math.max(...steps), frames: steps.filter((s) => s > 0.1).length };
  };
  await pace();
  await page.getByRole("slider", { name: "Upward force" }).press("Home");
  const off = await pace();
  await page.reload();
  await count(11, 7);
  expect(rising(await rest()).length, "without it, chains point any way").toBeLessThan(4);
  await expect(await settings()).toHaveValue("0");
  await pace();
  await button("Restore default settings").click();
  const on = await pace();
  expect(rising(await rest())).toEqual(chains.slice(0, 4));
  for (const { fastest, frames } of [off, on]) {
    expect(fastest, "nothing jumps").toBeLessThan(60);
    expect(frames, "it takes its time").toBeGreaterThan(40);
  }
});
