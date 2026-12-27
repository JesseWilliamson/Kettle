"use client";

// Above a row's text: its properties, and the way back to its database.
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, Plus } from "lucide-react";
import { cn } from "cn";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ViewLink } from "@/components/view-link";
import { isKnown, valueOf } from "@/lib/database/values";
import { openDatabase, useDatabases } from "@/lib/databases";
import { useNotes } from "@/lib/notes";
import { useDatabaseName } from "./database";
import { NewProperty, PropertyMenu } from "./tools";
import { kindIcons, setValue, Shown, ValueEditor } from "./values";

/** Back to the note that shows the database. */
export function Crumb({ database }: { database: string }) {
  const home = useNotes((s) => s.list?.find((n) => n.links?.includes(database))?.id);
  const name = useDatabaseName(database);
  if (!home) return null;
  return (
    <ViewLink to={{ view: "note", noteId: home }} className="flex h-8 min-w-0 items-center gap-1 rounded-md pr-2.5 pl-1.5 text-[13.5px] text-muted-foreground hover:bg-accent hover:text-foreground pointer-coarse:h-11 [&_svg]:size-4 [&_svg]:flex-none">
      <ChevronLeft aria-hidden="true" /> <span className="truncate">{name}</span>
    </ViewLink>
  );
}
export function RowProperties({ id, database }: { id: string; database: string }) {
  const db = useDatabases((s) => s.held[database]?.db);
  useEffect(() => void openDatabase(database), [database]);
  const [editing, setEditing] = useState<string>();
  const [menu, setMenu] = useState<string>();
  const lines = useRef<HTMLDivElement>(null);
  const row = db?.rows.find((r) => r.id === id);
  if (!db || !row) return null;
  const property = db.properties.find((p) => p.id === editing);
  const at = editing ? lines.current?.querySelector<HTMLElement>(`[data-value="${editing}"]`) : null;
  const name = "flex h-[34px] w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-[13.5px] text-muted-foreground hover:bg-accent data-[state=open]:bg-accent pointer-coarse:h-11 [&>svg]:size-4 [&>svg]:flex-none";
  return (
    <div ref={lines} className="-mx-2 mt-3 border-b pb-3" role="group" aria-label="Properties">
      {db.properties.map((p) => {
        const value = valueOf(row, p);
        const fixed = isKnown(p.type);
        const open = () => (p.type === "checkbox" ? setValue(db, id, p.id, value ? null : true) : fixed || setEditing(p.id));
        return (
          <div key={p.id} className="grid grid-cols-[160px_minmax(0,1fr)] items-start gap-1 max-sm:grid-cols-[124px_minmax(0,1fr)]">
            <Popover open={menu === p.id} onOpenChange={(open) => setMenu(open ? p.id : undefined)}>
              <PopoverTrigger asChild>
                <button type="button" className={name}>{kindIcons[p.type]} <span className="truncate">{p.name}</span></button>
              </PopoverTrigger>
              <PopoverContent align="start" collisionPadding={8} className="w-[260px] p-0"><PropertyMenu db={db} id={p.id} onDone={() => setMenu(undefined)} /></PopoverContent>
            </Popover>
            <div
              data-value={p.id}
              role={p.type === "checkbox" ? "checkbox" : fixed ? undefined : "button"}
              aria-checked={p.type === "checkbox" ? value === true : undefined}
              aria-label={p.type === "checkbox" ? p.name : fixed ? undefined : "Change " + p.name}
              tabIndex={fixed ? undefined : 0}
              className={cn("flex min-h-[34px] min-w-0 items-center rounded-md px-2 py-1.5 text-sm leading-[21px] pointer-coarse:min-h-11", !fixed && "cursor-pointer hover:bg-accent")}
              onClick={open}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && (e.preventDefault(), open())}
            >
              {value === undefined && p.type !== "checkbox" ? <span className="text-faint">Empty</span> : <Shown db={db} row={row} property={p} wrap />}
            </div>
          </div>
        );
      })}
      <Popover open={menu === "+"} onOpenChange={(open) => setMenu(open ? "+" : undefined)}>
        <PopoverTrigger asChild><button type="button" className={cn(name, "w-fit text-faint")}><Plus /> Add a property</button></PopoverTrigger>
        <PopoverContent align="start" collisionPadding={8} className="w-[260px] p-0"><NewProperty db={db} onDone={() => setMenu(undefined)} /></PopoverContent>
      </Popover>
      {property && at && <ValueEditor key={property.id} db={db} row={row} property={property} at={at} onDone={() => { setEditing(undefined); requestAnimationFrame(() => at.focus({ preventScroll: true })); }} />}
    </div>
  );
}
