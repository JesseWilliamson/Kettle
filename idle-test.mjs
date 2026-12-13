import { idleMotion } from "./ui/idle.ts";
import assert from "node:assert/strict";
for (let face = 0; face < 18; face++) {
  const run = idleMotion(face, () => 0.5);
  let samples = [],
    direction = 1;
  for (let i = 0; i < 1200; i++) {
    const t = i / 10;
    const state = run(t, true, () => {
      samples.push(t);
      return { x: direction * 300, y: 0 };
    });
    if (t === samples.at(-1)) direction *= -1;
    if (samples.length && t - samples.at(-1) > 0.25 && t - samples.at(-1) < 0.9)
      assert.ok(state.x * direction < 0);
  }
  assert.ok(samples.length >= 2 && samples.length <= 5);
  assert.ok(
    samples.every((t, i) => (i === 0 ? t >= 10 : t - samples[i - 1] >= 24)),
  );
  assert.equal(run(121, false, () => assert.fail()).x, 0);
}
console.log(
  "PASS sparse cursor samples, fixed gaze per glance and idle interruption",
);
