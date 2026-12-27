"use client";

// A row opens beside the page on a wide screen, and as a page on a small one.
import dynamic from "next/dynamic";
import { useEffect } from "react";
import { create } from "zustand";
import { newRowId } from "@/lib/database/ids";
import { api } from "@/lib/api";
import { change, databaseNow } from "@/lib/databases";
import { noteNow, readyRow, useNotes, writeRow } from "@/lib/notes";
import { navigate, useRoute } from "@/lib/route";
import { toast } from "@/components/toaster";

// Its own wait: without `loading` the whole app would wait with it.
const NoteView = dynamic(() => import("@/components/notes/note-view"), { loading: () => null });
const usePeek = create<{ row?: string }>()(() => ({}));
export const closePeek = () => usePeek.setState({ row: undefined });

export function openRow(database: string, row: string) {
  const title = databaseNow(database)?.rows.find((r) => r.id === row)?.title;
  if (title === undefined) return;
  readyRow(row, title, database);
  if (window.matchMedia("(min-width: 1100px)").matches) usePeek.setState({ row });
  else navigate({ view: "note", noteId: row });
}
export async function duplicateRow(database: string, id: string) {
  const row = databaseNow(database)?.rows.find((r) => r.id === id);
  if (!row) return;
  const copy = newRowId();
  change(database, [{ do: "add", rows: [{ id: copy, title: row.title, values: row.values }], after: id }]);
  if (!useNotes.getState().list?.some((n) => n.id === id)) return;
  try {
    const { text } = noteNow(id) ?? (await api.note(id));
    if (text) writeRow(copy, row.title, database, text);
  } catch {
    toast("The row was duplicated, but its text couldn’t be loaded.", { tone: "error" });
  }
}

/** The row beside the page. Going elsewhere closes it. */
export function Peek() {
  const row = usePeek((s) => s.row);
  const route = useRoute();
  useEffect(() => closePeek, [route]);
  const gone = useNotes((s) => !!row && s.docs[row]?.load === "missing");
  useEffect(() => void (gone && closePeek()), [gone]);
  if (!row) return null;
  return (
    <aside
      className="relative flex w-[min(620px,46vw)] flex-none flex-col border-l [&>section]:min-h-0 [&>section]:flex-1"
      aria-label="Row"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return;
        e.preventDefault();
        closePeek();
      }}
    >
      <NoteView key={row} id={row} peek={{ close: closePeek, open: () => navigate({ view: "note", noteId: row }) }} />
    </aside>
  );
}
