import { scoped } from "./account.ts";
// Recovery records are isolated by the opaque vault key. These functions never
// write to user files. A move intent stays pending until explicitly acknowledged.
type Kind = "edit" | "conflict" | "move" | "trash";
interface Version {
  path: string;
  text: string;
  time: number;
  kind: Kind;
}
interface RecordRow extends Version {
  vault: string;
  id: number;
  expires?: number;
}
type Files = Record<string, string>;
interface Move {
  original: Files;
  planned: Files;
}
const DAY = 86400000;
const VERSION_LIMIT = 30;
let opening: Promise<IDBDatabase> | undefined;

function open() {
  if (!opening) {
    opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(scoped("slate-recovery"), 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        const rows = db.createObjectStore("versions", {
          keyPath: "id",
          autoIncrement: true,
        });
        rows.createIndex("vault", "vault");
        rows.createIndex("byFile", ["vault", "path"]);
        rows.createIndex("ordinary", ["vault", "path", "kind"]);
        rows.createIndex("expires", "expires");
        db.createObjectStore("moves");
      };
      request.onerror = () =>
        reject(request.error || Error("Recovery storage unavailable"));
      request.onblocked = () =>
        reject(Error("Close other Kettle Notes windows and try again"));
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          opening = undefined;
        };
        db.onclose = () => {
          opening = undefined;
        };
        resolve(db);
      };
    }).catch((error) => {
      opening = undefined;
      throw error;
    });
  }
  return opening;
}

// Resolve only after transaction completion, including storage quota checks.
async function transaction<T>(
  name: "versions" | "moves",
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore, set: (result: T) => void) => void,
): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(name, mode, { durability: "strict" });
    let value: T;
    tx.oncomplete = () => resolve(value);
    tx.onabort = () =>
      reject(tx.error || Error("Recovery storage transaction aborted"));
    try {
      fn(tx.objectStore(name), (v) => {
        value = v;
      });
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}
function purgeExpired(store: IDBObjectStore, now: number) {
  // Only ordinary edit rows carry the expiry key, so other kinds survive.
  const older = store
    .index("expires")
    .openKeyCursor(IDBKeyRange.upperBound(now));
  older.onsuccess = () => {
    const cursor = older.result;
    if (cursor) {
      store.delete(cursor.primaryKey);
      cursor.continue();
    }
  };
}
export async function saveVersion(
  vault: string,
  path: string,
  text: string,
  kind: Kind,
): Promise<void> {
  const time = Date.now();
  return transaction<void>("versions", "readwrite", (store) => {
    purgeExpired(store, time);
    const row = {
      vault,
      path,
      text,
      time,
      kind,
      ...(kind === "edit" ? { expires: time + 7 * DAY } : {}),
    };
    store.add(row);
    if (kind === "conflict") {
      // Preserve the first divergent state plus the most recent edit. Keep the
      // previous copy intact if the new write fails or exceeds the quota.
      const query = store
        .index("ordinary")
        .getAllKeys([vault, path, "conflict"]);
      query.onsuccess = () => {
        for (const key of query.result.slice(1, -1)) store.delete(key);
      };
      return;
    }
    if (kind !== "edit") return;
    // The index breaks ties by monotonically increasing primary key. This keeps
    // distinct snapshots taken in the same millisecond in capture order.
    const query = store
      .index("ordinary")
      .openKeyCursor([vault, path, "edit"], "prev");
    let first = true;
    query.onsuccess = () => {
      const cursor = query.result;
      if (!cursor) return;
      if (first) {
        first = false;
        cursor.advance(VERSION_LIMIT);
        return;
      }
      store.delete(cursor.primaryKey);
      cursor.continue();
    };
  });
}
export async function versions(
  vault: string,
  path?: string,
): Promise<Version[]> {
  const now = Date.now();
  return transaction<Version[]>("versions", "readwrite", (store, set) => {
    purgeExpired(store, now);
    const request =
      path === undefined
        ? store.index("vault").getAll(vault)
        : store.index("byFile").getAll([vault, path]);
    request.onsuccess = () =>
      set(
        (request.result as RecordRow[])
          .filter((v) => v.expires === undefined || v.expires > now)
          .sort((a, b) => b.time - a.time || b.id - a.id)
          .map(({ path, text, time, kind }) => ({ path, text, time, kind })),
      );
  });
}
export async function clearVersions(vault: string): Promise<void> {
  return transaction<void>("versions", "readwrite", (store) => {
    const query = store.index("vault").openKeyCursor(vault);
    query.onsuccess = () => {
      const cursor = query.result;
      if (cursor) {
        store.delete(cursor.primaryKey);
        cursor.continue();
      }
    };
  });
}
export async function journalMove(
  vault: string,
  original: Files,
  planned: Files,
): Promise<void> {
  const paths = [
    ...new Set([...Object.keys(original), ...Object.keys(planned)]),
  ].filter(
    (key) =>
      original[key] !== planned[key] ||
      Object.hasOwn(original, key) !== Object.hasOwn(planned, key),
  );
  if (!paths.length) return;
  const subset = (files: Files) =>
    Object.fromEntries(
      paths.filter((k) => Object.hasOwn(files, k)).map((k) => [k, files[k]]),
    );
  const move = { original: subset(original), planned: subset(planned) };
  try {
    await transaction<void>("moves", "readwrite", (store) => {
      store.add(move, vault);
    });
  } catch (error) {
    if ((error as DOMException)?.name === "ConstraintError")
      throw Error("Review the pending move before moving more files.");
    throw error;
  }
}
export function finishMove(vault: string): Promise<void> {
  return transaction<void>("moves", "readwrite", (store) => {
    store.delete(vault);
  });
}
export function pendingMove(vault: string): Promise<Move | undefined> {
  return transaction<Move | undefined>("moves", "readonly", (store, set) => {
    const request = store.get(vault);
    request.onsuccess = () => set(request.result);
  });
}
