// Chats and notes as one list, for the Library and the sidebar.
import { useMemo } from "react";
import { create } from "zustand";
import type { ChatSummary, NoteSummary } from "./api";
import { useNotes } from "./notes";
import { navigate } from "./route";
import { useApp } from "./store";

type Common = { id: string; name: string; /** When it last changed. */ at: string };
export type NoteItem = Common & { kind: "note"; note: NoteSummary };
export type ChatItem = Common & { kind: "chat"; chat: ChatSummary };
export type Item = ChatItem | NoteItem;

const newest = (a: Item, b: Item) => b.at.localeCompare(a.at);

export function useNoteItems(): NoteItem[] | undefined {
  const list = useNotes((s) => s.list);
  const hidden = useNotes((s) => s.hidden);
  return useMemo(
    () => list?.filter((n) => !hidden.includes(n.id)).map((note) => ({ kind: "note" as const, id: note.id, name: note.name, at: note.updatedAt, note })).sort(newest),
    [list, hidden],
  );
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

/** Rows of databases are found by their names, and are no part of the list otherwise. */
export const isRow = (item: Item) => item.kind === "note" && !!item.note.database;

/** The tag that the Library shows notes of. "maths" also has "maths/algebra" in it. */
export const useTag = create<{ tag?: string }>()(() => ({}));
export const hasTag = (note: NoteSummary, tag: string) => {
  const t = tag.toLowerCase();
  return !!note.tags?.some((own) => own.toLowerCase() === t || own.toLowerCase().startsWith(t + "/"));
};
/** Opens the Library with the notes that have a tag. */
export function showTag(tag: string) {
  useTag.setState({ tag });
  navigate({ view: "library", tab: "notes" });
}
