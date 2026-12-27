// Pages that were written down from their pictures, kept in this browser until
// their file is imported. When the tab is closed or the connection goes in the
// middle, choosing the file again goes on from there and nothing is paid twice.
import { accountId, scopeOf } from "@/lib/account";

type Kept = { text: string; at: number };
const WEEKS = 30 * 24 * 60 * 60 * 1000;
let database: Promise<IDBDatabase> | undefined;
const open = () =>
  (database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(scopeOf(accountId) + "pdf-pages", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("pages");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
async function store<T>(mode: IDBTransactionMode, run: (pages: IDBObjectStore) => IDBRequest): Promise<T | undefined> {
  try {
    const pages = (await open()).transaction("pages", mode).objectStore("pages");
    return await new Promise((resolve, reject) => {
      const request = run(pages);
      request.onsuccess = () => resolve(request.result as T);
      request.onerror = () => reject(request.error);
    });
  } catch {
    // Without storage, say in a private window, pages last as long as the page.
  }
}
const key = (hash: string, page: number) => hash + "/" + page;
export const keptPage = async (hash: string, page: number) => (await store<Kept>("readonly", (pages) => pages.get(key(hash, page))))?.text;
export const keepPage = (hash: string, page: number, text: string) => store("readwrite", (pages) => pages.put({ text, at: Date.now() } satisfies Kept, key(hash, page)));
/** Its file is imported, so its text is there. Whatever is old goes with it. */
export async function dropPages(hash: string) {
  await store("readwrite", (pages) => pages.delete(IDBKeyRange.bound(hash + "/", hash + "/￿")));
  await store("readwrite", (pages) => {
    const request = pages.openCursor();
    request.addEventListener("success", () => {
      const at = request.result;
      if (!at) return;
      if ((at.value as Kept).at < Date.now() - WEEKS) at.delete();
      at.continue();
    });
    return request;
  });
}
