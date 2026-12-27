"use client";

// The table: cells that are moved through with the arrow keys and changed in
// place, columns that are dragged and made wider.
import { memo, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "cn";
import { ArrowDown, ArrowUp, ChevronRight, CopyPlus, GripVertical, PanelRight, Plus, Trash2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { isKnown, valueIn, valueOf, wordsOf } from "@/lib/database/values";
import { titleOf, valueFor, type Group } from "@/lib/database/view";
import { change, undo } from "@/lib/databases";
import type { Database, Property, Row, View } from "@/lib/schema/database";
import type { Layout } from "./database";
import { look, NewProperty, PropertyMenu } from "./tools";
import { under, useDrag, type Place } from "./use-drag";
import { Chip, kindIcons, setValue, Shown, Title, ValueEditor } from "./values";

type Cell = { row: string; field: string };
type Editing = { first?: string };
const widthOf = (view: View, p: Property) => view.widths?.[p.id] ?? (p.id === "title" ? 280 : p.type === "checkbox" ? 110 : p.type === "number" ? 120 : 180);
/** How many rows are drawn before one scrolls to the rest. */
const PART = 100;

export function RowMenuItems({ actions, row, before, after }: { actions: Layout["actions"]; row: Row; before?: Row; after?: Row }) {
  return (
    <>
      <DropdownMenuItem onSelect={() => actions.open(row.id)}><PanelRight /> Open</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => actions.duplicate(row)}><CopyPlus /> Duplicate</DropdownMenuItem>
      {before && <DropdownMenuItem onSelect={() => actions.move(row.id, before.id, "before")}><ArrowUp /> Move up</DropdownMenuItem>}
      {after && <DropdownMenuItem onSelect={() => actions.move(row.id, after.id, "after")}><ArrowDown /> Move down</DropdownMenuItem>}
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onSelect={() => actions.remove([row.id])}><Trash2 /> Delete</DropdownMenuItem>
    </>
  );
}

export function TableView({ db, view, rows, groups, by, actions, editable, fresh, phone }: Layout) {
  const columns: Property[] = [titleOf(db), ...view.shown.flatMap((id) => db.properties.find((p) => p.id === id) ?? [])];
  const [at, setAt] = useState<Cell | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [size, setSize] = useState<{ field: string; width: number } | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [limit, setLimit] = useState(PART);
  const [shut, setShut] = useState<string[]>([]);
  const area = useRef<HTMLDivElement>(null);
  const parts: (Group | null)[] = groups ?? [null];
  const lines = groups ? groups.flatMap((g) => (shut.includes(g.key) ? [] : g.rows)) : rows;
  const cellAt = (cell: Cell) => area.current?.querySelector<HTMLElement>(`[data-row="${cell.row}"] [data-field="${cell.field}"]`);
  const focusing = useRef<Cell | null>(null);
  const go = (cell: Cell | null, edit: Editing | null = null) => {
    setAt(cell);
    setEditing(edit);
    focusing.current = edit ? null : cell;
  };
  // At once, so that the next key already belongs to the new cell.
  useLayoutEffect(() => {
    const to = focusing.current && cellAt(focusing.current);
    focusing.current = null;
    to?.focus({ preventScroll: true });
    to?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
  // A new row begins with its name.
  useEffect(() => {
    if (fresh.id && lines.some((r) => r.id === fresh.id)) {
      if (phone) actions.open(fresh.id);
      else go({ row: fresh.id, field: "title" }, {});
      fresh.done();
    }
  }, [fresh.id, lines.length]);
  const beside = ({ row, field }: Cell, dx: number, dy: number): Cell | null => {
    const [x, y] = [columns.findIndex((c) => c.id === field) + dx, lines.findIndex((r) => r.id === row) + dy];
    return columns[x] && lines[y] ? { row: lines[y].id, field: columns[x].id } : null;
  };
  /** Tab goes on in the next row. */
  const along = (cell: Cell, by: 1 | -1) => beside(cell, by, 0) ?? (() => { const y = lines.findIndex((r) => r.id === cell.row) + by; return lines[y] ? { row: lines[y].id, field: (by > 0 ? columns[0] : columns.at(-1)!).id } : null; })();
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    const cell = at;
    if (!cell || editing || !(e.target as HTMLElement).dataset.field || e.nativeEvent.isComposing) return;
    const row = lines.find((r) => r.id === cell.row);
    const property = columns.find((c) => c.id === cell.field);
    if (!row || !property) return;
    const mod = e.metaKey || e.ctrlKey;
    const to = (next: Cell | null) => next && (e.preventDefault(), go(next));
    if (mod && e.key.toLowerCase() === "z") return e.preventDefault(), void undo(db.id, e.shiftKey);
    if (mod && e.key.toLowerCase() === "y") return e.preventDefault(), void undo(db.id, true);
    if (mod && e.key === "Enter") return e.preventDefault(), actions.open(row.id);
    if (mod || e.altKey) return;
    if (e.key === "ArrowRight") return to(beside(cell, 1, 0));
    if (e.key === "ArrowLeft") return to(beside(cell, -1, 0));
    if (e.key === "ArrowDown") return to(beside(cell, 0, 1));
    if (e.key === "ArrowUp") return to(beside(cell, 0, -1));
    if (e.key === "Home" || e.key === "End") return to({ row: row.id, field: (e.key === "Home" ? columns[0] : columns.at(-1)!).id });
    if (e.key === "Tab") return void to(along(cell, e.shiftKey ? -1 : 1));
    if (!editable || isKnown(property.type)) return e.key === "Enter" ? actions.open(row.id) : undefined;
    if (property.type === "checkbox" && (e.key === " " || e.key === "Enter")) return e.preventDefault(), setValue(db, row.id, property.id, valueOf(row, property) ? null : true);
    if (e.key === "Enter") return e.preventDefault(), setEditing({});
    if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      return change(db.id, [{ do: "set", row: row.id, ...(property.id === "title" ? { title: "" } : { values: { [property.id]: null } }) }]);
    }
    if (e.key.length === 1 && e.key !== " " && property.type !== "checkbox") {
      // What is typed first goes into the field.
      e.preventDefault();
      setEditing({ first: e.key });
    }
  };
  const words = (e: React.ClipboardEvent) => {
    const cell = !editing && (e.target as HTMLElement).dataset.field ? at : null;
    const row = lines.find((r) => r.id === cell?.row);
    const property = columns.find((c) => c.id === cell?.field);
    return row && property ? { row, property } : null;
  };
  const drag = useDrag<Place>({
    scroller: () => area.current,
    find: (x, y, id) => {
      if (id.startsWith("note_")) {
        const box = area.current!.getBoundingClientRect();
        const to = under(Math.max(box.left + 60, Math.min(x, box.right - 20)), y, "row");
        return to && to.id !== id ? { id: to.id, edge: y < to.box.top + to.box.height / 2 ? "before" : "after" } : null;
      }
      const to = under(x, area.current!.querySelector("[data-column]")!.getBoundingClientRect().top + 8, "column");
      return to && to.id !== id ? { id: to.id, edge: to.id === "title" || x > to.box.left + to.box.width / 2 ? "after" : "before" } : null;
    },
    drop: (id, to) => {
      if (id.startsWith("note_")) return actions.move(id, to.id, to.edge!);
      const shown = columns.slice(1).map((c) => c.id).filter((c) => c !== id);
      look(db, view, { shown: shown.toSpliced(to.id === "title" ? 0 : shown.indexOf(to.id) + (to.edge === "after" ? 1 : 0), 0, id) });
    },
  });
  const widen = (p: Property) => (e: React.PointerEvent) => {
    if (e.button) return;
    e.preventDefault();
    e.stopPropagation();
    const [start, from] = [e.clientX, widthOf(view, p)];
    let width = from;
    const move = (e: PointerEvent) => setSize({ field: p.id, width: (width = Math.round(Math.max(60, Math.min(1200, from + e.clientX - start)))) });
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      setSize(null);
      if (width !== from) look(db, view, { widths: { ...view.widths, [p.id]: width } });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };
  const widths = columns.map((p) => (size?.field === p.id ? size.width : widthOf(view, p)));
  const template = widths.map((w) => w + "px").join(" ") + (editable ? " minmax(40px, 1fr)" : " 1fr");
  const total = widths.reduce((a, b) => a + b, 0);
  const more = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!more.current) return;
    const watch = new IntersectionObserver((seen) => seen.some((s) => s.isIntersecting) && setLimit((n) => n + PART), { rootMargin: "800px" });
    watch.observe(more.current);
    return () => watch.disconnect();
  });
  let drawn = 0;
  const edited = at && editing && lines.find((r) => r.id === at.row);
  const place = at && editing ? cellAt(at) : null;
  return (
    <div ref={area} className="db-area overflow-x-auto overscroll-x-contain">
      <div role="grid" aria-label={view.name} aria-rowcount={rows.length + 1} aria-colcount={columns.length} className="text-sm" style={{ minWidth: total + (editable ? 40 : 0) }} onKeyDown={onKey}
        onCopy={(e) => { const c = words(e); if (c) e.preventDefault(), e.clipboardData.setData("text/plain", c.property.id === "title" ? c.row.title : wordsOf(c.row, c.property)); }}
        onPaste={(e) => {
          const c = editable && words(e);
          if (!c) return;
          e.preventDefault();
          const text = e.clipboardData.getData("text/plain").trim();
          const value = c.property.id === "title" ? undefined : valueIn(text, c.property);
          if (c.property.id === "title") change(db.id, [{ do: "set", row: c.row.id, title: text.replace(/\s+/g, " ").slice(0, 200) }]);
          else if (value !== undefined) setValue(db, c.row.id, c.property.id, value);
        }}
      >
        <div role="row" className="grid border-y" style={{ gridTemplateColumns: template }}>
          {columns.map((p) => (
            <div key={p.id} role="columnheader" data-column={p.id} data-drag aria-sort={view.sorts[0]?.field === p.id ? (view.sorts[0].down ? "descending" : "ascending") : undefined} className={cn("relative min-w-0 not-last:border-r", drag.place?.id === p.id && "before:absolute before:inset-y-0 before:z-2 before:w-0.5 before:bg-brand", drag.place?.id === p.id && (drag.place.edge === "before" ? "before:-left-px" : "before:-right-px"))}>
              <Popover open={menu === p.id} onOpenChange={(open) => setMenu(open ? p.id : null)}>
                <PopoverTrigger asChild disabled={!editable}>
                  <button type="button" className="flex h-[33px] w-full min-w-0 items-center gap-1.5 px-2 text-[13px] text-muted-foreground enabled:hover:bg-accent data-[state=open]:bg-accent pointer-coarse:h-11 [&>svg]:size-3.5 [&>svg]:flex-none" onPointerDown={editable && p.id !== "title" ? drag.press(p.id) : undefined}>
                    {kindIcons[p.id === "title" ? "title" : p.type]} <span className="truncate">{p.name}</span>
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" collisionPadding={8} className="w-[260px] p-0"><PropertyMenu db={db} view={view} id={p.id} onDone={() => setMenu(null)} /></PopoverContent>
              </Popover>
              {editable && <div className="absolute inset-y-0 -right-[5px] z-3 w-[9px] cursor-col-resize touch-none after:absolute after:inset-y-0 after:left-1 after:w-0.5 hover:after:bg-brand pointer-coarse:hidden" aria-hidden="true" onPointerDown={widen(p)} />}
            </div>
          ))}
          {editable && (
            <Popover open={menu === "+"} onOpenChange={(open) => setMenu(open ? "+" : null)}>
              <PopoverTrigger asChild><button type="button" className="grid h-[33px] w-10 place-items-center text-faint hover:bg-accent hover:text-foreground pointer-coarse:h-11 [&_svg]:size-4" aria-label="Add a property" title="Add a property"><Plus /></button></PopoverTrigger>
              <PopoverContent align="end" collisionPadding={8} className="w-[260px] p-0"><NewProperty db={db} view={view} onDone={() => setMenu(null)} /></PopoverContent>
            </Popover>
          )}
        </div>
        {parts.map((group) => {
          const all = group?.rows ?? rows;
          const closed = !!group && shut.includes(group.key);
          const visible = closed ? [] : all.slice(0, Math.max(0, limit - drawn));
          drawn += visible.length;
          return (
            <div key={group?.key ?? "all"} role="rowgroup" aria-label={group?.name}>
              {group && by && <GroupHead group={group} closed={closed} onClick={() => setShut(closed ? shut.filter((k) => k !== group.key) : [...shut, group.key])} />}
              {visible.map((row, i) => (
                <Line key={row.id} db={db} row={row} columns={columns} template={template} editable={editable} phone={phone} at={at?.row === row.id ? at.field : undefined} first={!at && row === lines[0]} mark={drag.place?.id === row.id ? drag.place.edge : undefined} before={all[i - 1]} after={all[i + 1]} actions={actions} press={drag.press} onCell={(field, edit) => (edit ? go({ row: row.id, field }, {}) : setAt({ row: row.id, field }))} />
              ))}
              {editable && !closed && (
                <button type="button" className="flex h-[34px] w-full items-center gap-2 border-b px-2 text-[13.5px] text-faint hover:bg-accent/55 hover:text-muted-foreground pointer-coarse:h-11 [&_svg]:size-4" onClick={() => actions.add(group && by ? { [by.id]: valueFor(by, group.key) } : {}, all.at(-1)?.id)}>
                  <Plus /> <span className="sticky left-8">New</span>
                </button>
              )}
            </div>
          );
        })}
        {lines.length > limit && <div ref={more} className="h-10" />}
      </div>
      {edited && place && (
        <ValueEditor key={at.row + at.field} db={db} row={edited} property={columns.find((c) => c.id === at.field)!} at={place} first={editing.first} onDone={(then) => {
          const next = then === "next" ? along(at, 1) : then === "back" ? along(at, -1) : then === "down" ? (beside(at, 0, 1) ?? at) : at;
          go(next);
        }} />
      )}
    </div>
  );
}
export function GroupHead({ group, closed, onClick, children }: { group: Group; closed: boolean; onClick: () => void; children?: ReactNode }) {
  return (
    <div className="sticky left-0 flex h-[42px] w-fit items-center gap-1.5 pt-1">
      <button type="button" className="flex items-center gap-1.5 rounded-md py-1 pr-2 pl-0.5 text-[13.5px] hover:bg-accent pointer-coarse:min-h-11" aria-expanded={!closed} onClick={onClick}>
        <ChevronRight className={cn("size-4 text-faint transition-transform motion-reduce:transition-none", !closed && "rotate-90")} />
        {group.option ? <Chip option={group.option} /> : <span className="font-[530] text-muted-foreground">{group.name}</span>}
        <span className="text-[13px] text-faint tabular-nums">{group.rows.length}</span>
      </button>
      {children}
    </div>
  );
}

type LineProps = { db: Database; row: Row; columns: Property[]; template: string; editable: boolean; phone: boolean; at?: string; first: boolean; mark?: "before" | "after"; before?: Row; after?: Row; actions: Layout["actions"]; press: (id: string) => (e: React.PointerEvent<HTMLElement>) => void; onCell: (field: string, edit: boolean) => void };
const same = (a: LineProps, b: LineProps) =>
  a.row === b.row && a.template === b.template && a.at === b.at && a.first === b.first && a.mark === b.mark && a.db.properties === b.db.properties && a.editable === b.editable && a.phone === b.phone && a.before?.id === b.before?.id && a.after?.id === b.after?.id && a.columns.length === b.columns.length && a.columns.every((c, i) => c.id === b.columns[i].id && c === b.columns[i] || (c.id === "title" && b.columns[i].id === "title" && c.name === b.columns[i].name));
const Line = memo(function Line(props: LineProps) {
  const { db, row, columns, template, editable, phone, at, first, mark, before, after, actions, press, onCell } = props;
  const [menu, setMenu] = useState(false);
  return (
    <div role="row" data-row={row.id} data-drag className={cn("group/line relative grid border-b hover:bg-accent/40", mark && "before:absolute before:inset-x-0 before:z-2 before:h-0.5 before:bg-brand", mark && (mark === "before" ? "before:-top-px" : "before:-bottom-px"))} style={{ gridTemplateColumns: template }}>
      {editable && (
        <DropdownMenu modal={false} open={menu} onOpenChange={(open) => open || setMenu(false)}>
          <DropdownMenuTrigger asChild>
            <button type="button" tabIndex={-1} className="db-grip absolute top-1 -left-[21px] z-2 grid h-[26px] w-[19px] cursor-grab touch-none place-items-center rounded-[5px] text-faint opacity-0 group-hover/line:opacity-100 hover:bg-accent data-[state=open]:opacity-100 [&_svg]:size-4" aria-label={"Options for " + (row.title || "Untitled")} title="Drag to move, click for a menu"
              // The menu opens when it is let go, so that it can be dragged.
              onPointerDown={(e) => (e.preventDefault(), press(row.id)(e))} onClick={() => setMenu(true)}><GripVertical /></button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" collisionPadding={8}><RowMenuItems actions={actions} row={row} before={before} after={after} /></DropdownMenuContent>
        </DropdownMenu>
      )}
      {columns.map((p) => {
        const title = p.id === "title";
        return (
          <div
            key={p.id}
            role="gridcell"
            data-field={p.id}
            tabIndex={at === p.id || (first && title) ? 0 : -1}
            className={cn("relative flex min-h-[34px] min-w-0 items-center px-2 py-1.5 leading-[21px] outline-none not-last:border-r focus-visible:shadow-[inset_0_0_0_2px_var(--brand)] pointer-coarse:min-h-11", title && "font-[530]", at === p.id && "z-1", editable && !isKnown(p.type) && "cursor-default")}
            onFocus={(e) => e.target === e.currentTarget && at !== p.id && onCell(p.id, false)}
            onClick={() => (title && (phone || !editable) ? actions.open(row.id) : p.type === "checkbox" && !title ? onCell(p.id, false) : onCell(p.id, editable && (title || !isKnown(p.type))))}
          >
            {title ? <Title row={row} className="flex-1 truncate" /> : <Shown db={db} row={row} property={p} onCheck={editable ? (on) => setValue(db, row.id, p.id, on || null) : undefined} />}
            {title && !phone && (
              <button type="button" tabIndex={-1} className="-my-1 ml-1 hidden h-6 flex-none items-center gap-1 rounded-[5px] border border-input bg-popover px-1.5 text-[12px] font-normal text-muted-foreground group-hover/line:flex hover:text-foreground [&_svg]:size-3.5" onClick={(e) => (e.stopPropagation(), actions.open(row.id))}><PanelRight /> Open</button>
            )}
          </div>
        );
      })}
    </div>
  );
}, same);
