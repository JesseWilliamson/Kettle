import { expect, test } from "vitest";
import { pack } from "./pack";

test("no word covers another or leaves its cloud, on a wide page and on a phone", () => {
  const boxes = Array.from({ length: 60 }, (_, i) => ({ w: 30 + ((i * 37) % 110), h: 22 + ((i * 7) % 3) * 9 }));
  for (const widest of [900, 335]) {
    const { at, w, h } = pack(boxes, widest);
    expect(w).toBeLessThanOrEqual(widest);
    boxes.forEach((a, i) => {
      expect(at[i].x).toBeGreaterThanOrEqual(0);
      expect(at[i].x + a.w).toBeLessThanOrEqual(w + 0.01);
      expect(at[i].y + a.h).toBeLessThanOrEqual(h + 0.01);
      boxes.slice(i + 1).forEach((b, j) => {
        const [p, q] = [at[i], at[i + 1 + j]];
        expect(p.x + a.w <= q.x || q.x + b.w <= p.x || p.y + a.h <= q.y || q.y + b.h <= p.y).toBe(true);
      });
    });
  }
  expect(pack([], 300)).toEqual({ at: [], w: 0, h: 0 });
});
