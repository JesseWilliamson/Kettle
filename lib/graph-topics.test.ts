import { expect, test } from "vitest";
import { heart, outline } from "./graph-topics";

const sides = 48;
const reach = (around: ReturnType<typeof outline>) => around.map((a) => a.reach);
const ring = (n: number, r: number) => Array.from({ length: n }, (_, i) => ({ x: r * Math.cos(i * 2.4) * Math.sqrt(i / n), y: r * Math.sin(i * 2.4) * Math.sqrt(i / n), r: 5 }));

test("an outline goes around every dot, close to the outer ones", () => {
  for (const places of [[{ x: 3, y: 4, r: 5 }], ring(12, 100), ring(100, 400)]) {
    const around = outline(places, 12);
    for (let k = 0; k < sides; k++) {
      const [x, y] = [Math.cos((k * 2 * Math.PI) / sides), Math.sin((k * 2 * Math.PI) / sides)];
      const most = Math.max(...places.map((p) => p.x * x + p.y * y + p.r));
      expect(around[k].reach).toBeGreaterThanOrEqual(most - 1e-9);
      expect(around[k].reach - most, places.length + " dots").toBeLessThan(35);
    }
  }
});

test("it follows a dot that moves without a jump", () => {
  const places = ring(12, 100);
  let last = reach(outline(places, 12));
  for (let i = 0; i < 100; i++) {
    places[3].x += 3;
    const next = reach(outline(places, 12));
    next.forEach((r, k) => expect(Math.abs(r - last[k])).toBeLessThanOrEqual(3.001));
    last = next;
  }
});

test("the heart of a topic is where most of its dots are", () => {
  const dots = [...ring(9, 60), { x: 900, y: -500, r: 5 }].map((p) => ({ ...p, weight: 1 }));
  const at = heart(dots);
  expect(Math.hypot(at.x, at.y)).toBeLessThan(40);
});
