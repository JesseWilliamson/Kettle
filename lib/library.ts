// Chats and notes as one list, for the Library and the sidebar. "Notes" are the
// ones the person wrote and the files they imported.
import { useMemo } from "react";
import type { ChatSummary, NoteSummary, Source } from "./api";
import { useNotes } from "./notes";
import { useApp } from "./store";

type Common = { id: string; name: string; /** When it last changed. */ at: string };
export type NoteItem = Common & ({ kind: "note"; note: NoteSummary } | { kind: "file"; source: Source });
export type ChatItem = Common & { kind: "chat"; chat: ChatSummary };
export type Item = ChatItem | NoteItem;

const newest = (a: Item, b: Item) => b.at.localeCompare(a.at);

export function useNoteItems(): NoteItem[] | undefined {
  const list = useNotes((s) => s.list);
  const listError = useNotes((s) => s.listError);
  const hidden = useNotes((s) => s.hidden);
  const sources = useApp((s) => s.graph?.sources);
  const graphError = useApp((s) => s.graphError);
  return useMemo(() => {
    // Either half shows without the other only if that one failed.
    if (!((list || listError) && (sources || graphError)) || !(list || sources)) return undefined;
    return [
      ...(list ?? [])
        .filter((n) => !hidden.includes(n.id))
        .map((note) => ({ kind: "note" as const, id: note.id, name: note.name, at: note.updatedAt, note })),
      ...(sources ?? []).map((source) => ({
        kind: "file" as const,
        id: source.id,
        name: source.name,
        at: source.importedAt,
        source,
      })),
    ].sort(newest);
  }, [list, listError, hidden, sources, graphError]);
}
export function useChatItems(): ChatItem[] | undefined {
  const chats = useApp((s) => s.chats);
  const hidden = useApp((s) => s.hidden);
  return useMemo(
    () =>
      chats
        ?.filter((c) => !hidden.includes(c.id))
        .map((chat) => ({ kind: "chat", id: chat.id, name: chat.title || "New chat", at: chat.updatedAt, chat })),
    [chats, hidden],
  );
}
/** Newest first, whichever have loaded. */
export const mixed = (chats: ChatItem[] = [], notes: NoteItem[] = []): Item[] => [...chats, ...notes].sort(newest);
export const linkToNote = (id: string) => ({ view: "note", noteId: id }) as const;
export const linkTo = (item: Item) =>
  item.kind === "chat" ? ({ view: "chat", chatId: item.id } as const) : ({ view: "note", noteId: item.id } as const);
