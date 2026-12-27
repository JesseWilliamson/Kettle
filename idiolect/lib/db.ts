// Everything about the learner is kept in this browser (IndexedDB). The log of
// reviews only grows; what is known is worked out from it each time.
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Settings } from "./settings";
import type { Coverage, Mode, Review, Spent, Story, Turn, Word } from "./types";

export type Chat = { lang: string; mode: Mode; topic: string; began: number; turns: Turn[] };
export type Told = Story & { lang: string; at: number; coverage: Coverage };
interface Schema extends DBSchema {
  words: { key: string; value: Word };
  reviews: { key: number; value: Review };
  spent: { key: number; value: Spent };
  chats: { key: string; value: Chat };
  stories: { key: string; value: Told };
  settings: { key: string; value: Settings };
}
let opened: Promise<IDBPDatabase<Schema>> | undefined;
export const db = () =>
  (opened ??= openDB<Schema>("idiolect", 1, {
    upgrade(d) {
      d.createObjectStore("words", { keyPath: "id" });
      d.createObjectStore("reviews", { autoIncrement: true });
      d.createObjectStore("spent", { autoIncrement: true });
      d.createObjectStore("chats", { keyPath: "lang" });
      d.createObjectStore("stories", { keyPath: "lang" });
      d.createObjectStore("settings");
    },
    blocking() {
      // Another tab has a newer version.
      void opened?.then((d) => d.close());
      opened = undefined;
    },
  }));

/** Tells the other tabs that something was written. */
const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel("idiolect");
export const tellOthers = () => channel?.postMessage(1);
export const onOthers = (changed: () => void) => channel?.addEventListener("message", changed);
