// A JPEG with the parts a real one has, for what checks them and doesn't decode them.
const part = (type: number, body: Buffer) => Buffer.concat([Buffer.from([0xff, type, (body.length + 2) >> 8, (body.length + 2) & 255]), body]);
export const segment = part;
export function jpeg(w = 40, h = 30, { extra = [] as Buffer[], after = Buffer.alloc(0) } = {}) {
  const size = Buffer.from([8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    part(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1")),
    ...extra,
    part(0xdb, Buffer.alloc(65, 1)),
    part(0xc0, size),
    part(0xc4, Buffer.alloc(20, 1)),
    part(0xda, Buffer.from([3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0])),
    Buffer.from([1, 2, 0xff, 0, 3, 0xff, 0xd0, 4]),
    Buffer.from([0xff, 0xd9]),
    after,
  ]);
}
