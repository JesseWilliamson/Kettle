// What can be opened again of a drawing or a plot, as it is stored and sent: a
// JSON array, gzipped and base64-encoded. This needs no drawing engine.
const MAX_CHARS = 400_000;

export function base64(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}

/** Undefined when it would be too large to send, or the browser is too old. */
export async function pack(list: readonly unknown[]): Promise<string | undefined> {
  if (typeof CompressionStream === "undefined") return;
  const zipped = new Blob([JSON.stringify(list)]).stream().pipeThrough(new CompressionStream("gzip"));
  const data = base64(new Uint8Array(await new Response(zipped).arrayBuffer()));
  return data.length <= MAX_CHARS ? data : undefined;
}

/** The array again, from what the server stored of it. */
export const unpack = async (packed: Blob): Promise<unknown[]> =>
  JSON.parse(await new Response(packed.stream().pipeThrough(new DecompressionStream("gzip"))).text());
