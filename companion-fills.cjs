// Passed to Playwright's evaluate. Only eye outlines may mix the two opaque fills.
module.exports = function fills(c) {
  const data = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  const colours = new Map(),
    alphas = new Set();
  let rim = 0,
    opaque = 0;
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3];
    if (!alpha) continue;
    if (alpha !== 255) {
      alphas.add(alpha);
      rim++;
      continue;
    }
    const key = data.slice(i, i + 3).join(",");
    colours.set(key, (colours.get(key) || 0) + 1);
    opaque++;
  }
  const [[body, count], [eye, eyes], ...blends] = [...colours].sort(
    (a, b) => b[1] - a[1],
  );
  const a = body.split(",").map(Number),
    b = eye.split(",").map(Number);
  const expected = new Set();
  for (let n = 1; n < 16; n++)
    expected.add(
      new Uint8ClampedArray(
        a.map((v, k) => (v * (16 - n) + b[k] * n) / 16),
      ).join(","),
    );
  for (const [key] of blends)
    if (!expected.has(key)) throw Error("Unexpected shading " + key);
  if (opaque - count - eyes > opaque * 0.05) throw Error("Excessive blending");
  return {
    body,
    eye,
    count,
    eyes,
    rim,
    alphas: alphas.size,
    blends: blends.length,
    width: c.width,
    css: c.clientWidth,
  };
};
