import { crc32, deflateSync } from "node:zlib";

export const chunk = (type: string, body: Buffer) => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length);
  head.write(type, 4, "latin1");
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])));
  return Buffer.concat([head, body, sum]);
};
/** A PNG, or something almost like one. */
export function png(w = 40, h = 30, { raw, extra = [], header }: { raw?: Buffer; extra?: Buffer[]; header?: number[] } = {}) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set(header ?? [8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", ihdr),
    ...extra,
    chunk("IDAT", deflateSync(raw ?? Buffer.alloc((1 + w * 4) * h))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
/** A square of one colour on white, a quarter of the picture's size. */
export function square(color: string, size = 200) {
  const ink = Buffer.from(color.slice(1) + "ff", "hex");
  const raw = Buffer.alloc((1 + size * 4) * size, 255);
  const inside = (v: number) => v >= size * 0.25 && v < size * 0.75;
  for (let y = 0; y < size; y++) {
    raw[y * (1 + size * 4)] = 0;
    for (let x = 0; x < size; x++) if (inside(x) && inside(y)) ink.copy(raw, y * (1 + size * 4) + 1 + x * 4);
  }
  return png(size, size, { raw });
}
