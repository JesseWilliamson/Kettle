// Checks an uploaded picture down to its pixels. The type comes from its
// bytes, never from what the sender says. A picture that doesn't decode would
// be refused by the Claude API on this turn and on every later turn that
// replays it, so the pixel data is unpacked and measured here.
import { crc32, inflateSync } from "node:zlib";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Samples per pixel for each PNG colour type. */
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** What a picture needs; text, profiles and anything else are dropped. */
const KEPT = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND"]);

export type Png = { bytes: Buffer; w: number; h: number };

/** The picture with only its essential parts, or null when it isn't a sound PNG. */
export function readPng(data: Buffer, maxSide: number): Png | null {
  if (data.length < 57 || !data.subarray(0, 8).equals(SIGNATURE)) return null;
  const kept: Buffer[] = [SIGNATURE];
  const pixels: Buffer[] = [];
  let header: Buffer | undefined;
  let palette = false;
  let ended = false;
  for (let at = 8; at < data.length; ) {
    if (ended || at + 12 > data.length) return null;
    const length = data.readUInt32BE(at);
    const end = at + 12 + length;
    if (end > data.length) return null;
    const type = data.toString("latin1", at + 4, at + 8);
    const body = data.subarray(at + 8, at + 8 + length);
    if (crc32(data.subarray(at + 4, at + 8 + length)) !== data.readUInt32BE(end - 4)) return null;
    if ((type === "IHDR") !== !header) return null;
    if (type === "IHDR") {
      if (length !== 13) return null;
      header = body;
    } else if (type === "PLTE") palette = true;
    else if (type === "IDAT") pixels.push(body);
    else if (type === "IEND") ended = true;
    if (KEPT.has(type)) kept.push(data.subarray(at, end));
    at = end;
  }
  if (!header || !ended || !pixels.length) return null;
  const [w, h] = [header.readUInt32BE(0), header.readUInt32BE(4)];
  const [depth, colour, compression, filter, interlace] = header.subarray(8);
  // Canvases write 8-bit samples without interlacing.
  if (!w || !h || w > maxSide || h > maxSide || depth !== 8 || !(colour in CHANNELS) || compression || filter || interlace) return null;
  if (colour === 3 && !palette) return null;
  const row = 1 + w * CHANNELS[colour];
  try {
    const raw = inflateSync(Buffer.concat(pixels), { maxOutputLength: row * h + 1 });
    if (raw.length !== row * h) return null;
    for (let i = 0; i < raw.length; i += row) if (raw[i] > 4) return null;
  } catch {
    return null;
  }
  return { bytes: Buffer.concat(kept), w, h };
}
