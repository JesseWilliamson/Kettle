// Loads a library that is built apart from the page (lazy/build.mjs), the
// first time something needs it, from this site and nowhere else.
type Entry = { js: string; css: string[] };
const base = new URL("/lazy/", location.origin);
const loaded = new Map<string, Promise<unknown>>();
let attempts = 0;

async function entryFor(name: string): Promise<Entry> {
  const r = await fetch(new URL("manifest.json", base), { cache: "no-store", signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw Error("Library list: " + r.status);
  const entry = ((await r.json()) as Record<string, Entry>)[name];
  if (!entry) throw Error("No library called " + name);
  return entry;
}
const styles = new Map<string, Promise<void>>();
function style(href: string) {
  // A style sheet that arrived stays, even when the script beside it didn't.
  if (styles.has(href)) return styles.get(href)!;
  const sheet = new Promise<void>((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.onload = () => resolve();
    link.onerror = () => {
      link.remove();
      styles.delete(href);
      reject(Error("Couldn’t load " + href));
    };
    document.head.append(link);
  });
  styles.set(href, sheet);
  return sheet;
}
async function load(name: string) {
  const { js, css } = await entryFor(name);
  // A browser remembers that a module failed to load, by address.
  const again = attempts++ ? "?try=" + attempts : "";
  const [module] = await Promise.all([
    import(/* @vite-ignore */ new URL(js + again, base).href),
    ...css.map((path) => style(new URL(path, base).href)),
  ]);
  return module;
}

/**
 * The exports of lazy/<name>/index. Rejects when it can't be loaded, say
 * offline; calling again tries again. Type it with a type-only import:
 *
 *   loadLibrary<typeof import("../../lazy/mermaid")>("mermaid")
 */
export function loadLibrary<T>(name: string): Promise<T> {
  let library = loaded.get(name);
  if (!library) {
    library = load(name);
    loaded.set(name, library);
    library.catch(() => loaded.delete(name));
  }
  return library as Promise<T>;
}
