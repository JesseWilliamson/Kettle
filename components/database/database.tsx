"use client";

// A database in a note: its views as tabs, what they filter and sort by, and
// the rows in one of five layouts (cloud/NOTES.md).
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "cn";
import { CloudOff, Ellipsis, Pencil, Plus, RotateCw, Table as TableIcon } from "lucide-react";
import { useMedia } from "@/components/graph/use-media";
import { Spinner } from "@/components/spinner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { preferences } from "@/lib/account";
import { newRowId } from "@/lib/database/ids";
import { valueOf } from "@/lib/database/values";
import { arranged, groupBy, grouped, rowFor, type Group } from "@/lib/database/view";
import { change, databaseNow, deleteRows, openDatabase, useDatabases } from "@/lib/databases";
import { splitFront } from "@/lib/editor/front";
import { useNotes } from "@/lib/notes";
import type { Database, Property, Row, Value, View } from "@/lib/schema/database";
import { BoardView, GalleryView, ListView } from "./cards";
import { CalendarView } from "./calendar";
import { openRow } from "./peek";
import { TableView } from "./table";
import { addView, CsvItems, FilterMenu, importCsv, layoutIcons, LayoutPicker, SortMenu, ViewMenu } from "./tools";

/** What every layout is given. */
export type Layout = {
  db: Database;
  view: View;
  rows: Row[];
  groups?: Group[];
  by?: Property;
  editable: boolean;
  phone: boolean;
  /** A row that was just added here. */
  fresh: { id?: string; done: () => void };
  actions: {
    open: (row: string) => void;
    /** `after` as in the change: null puts it first. */
    add: (values: Record<string, Value | null>, after?: string | null) => void;
    move: (row: string, beside: string, edge: "before" | "after") => void;
    duplicate: (row: Row) => void;
    remove: (rows: string[]) => void;
  };
};

/** What a database is called: by itself, or by the note that is all about it. */
export function useDatabaseName(id: string): string {
  const own = useDatabases((s) => s.held[id]?.db?.name);
  const note = useNotes((s) => (own ? "" : s.list?.find((n) => n.links?.includes(id))?.name));
  return own || note || "Untitled";
}
/** Whether a note is nothing but this database, which then has its name. */
const useAlone = (noteId: string, id: string) => useNotes((s) => { const doc = s.docs[noteId]; return !!doc && splitFront(doc.text).body.trim() === `![[${id}]]`; });

export default function DatabaseBlock({ id, noteId, still }: { id: string; noteId: string; still: boolean }) {
  const held = useDatabases((s) => s.held[id]);
  useEffect(() => {
    void openDatabase(id);
    // Another device may have changed it.
    const again = () => document.hidden || void openDatabase(id);
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [id]);
  const empty = "flex min-h-12 items-center gap-2.5 rounded-lg border border-dashed bg-raised px-3.5 py-2 text-[13.5px] text-muted-foreground [&>svg]:size-4 [&>svg]:flex-none";
  if (held?.db) return <Shown db={held.db} noteId={noteId} still={still} stuck={held.stuck} />;
  if (held?.load === "missing") return <div className={empty}><TableIcon /> This database isn’t here any more</div>;
  if (held?.load === "failed") return <div className={empty} role="alert"><TableIcon /> <span className="flex-1">{held.error}</span> <Button variant="ghost" size="sm" onClick={() => void openDatabase(id)}><RotateCw /> Try again</Button></div>;
  return <div className="grid h-[120px] place-items-center text-muted-foreground"><Spinner label="Loading" /></div>;
}

function Shown({ db, noteId, still, stuck }: { db: Database; noteId: string; still: boolean; stuck?: boolean }) {
  const alone = useAlone(noteId, db.id);
  const name = useDatabaseName(db.id);
  const phone = useMedia("(max-width: 639px)");
  const hidden = useDatabases((s) => s.hidden);
  // Which view one looks at stays on the device: looking changes no note.
  const key = `learnbetter:db-view:${noteId}:${db.id}`;
  const [chosen, setChosen] = useState(() => preferences.getItem(key));
  const view = db.views.find((v) => v.id === chosen) ?? db.views[0];
  const show = (id: string) => {
    setChosen(id);
    preferences.setItem(key, id);
  };
  const tabs = useRef<HTMLDivElement>(null);
  // The chosen tab stays in sight, also when a row opens beside.
  useEffect(() => {
    const all = tabs.current!;
    const watch = new ResizeObserver(() => {
      const on = all.querySelector<HTMLElement>("[aria-selected=true]")!;
      if (on.offsetLeft < all.scrollLeft || on.offsetLeft + on.offsetWidth > all.scrollLeft + all.clientWidth) all.scrollLeft = on.offsetLeft - 20;
    });
    watch.observe(all);
    return () => watch.disconnect();
  }, [view.id, db.views.length]);
  const others = useDatabases((s) => s.held);
  const names = useMemo(() => new Map(db.properties.flatMap((p) => (p.type === "relation" && p.database ? (others[p.database]?.db?.rows ?? []) : [])).map((r) => [r.id, r.title])), [db.properties, others]);
  const nameOf = (id: string) => names.get(id);
  const rows = useMemo(() => arranged(db, view, { nameOf }).filter((r) => !hidden.includes(r.id)), [db.rows, db.properties, view, hidden, names]);
  const by = view.layout === "calendar" ? undefined : groupBy(db, view);
  const groups = useMemo(() => by && grouped(rows, by).filter((g) => view.layout === "board" ? g.key || by.type === "checkbox" || g.rows.length : g.rows.length), [rows, by, view.layout]);
  const [fresh, setFresh] = useState<string>();
  const [settings, setSettings] = useState(false);
  const [adding, setAdding] = useState(false);
  const [naming, setNaming] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const editable = !still;
  const actions: Layout["actions"] = {
    open: (row) => openRow(db.id, row),
    add: (values, after) => {
      const row = rowFor(db, view, values);
      change(db.id, [{ do: "add", rows: [row], ...(after === undefined ? {} : { after }) }]);
      setFresh(row.id);
    },
    move: (row, beside, edge) => {
      const all = databaseNow(db.id)!.rows.filter((r) => r.id !== row);
      const i = all.findIndex((r) => r.id === beside);
      if (i < 0) return;
      change(db.id, [
        // Put somewhere by hand, rows have no other order any more. That one shows is kept.
        ...(view.sorts.length ? [{ do: "look" as const, view: view.id, change: { sorts: [] } }] : []),
        { do: "move", row, after: edge === "after" ? beside : (all[i - 1]?.id ?? null) },
        // In another group it gets that group's value.
        ...(by && view.layout !== "board" ? moveInto(row, beside) : []),
      ]);
    },
    duplicate: (row) => void import("./peek").then(({ duplicateRow }) => duplicateRow(db.id, row.id)),
    remove: (ids) => deleteRows(db.id, ids),
  };
  const moveInto = (row: string, beside: string) => {
    const [a, b] = [row, beside].map((id) => db.rows.find((r) => r.id === id));
    const value = b && valueOf(b, by!);
    return a && valueOf(a, by!) !== value ? [{ do: "set" as const, row, values: { [by!.id]: value ?? null } }] : [];
  };
  const layout: Layout = { db, view, rows, groups, by, editable, phone, fresh: { id: fresh, done: () => setFresh(undefined) }, actions };
  const View_ = { table: TableView, board: BoardView, list: ListView, calendar: CalendarView, gallery: GalleryView }[view.layout];
  return (
    <section className="db group/db py-1 text-foreground" aria-label={name} data-own>
      {!alone && (db.name || naming ? <Name db={db} editable={editable} focus={naming} onDone={() => setNaming(false)} /> : null)}
      <div className="flex min-h-[38px] items-center gap-0.5 pb-1">
        <div ref={tabs} className="relative flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]" role="tablist" aria-label="Views" onKeyDown={(e) => {
          const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          if (!by || (e.target as HTMLElement).role !== "tab") return;
          e.preventDefault();
          const next = db.views[(db.views.indexOf(view) + by + db.views.length) % db.views.length];
          show(next.id);
          (e.currentTarget.querySelector(`[data-view="${next.id}"]`) as HTMLElement | null)?.focus();
        }}>
          {db.views.map((v) => {
            const on = v === view;
            return (
              <Popover key={v.id} open={on && settings} onOpenChange={setSettings}>
                <PopoverAnchor asChild>
                  <button type="button" role="tab" data-view={v.id} aria-selected={on} tabIndex={on ? 0 : -1} className={cn("flex h-[30px] flex-none items-center gap-1.5 rounded-full px-2.5 text-[13.5px] text-muted-foreground hover:bg-accent pointer-coarse:h-10 [&_svg]:size-[15px]", on && "bg-secondary text-foreground")} onClick={() => (on ? editable && setSettings(!settings) : show(v.id))} onDoubleClick={() => editable && setSettings(true)}>
                    {layoutIcons[v.layout]} <span className="max-w-[160px] truncate">{v.name}</span>
                  </button>
                </PopoverAnchor>
                <PopoverContent align="start" collisionPadding={8} className="w-[318px] p-0" aria-label="View" onInteractOutside={(e) => (e.target as HTMLElement).closest?.(`[data-view="${v.id}"]`) && e.preventDefault()}><ViewMenu db={db} view={v} onView={(id) => (setSettings(false), show(id))} /></PopoverContent>
              </Popover>
            );
          })}
          {editable && (
            <Popover open={adding} onOpenChange={setAdding}>
              <PopoverTrigger asChild><Button variant="ghost" size="icon" className="size-[30px] flex-none text-faint pointer-coarse:size-10" aria-label="Add a view" title="Add a view"><Plus /></Button></PopoverTrigger>
              <PopoverContent align="start" collisionPadding={8} className="w-[318px] p-2"><LayoutPicker onPick={(to) => (show(addView(db, to)), setAdding(false))} /></PopoverContent>
            </Popover>
          )}
        </div>
        {stuck && <span className="flex items-center gap-1.5 px-1.5 text-[13px] text-danger [&_svg]:size-3.5" role="status"><CloudOff aria-hidden="true" /> Not saved yet</span>}
        {editable && (
          <div className="flex flex-none items-center print:hidden">
            <FilterMenu db={db} view={view} />
            <SortMenu db={db} view={view} />
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-[30px] text-muted-foreground pointer-coarse:h-11 pointer-coarse:w-[38px]" aria-label="Database options" title="More"><Ellipsis /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" collisionPadding={8}>
                {!alone && <DropdownMenuItem onSelect={() => setTimeout(() => setNaming(true))}><Pencil /> {db.name ? "Rename" : "Name"}</DropdownMenuItem>}
                <CsvItems db={db} view={view} rows={rows} name={name} nameOf={nameOf} onFile={() => file.current?.click()} />
              </DropdownMenuContent>
            </DropdownMenu>
            <Button size="sm" className="ml-1 h-[30px] max-sm:hidden pointer-coarse:h-10" onClick={() => actions.add({}, null)}>New</Button>
            <input ref={file} type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" hidden aria-label="Choose a CSV file" onChange={(e) => { const [chosen] = e.target.files!; if (chosen) void importCsv(db, view, chosen); e.target.value = ""; }} />
          </div>
        )}
      </div>
      <div role="tabpanel" aria-label={view.name}><View_ key={view.id + view.layout} {...layout} /></div>
    </section>
  );
}
function Name({ db, editable, focus, onDone }: { db: Database; editable: boolean; focus: boolean; onDone: () => void }) {
  const [name, setName] = useState(db.name);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => setName(db.name), [db.name]);
  useEffect(() => void (focus && (field.current?.focus(), field.current?.select())), [focus]);
  if (!editable) return <div role="heading" aria-level={3} className="py-1 text-[19px] font-[620] tracking-[-0.01em]">{db.name}</div>;
  return <input ref={field} className="w-full bg-transparent py-1 text-[19px] font-[620] tracking-[-0.01em] outline-none! placeholder:text-faint" placeholder="Name" aria-label="Name of the database" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} onBlur={() => (name.trim() !== db.name && change(db.id, [{ do: "name", name: name.trim() }]), onDone())} onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && !e.nativeEvent.isComposing && e.currentTarget.blur()} />;
}
