// Checks an uploaded JPEG by its bytes, never by what the sender says it is,
// and takes out what isn't the picture: when and where it was taken, with which
// camera, a small version of it, comments, and anything after its end.

const STARTS = new Set([0xc0, 0xc1, 0xc2]);
/** Tables, sizes and pixels, with the two notes that say how its colours are written. */
const KEPT = new Set([...STARTS, 0xc4, 0xda, 0xdb, 0xdd, 0xe0, 0xee]);

export type Jpeg = { bytes: Buffer; w: number; h: number };

/** The picture with only its essential parts, or null when it isn't a sound JPEG. */
export function readJpeg(data: Buffer, maxSide = Infinity): Jpeg | null {
  if (data.length < 100 || data.readUInt16BE(0) !== 0xffd8) return null;
  const kept: Buffer[] = [data.subarray(0, 2)];
  const seen = new Set<number>();
  let size: { w: number; h: number } | undefined;
  for (let at = 2; at + 2 <= data.length; ) {
    if (data[at] !== 0xff) return null;
    const type = data[at + 1];
    // Any number of filler bytes may stand before a marker.
    if (type === 0xff) {
      at++;
      continue;
    }
    if (type === 0xd9) {
      if (!size || ![0xc4, 0xda, 0xdb].every((t) => seen.has(t))) return null;
      kept.push(data.subarray(at, at + 2));
      return { bytes: Buffer.concat(kept), ...size };
    }
    if (at + 4 > data.length) return null;
    let end = at + 2 + data.readUInt16BE(at + 2);
    if (end < at + 4 || end > data.length) return null;
    if (STARTS.has(type)) {
      if (size || end < at + 10 || data[at + 4] !== 8 || ![1, 3].includes(data[at + 9])) return null;
      size = { h: data.readUInt16BE(at + 5), w: data.readUInt16BE(at + 7) };
      if (!size.w || !size.h || Math.max(size.w, size.h) > maxSide) return null;
    }
    if (type === 0xda) {
      if (!size) return null;
      // The pixels go on until a marker that isn't part of them.
      while (end + 1 < data.length && !(data[end] === 0xff && data[end + 1] !== 0 && !(data[end + 1] >= 0xd0 && data[end + 1] <= 0xd7))) end++;
    }
    seen.add(type);
    if (KEPT.has(type)) kept.push(data.subarray(at, end));
    at = end;
  }
  return null;
}

/** The size of a JPEG that was checked before. */
export function jpegSize(data: Buffer) {
  for (let at = 2; at + 9 < data.length && data[at] === 0xff; at += 2 + data.readUInt16BE(at + 2))
    if (STARTS.has(data[at + 1])) return { h: data.readUInt16BE(at + 5), w: data.readUInt16BE(at + 7) };
  return null;
}
