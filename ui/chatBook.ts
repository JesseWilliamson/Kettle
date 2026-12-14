import { useEffect, useMemo, useState } from "react";
import { scoped } from "../account";
import type { Turn } from "./Chat";

export const isChat = (key: string) =>
  key === ":AI chat" || /^:AI chat\/[a-f0-9-]{36}$/.test(key);
export const newChatId = () => ":AI chat/" + crypto.randomUUID();
type Thread = {
  botId?: string;
  id: string;
  updated: number;
  name: string;
  draft: string;
  turns: Turn[];
};
export function chatTitle(t?: Thread) {
  return (
    t?.name ||
    (t?.turns[0]?.q === "Find connections" && t.turns[0].note
      ? "Connections · " +
        t.turns[0].note.split("/").pop()?.replace(/\.md$/i, "")
      : t?.turns[0]?.q || t?.draft || ""
    )
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 64) ||
    "New chat"
  );
}
function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(scoped("slate-chat-history"), 1);
    req.onupgradeneeded = () =>
      req.result
        .createObjectStore("chats", { keyPath: ["vault", "id"] })
        .createIndex("vault", "vault");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
}
function createBook(vault: string) {
  const threads = new Map<string, Thread>();
  const hosts = new Map<string, HTMLDivElement>();
  const deleting = new Set<string>();
  const resets = new Map<string, number>();
  let db: IDBDatabase | undefined;
  let refresh = () => {};
  let problem = "";
  let ready = false;
  const warn = () => {
    problem =
      "Chat history could not be saved. Keep a copy of important messages.";
    refresh();
  };
  function commit(id: string, t?: Thread) {
    if (t) threads.set(id, t);
    else threads.delete(id);
    refresh();
    if (!db) return;
    try {
      const tx = db.transaction("chats", "readwrite");
      tx.onabort = warn;
      const store = tx.objectStore("chats");
      if (t) store.put({ ...t, vault });
      else store.delete([vault, id]);
    } catch {
      warn();
    }
  }
  return {
    hosts,
    setup: new Set<string>(),
    assign(id: string, botId: string) {
      if (deleting.has(id)) return;
      const old = threads.get(id);
      if (old?.turns.length || old?.draft) return;
      commit(id, {
        id,
        updated: Date.now(),
        draft: "",
        name: "",
        turns: [],
        botId,
      });
    },
    threads,
    resets,
    get ready() {
      return ready;
    },
    get problem() {
      return problem;
    },
    mount(update: () => void) {
      let live = true;
      refresh = update;
      database()
        .then((conn) => {
          if (!live) {
            conn.close();
            return;
          }
          db = conn;
          const request = db
            .transaction("chats")
            .objectStore("chats")
            .index("vault")
            .getAll(vault);
          request.onsuccess = () => {
            if (!live) return;
            for (const t of request.result as Thread[])
              if (isChat(t.id) && Array.isArray(t.turns)) {
                t.turns = t.turns.map((turn) =>
                  turn.answer
                    ? turn
                    : { ...turn, answer: "Reply interrupted.", error: true },
                );
                threads.set(t.id, t);
              }
            ready = true;
            update();
          };
          request.onerror = () => {
            if (live) {
              ready = true;
              warn();
            }
          };
        })
        .catch(() => {
          if (live) {
            ready = true;
            warn();
          }
        });
      return () => {
        live = false;
        db?.close();
        db = undefined;
        refresh = () => {};
      };
    },
    attach(id: string, el: HTMLDivElement | null) {
      if (!el) return;
      let host = hosts.get(id);
      const first = !host;
      if (!host) {
        host = document.createElement("div");
        hosts.set(id, host);
      }
      if (host.parentElement !== el) el.replaceChildren(host);
      if (first) refresh();
    },
    title(id: string) {
      return threads.has(id)
        ? chatTitle(threads.get(id))
        : id === ":AI chat"
          ? "AI chat"
          : "New chat";
    },
    items() {
      return Array.from(threads.values())
        .sort((a, b) => b.updated - a.updated)
        .map((t) => ({
          id: t.id,
          botId: t.botId || "default",
          title: chatTitle(t),
          updated: t.updated,
          count: t.turns.length,
          searchText:
            t.turns
              .map((t) =>
                [
                  t.q,
                  t.answer,
                  t.note,
                  ...(t.attachments ?? []),
                  ...(t.vaultSources ?? []),
                ].join(" "),
              )
              .join(" ") +
            " " +
            t.draft,
          preview: (
            t.draft ||
            t.turns.at(-1)?.answer ||
            t.turns.at(-1)?.q ||
            ""
          )
            .replace(/\s+/g, " ")
            .slice(0, 180),
        }));
    },
    save(id: string, turns: Turn[], draft: string) {
      if (deleting.has(id)) return;
      const old = threads.get(id);
      if (!draft && !turns.length && !old?.name && !old?.botId) {
        if (old) commit(id);
        return;
      }
      if (old?.turns === turns && old.draft === draft) return;
      commit(id, {
        id,
        updated: Date.now(),
        botId: old?.botId,
        name: old?.name || "",
        draft,
        turns,
      });
    },
    rename(id: string, name: string) {
      const t = threads.get(id);
      if (t) commit(id, { ...t, name: name.trim().slice(0, 100) });
    },
    async remove(id: string) {
      if (deleting.has(id)) return false;
      deleting.add(id);
      try {
        if (db) {
          const tx = db.transaction("chats", "readwrite");
          tx.objectStore("chats").delete([vault, id]);
          await new Promise<void>((resolve, reject) => {
            tx.oncomplete = () => resolve();
            tx.onabort = () => reject(tx.error);
          });
        }
        resets.set(id, (resets.get(id) || 0) + 1);
        threads.delete(id);
        refresh();
        return true;
      } catch {
        warn();
        return false;
      } finally {
        deleting.delete(id);
      }
    },
  };
}
export type ChatBook = ReturnType<typeof createBook>;
export function useChatBook(vault: string, generation: number) {
  const book = useMemo(() => createBook(vault), [vault, generation]);
  const [, update] = useState(0);
  useEffect(() => book.mount(() => update((n) => n + 1)), [book]);
  return book;
}
