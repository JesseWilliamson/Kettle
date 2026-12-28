// Fetches the files that judge speech and keeps them in this browser. They are
// the same for everyone, so they aren't kept by account.
const CACHE = "learnbetter-speech";
/** Its name until 28 December 2026, when the app was called Fillament. */
const BEFORE = "fillament-speech";
/** The connection, or something between here and there, is what failed. */
export class Unreachable extends Error {}

/** "model.onnx", whichever version of it. */
const nameOf = (address: string) => {
  const url = new URL(address, "https://any.invalid");
  return url.searchParams.get("name") ?? url.pathname.split("/").pop();
};

/** Where they are kept, with what is still under the old name: that is 60 MB nobody
    has to fetch again. */
async function storage(): Promise<Cache | undefined> {
  // Some private windows have none.
  const cache = await caches.open(CACHE).catch(() => undefined);
  try {
    if (cache && (await caches.has(BEFORE))) {
      const before = await caches.open(BEFORE);
      for (const url of await before.keys()) {
        await cache.put(url, (await before.match(url))!);
        await before.delete(url);
      }
      await caches.delete(BEFORE);
    }
  } catch {} // no room for both, or moved by another tab
  return cache;
}

async function ask(url: string, signal: AbortSignal) {
  const mine = new URL(url, location.href).origin === location.origin;
  const response = await fetch(url, { credentials: mine ? "same-origin" : "omit", signal }).catch((e) => {
    throw new Unreachable(e?.message);
  });
  if (!response.ok) throw Error(`${nameOf(url)}: ${response.status}`);
  // The sign-in page of a public network answers as well.
  if (/^text\//i.test(response.headers.get("content-type") ?? "")) throw new Unreachable("a page instead of a file");
  return response;
}

/**
 * The files at these addresses. `on` hears how many bytes have come, and how many
 * have to come in all, which leaves out what is kept already.
 */
export async function filesAt(urls: string[], on: (loaded: number, bytes: number) => void): Promise<Uint8Array<ArrayBuffer>[]> {
  const cache = await storage();
  const stop = new AbortController();
  try {
    const found = await Promise.all(urls.map(async (url) => (await cache?.match(url).catch(() => undefined)) ?? ask(url, stop.signal).then((response) => ({ response, bytes: Number(response.headers.get("content-length")) || 0 }))));
    const all = found.reduce((n, f) => n + (f instanceof Response ? 0 : f.bytes), 0);
    let loaded = 0;
    const files = await Promise.all(
      found.map(async (f, i) => {
        if (f instanceof Response) return new Uint8Array(await f.arrayBuffer());
        on(loaded, all);
        const parts: Uint8Array<ArrayBuffer>[] = [];
        const reader = f.response.body!.getReader();
        for (;;) {
          const { done, value } = await reader.read().catch((e) => {
            throw new Unreachable(e?.message);
          });
          if (done) break;
          parts.push(value);
          on((loaded += value.length), Math.max(all, loaded));
        }
        const file = new Uint8Array(await new Blob(parts).arrayBuffer());
        if (f.bytes && file.length !== f.bytes) throw new Unreachable("cut off");
        // Without room for it, it is fetched again next time.
        await cache?.put(urls[i], new Response(file)).catch(() => {});
        return file;
      }),
    );
    // Earlier versions of these files.
    const names = urls.map(nameOf);
    for (const { url } of (await cache?.keys().catch(() => [])) ?? []) {
      const i = names.indexOf(nameOf(url));
      if (i >= 0 && url !== new URL(urls[i], location.href).href) await cache!.delete(url).catch(() => {});
    }
    return files;
  } finally {
    // When one fails, the others needn't go on.
    stop.abort();
  }
}

/** For files that turned out not to work. */
export async function forget(urls: string[]) {
  const cache = await storage();
  for (const url of urls) await cache?.delete(url).catch(() => {});
}
