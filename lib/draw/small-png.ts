// A PNG with a list of at most 256 colours. Of handwriting or a graph it is a
// quarter of what the browser makes, which counts when several go with a message.

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc(bytes: Uint8Array) {
  let c = 0xffffffff;
  for (const b of bytes) c = TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set([...type].map((c) => c.charCodeAt(0)), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
  return out;
}

/** The pixels as places in a list of colours, row by row, or nothing when the list gets too long. */
function listed(data: Uint8ClampedArray, w: number, h: number, bits: number) {
  const places = new Int16Array(1 << (3 * bits)).fill(-1);
  const colours: number[] = [];
  const rows = new Uint8Array((w + 1) * h);
  const most = (1 << bits) - 1;
  const near = Uint8Array.from({ length: 256 }, (_, v) => Math.round((v * most) / 255));
  for (let y = 0, p = 0; y < h; y++) {
    // Each row begins with how it is packed: as it is.
    const from = y * (w + 1) + 1;
    for (let x = 0; x < w; x++, p += 4) {
      const c = (near[data[p]] << (2 * bits)) | (near[data[p + 1]] << bits) | near[data[p + 2]];
      if (places[c] < 0) {
        if (colours.length === 256) return;
        places[c] = colours.push(c) - 1;
      }
      rows[from + x] = places[c];
    }
  }
  const palette = Uint8Array.from(colours.flatMap((c) => [c >> (2 * bits), (c >> bits) & most, c & most]), (v) => Math.round((v * 255) / most));
  return { rows, palette };
}

/** Of pixels without gaps, as a canvas gives them. */
export async function packPng(data: Uint8ClampedArray, w: number, h: number): Promise<Uint8Array<ArrayBuffer>> {
  // Nobody sees the difference between 8 bits of a colour and 5. A photo needs fewer.
  const { rows, palette } = listed(data, w, h, 5) ?? listed(data, w, h, 4) ?? listed(data, w, h, 3) ?? listed(data, w, h, 2)!;
  const packed = new Blob([rows]).stream().pipeThrough(new CompressionStream("deflate"));
  const head = new Uint8Array(13);
  const view = new DataView(head.buffer);
  view.setUint32(0, w);
  view.setUint32(4, h);
  // 8 bits for a place in the list.
  head.set([8, 3], 8);
  const parts = [
    Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", head),
    chunk("PLTE", palette),
    chunk("IDAT", new Uint8Array(await new Response(packed).arrayBuffer())),
    chunk("IEND", new Uint8Array()),
  ];
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

export async function smallPng(canvas: HTMLCanvasElement): Promise<Uint8Array<ArrayBuffer>> {
  const { width: w, height: h } = canvas;
  if (typeof CompressionStream === "undefined") {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done));
    if (!blob) throw Error("The picture couldn’t be made.");
    return new Uint8Array(await blob.arrayBuffer());
  }
  return packPng(canvas.getContext("2d")!.getImageData(0, 0, w, h).data, w, h);
}
