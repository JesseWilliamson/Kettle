import { inflateSync } from "node:zlib";
import { expect, test } from "vitest";
import { readPng } from "@/lib/server/png";
import { packPng } from "./small-png";

/** What a PNG with a list of colours shows, pixel by pixel. */
function pixels(png: Buffer, w: number, h: number) {
  const chunks = new Map<string, Buffer>();
  for (let at = 8; at < png.length; ) {
    const long = png.readUInt32BE(at);
    chunks.set(png.toString("latin1", at + 4, at + 8), png.subarray(at + 8, at + 8 + long));
    at += 12 + long;
  }
  const [palette, rows] = [chunks.get("PLTE")!, inflateSync(chunks.get("IDAT")!)];
  return Array.from({ length: w * h }, (_, i) => {
    const place = rows[Math.floor(i / w) * (w + 1) + 1 + (i % w)];
    return [...palette.subarray(place * 3, place * 3 + 3)];
  });
}
async function check(colour: (x: number, y: number) => number[], off: number, w = 61, h = 40) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([...colour(i % w, Math.floor(i / w)), 255], i * 4);
  const png = readPng(Buffer.from(await packPng(data, w, h)), 1200);
  expect(png, "the server takes it").toMatchObject({ w, h });
  const seen = pixels(png!.bytes, w, h);
  const worst = Math.max(...seen.flatMap((c, i) => c.map((v, k) => Math.abs(v - data[i * 4 + k]))));
  expect(worst).toBeLessThanOrEqual(off);
}

test("ink on paper keeps its colours", async () => {
  await check((x, y) => ((x + y) % 7 ? [255, 255, 255] : [0, 0, 0]), 0);
  await check((x, y) => [255 - x * 4, 255 - x * 4, y % 2 ? 255 : 255 - x * 4], 5);
});
test("a photo, with more colours than fit in the list, keeps them roughly", async () => {
  await check((x, y) => [(x * 37 + y * 11) & 255, (x * 13 + y * 71) & 255, (x * y) & 255], 43);
});
test("one pixel, and one line", async () => {
  await check(() => [10, 200, 30], 5, 1, 1);
  await check((x) => [x * 2, 0, 0], 5, 100, 1);
});
