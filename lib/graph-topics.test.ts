import { expect, test } from "vitest";
import { drift, heart, type Floating } from "./graph-topics";

const ring = (n: number, r: number) => Array.from({ length: n }, (_, i) => ({ x: r * Math.cos(i * 2.4) * Math.sqrt(i / n), y: r * Math.sin(i * 2.4) * Math.sqrt(i / n), r: 5 }));

test("the heart of a topic is where most of its dots are", () => {
  const dots = [...ring(9, 60), { x: 900, y: -500, r: 5 }].map((p) => ({ ...p, weight: 1 }));
  const at = heart(dots);
  expect(Math.hypot(at.x, at.y)).toBeLessThan(40);
});

const name = (x: number, y: number): Floating => ({ x, y, half: 40, high: 8, home: { x, y } });
const settle = (names: Floating[], dots: { x: number; y: number; r: number }[]) => {
  let steps = 0;
  while (drift(names, dots, 0.1, 5) > 0.01 && steps < 3000) steps++;
  return steps;
};

test("names come to rest beside each other, even from the same place", () => {
  const names = [name(0, 0), name(0, 0), name(10, 2), name(-30, 4), name(200, 0)];
  expect(settle(names, [])).toBeLessThan(1500);
  for (const [i, a] of names.entries()) for (const b of names.slice(i + 1)) expect(Math.abs(a.x - b.x) > 76 || Math.abs(a.y - b.y) > 15, JSON.stringify([a, b])).toBe(true);
  expect(names[4].x, "one with room stays where it belongs").toBeCloseTo(200, 0);
});

test("a name gives way to a dot that comes, a little at a time", () => {
  const names = [name(0, 0)];
  let last = { x: 0, y: 0 };
  for (let x = -120; x < 120; x += 2) {
    drift(names, [{ x, y: 3, r: 6 }], 0.1, 5);
    expect(Math.hypot(names[0].x - last.x, names[0].y - last.y)).toBeLessThan(3);
    last = { x: names[0].x, y: names[0].y };
  }
  settle(names, []);
  expect(Math.hypot(names[0].x, names[0].y), "and goes back").toBeLessThan(0.5);
});
