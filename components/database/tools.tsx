"use client";

// What a view shows and in which way: its filters, order, layout and properties.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { ArrowDown, ArrowDownUp, ArrowUp, CalendarDays, ChevronLeft, ChevronRight, Columns3, CopyPlus, Download, Eye, EyeOff, GalleryHorizontalEnd, GripVertical, Group, List as ListIcon, ListFilter, Plus, Table as TableIcon, Trash2, Upload, X } from "lucide-react";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { canGroup } from "@/lib/database/change";
import { cellsOf, intoDatabase, parseCsv, writeCsv } from "@/lib/database/csv";
import { newOptionId, newPropertyId, newViewId } from "@/lib/database/ids";
import { hasOptions, nextColour, numberIn, stagesNow, turned } from "@/lib/database/values";
import { fieldOf, groupBy, isDone, layoutName, needsValue, testName, testsOf, titleOf, viewFor } from "@/lib/database/view";
import { change, loadDatabases, undo, useDatabases } from "@/lib/databases";
import { plural } from "@/lib/format";
import { useNotes } from "@/lib/notes";
import { kinds, layouts, type Change, type Database, type Filter, type Kind, type Layout, type Property, type Row, type Value, type View } from "@/lib/schema/database";
import { under, useDrag } from "./use-drag";
import { Chip, DatePicker, dayName, kindIcons, kindNames, OptionForm, OptionPicker, RowPicker, useOther } from "./values";

export const layoutIcons: Record<Layout, ReactNode> = { table: <TableIcon />, board: <Columns3 />, list: <ListIcon />, calendar: <CalendarDays />, gallery: <GalleryHorizontalEnd /> };
export const look = (db: Database, view: View, to: Partial<View>) => change(db.id, [{ do: "look", view: view.id, change: to }]);
export const line = "flex min-h-[34px] w-full items-center gap-2.5 rounded-md px-2 text-left text-[13.5px] hover:bg-accent pointer-coarse:min-h-11 [&>svg]:size-4 [&>svg]:flex-none [&>svg]:text-muted-foreground";
const Rule = () => <div className="mx-1 my-1.5 h-px bg-border" />;
const field = "h-8 min-w-0 rounded-md bg-secondary px-2 text-[13.5px] outline-none! placeholder:text-faint max-sm:text-base pointer-coarse:h-11";

/** Something to choose, as wide as its words. */
export function Choose<T extends string>({ value, options, onPick, label, className, quiet, face }: { /** On the button, for what adds something. */ face?: ReactNode; value?: T; options: { id: T; name: string; icon?: ReactNode }[]; onPick: (id: T) => void; label: string; className?: string; quiet?: boolean }) {
  const now = options.find((o) => o.id === value);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={label + (now ? ": " + now.name : "")} className={cn("flex h-8 min-w-0 items-center gap-1.5 rounded-md px-2 text-[13.5px] pointer-coarse:h-11 [&>svg]:size-3.5 [&>svg]:flex-none [&>svg]:text-muted-foreground", quiet ? "text-muted-foreground hover:bg-accent hover:text-foreground" : "bg-secondary", className)}>
          {face ?? <>{now?.icon} <span className="truncate">{now?.name ?? "Choose"}</span></>}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" collisionPadding={8} className="max-h-[320px] min-w-[160px] overflow-y-auto">
        {options.map((o) => <DropdownMenuItem key={o.id} onSelect={() => onPick(o.id)}>{o.icon} {o.name}</DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
const fieldsOf = (db: Database) => [titleOf(db), ...db.properties].map((p) => ({ id: p.id, name: p.name || "Untitled", icon: kindIcons[p.id === "title" ? "title" : p.type] }));
/** A button of the bar, coloured while what it does is in use. */
const Bar = ({ on, label, children, ...props }: { on?: boolean; label: string; children: ReactNode } & React.ComponentProps<"button">) => (
  <Button variant="ghost" size="icon" className={cn("size-[30px] pointer-coarse:h-11 pointer-coarse:w-[38px]", on ? "text-brand-ink" : "text-muted-foreground")} aria-label={label} title={label} {...props}>{children}</Button>
);

export function FilterMenu({ db, view }: { db: Database; view: View }) {
  const set = (filters: Filter[]) => look(db, view, { filters });
  const { filters } = view;
  const on = filters.filter((f) => isDone(db, f)).length;
  const change = (i: number, to: Partial<Filter>) => set(filters.map((f, j) => (i === j ? { ...f, ...to } : f)));
  return (
    <Popover>
      <PopoverTrigger asChild><Bar on={on > 0} label={on ? plural(on, "filter") : "Filter"}><ListFilter /></Bar></PopoverTrigger>
      <PopoverContent align="end" collisionPadding={8} className="w-[min(470px,calc(100vw-16px))] p-2" aria-label="Filters">
        {filters.map((f, i) => {
          const property = fieldOf(db, f.field);
          if (!property) return null;
          return (
            <div key={i} className="flex flex-wrap items-center gap-1 pb-1.5" role="group" aria-label={"Filter by " + property.name}>
              <Choose label="Property" className="max-w-[140px]" value={f.field} options={fieldsOf(db)} onPick={(field) => change(i, { field, test: testsOf(fieldOf(db, field)!.type)[0], value: undefined })} />
              <Choose label="Condition" quiet className="max-w-[140px]" value={f.test} options={testsOf(property.type).map((test) => ({ id: test, name: testName(test, property.type) }))} onPick={(test) => change(i, { test, ...(needsValue(test) ? {} : { value: undefined }) })} />
              <span className="flex min-w-[120px] flex-1">{needsValue(f.test) && <FilterValue db={db} property={property} value={f.value} onChange={(value) => change(i, { value })} />}</span>
              <Button variant="ghost" size="icon" className="size-8 text-faint pointer-coarse:size-11" aria-label="Remove filter" onClick={() => set(filters.filter((_, j) => i !== j))}><X /></Button>
            </div>
          );
        })}
        <div className="flex items-center gap-1">
          <Choose label="Add a filter" quiet face={<><Plus /> Add filter</>} options={fieldsOf(db)} onPick={(field) => set([...filters, { field, test: testsOf(fieldOf(db, field)!.type)[0] }])} />
          {filters.length > 1 && <Choose label="Match" quiet className="ml-auto" value={view.any ? "any" : "all"} options={[{ id: "all", name: "All of them" }, { id: "any", name: "Any of them" }]} onPick={(to) => look(db, view, { any: to === "any" })} />}
        </div>
      </PopoverContent>
    </Popover>
  );
}
function FilterValue({ db, property, value, onChange }: { db: Database; property: Property; value?: Value; onChange: (value: Value | undefined) => void }) {
  const [text, setText] = useState(typeof value === "string" || typeof value === "number" ? String(value) : "");
  const other = useOther(property.type === "relation" ? property.database : undefined);
  if (property.type === "checkbox") return <Choose label="Value" value={value === false ? "no" : "yes"} options={[{ id: "yes", name: "Checked" }, { id: "no", name: "Not checked" }]} onPick={(to) => onChange(to === "yes")} />;
  const picks = hasOptions(property.type) || property.type === "relation";
  if (!picks && !["date", "created", "edited"].includes(property.type))
    return <input className={cn(field, "w-full")} aria-label="Value" placeholder="Value" value={text} inputMode={property.type === "number" ? "decimal" : undefined} onChange={(e) => (setText(e.target.value), onChange(property.type === "number" ? numberIn(e.target.value) : e.target.value))} />;
  const ids = (Array.isArray(value) ? value : value ? [value] : []) as string[];
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Value" className={cn(field, "flex w-full items-center gap-1 overflow-hidden text-left")}>
          {hasOptions(property.type) ? ids.map((id) => { const o = property.options?.find((o) => o.id === id); return o && <Chip key={o.id} option={o} />; }) : property.type === "relation" ? <span className="truncate">{ids.flatMap((id) => other?.rows.find((r) => r.id === id)?.title ?? []).join(", ")}</span> : value === "today" ? "Today" : typeof value === "string" ? dayName(value) : null}
          {!ids.length && value === undefined && <span className="text-faint">Value</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={8} className={cn("p-0", picks ? "w-[260px]" : "w-[252px]")}>
        {hasOptions(property.type) ? <OptionPicker db={db} property={{ ...property, type: "multi" }} value={ids} onChange={(ids) => onChange(ids.length ? ids : undefined)} /> : property.type === "relation" ? <RowPicker database={property.database} value={ids} onChange={(ids) => onChange(ids.length ? ids : undefined)} /> : <DatePicker today value={value as string | undefined} onPick={(day) => onChange(day ?? undefined)} />}
      </PopoverContent>
    </Popover>
  );
}
export function SortMenu({ db, view }: { db: Database; view: View }) {
  const { sorts } = view;
  const set = (sorts: View["sorts"]) => look(db, view, { sorts });
  const known = sorts.filter((s) => fieldOf(db, s.field));
  return (
    <Popover>
      <PopoverTrigger asChild><Bar on={known.length > 0} label={known.length ? "Sorted by " + known.map((s) => fieldOf(db, s.field)!.name).join(", ") : "Sort"}><ArrowDownUp /></Bar></PopoverTrigger>
      <PopoverContent align="end" collisionPadding={8} className="w-[min(320px,calc(100vw-16px))] p-2" aria-label="Order">
        {sorts.map((s, i) => fieldOf(db, s.field) && (
          <div key={i} className="flex items-center gap-1 pb-1.5">
            <Choose label="Sort by" className="flex-1" value={s.field} options={fieldsOf(db)} onPick={(field) => set(sorts.map((x, j) => (i === j ? { field } : x)))} />
            <Button variant="ghost" size="sm" className="h-8 text-muted-foreground pointer-coarse:h-11" aria-label={s.down ? "Descending" : "Ascending"} onClick={() => set(sorts.map((x, j) => (i === j ? { ...x, down: !x.down } : x)))}>{s.down ? <ArrowDown /> : <ArrowUp />}{s.down ? "Down" : "Up"}</Button>
            <Button variant="ghost" size="icon" className="size-8 text-faint pointer-coarse:size-11" aria-label="Remove" onClick={() => set(sorts.filter((_, j) => i !== j))}><X /></Button>
          </div>
        ))}
        {sorts.length < 5 && <Choose label="Add an order" quiet face={<><Plus /> Add sort</>} options={fieldsOf(db).filter((f) => !sorts.some((s) => s.field === f.id))} onPick={(field) => set([...sorts, { field }])} />}
      </PopoverContent>
    </Popover>
  );
}

/** A layout, with the property it can't do without. */
export function addView(db: Database, layout: Layout): string {
  const changes: Change[] = [];
  let properties = db.properties;
  const need = (property: Property) => {
    changes.push({ do: "property", property, view: db.views.find((v) => v.layout === "table")?.id });
    properties = [...properties, property];
  };
  if (layout === "board" && !properties.some((p) => canGroup(p.type))) need({ id: newPropertyId(), name: "Status", type: "status", options: stagesNow() });
  if (layout === "calendar" && !properties.some((p) => p.type === "date")) need({ id: newPropertyId(), name: "Date", type: "date" });
  const view = viewFor({ properties }, layout);
  change(db.id, [...changes, { do: "view", view }]);
  return view.id;
}
export function LayoutPicker({ value, onPick }: { value?: Layout; onPick: (layout: Layout) => void }) {
  return (
    <div className="grid grid-cols-5 gap-1" role="group" aria-label="Layout">
      {layouts.map((layout) => (
        <button key={layout} type="button" aria-pressed={layout === value} className="flex h-[54px] flex-col items-center justify-center gap-1.5 rounded-md text-[11.5px] text-muted-foreground hover:bg-accent aria-pressed:bg-secondary aria-pressed:text-foreground [&_svg]:size-[17px]" onClick={() => onPick(layout)}>
          {layoutIcons[layout]} {layoutName[layout]}
        </button>
      ))}
    </div>
  );
}
/** The settings of a view. */
export function ViewMenu({ db, view, onView }: { db: Database; view: View; onView: (id: string) => void }) {
  const [name, setName] = useState(view.name);
  useEffect(() => setName(view.name), [view.name]);
  const group = groupBy(db, view);
  const change_ = (layout: Layout) => {
    if (layout === view.layout) return;
    const fresh = viewFor(db, layout);
    const changes: Change[] = [];
    let { group = view.group, date } = fresh;
    const need = (property: Property) => (changes.push({ do: "property", property }), property.id);
    if (layout === "board" && !group) group = need({ id: newPropertyId(), name: "Status", type: "status", options: stagesNow() });
    if (layout === "calendar" && !date) date = need({ id: newPropertyId(), name: "Date", type: "date" });
    change(db.id, [...changes, { do: "look", view: view.id, change: { layout, ...(view.name === layoutName[view.layout] ? { name: layoutName[layout] } : {}), ...(group ? { group } : {}), ...(date ? { date } : {}), ...(layout === "table" ? { shown: fresh.shown } : {}) } }]);
  };
  const dates = db.properties.filter((p) => p.type === "date");
  const groups = db.properties.filter((p) => canGroup(p.type));
  return (
    <div className="p-2">
      <input className={cn(field, "mb-2 w-full")} aria-label="Name of the view" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== view.name && look(db, view, { name: name.trim() })} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && e.currentTarget.blur()} />
      <LayoutPicker value={view.layout} onPick={change_} />
      <Rule />
      {view.layout === "calendar" ? (
        <Setting icon={<CalendarDays />} name="By"><Choose label="Date" quiet value={view.date ?? undefined} options={dates.map((p) => ({ id: p.id, name: p.name }))} onPick={(date) => look(db, view, { date })} /></Setting>
      ) : (
        groups.length > 0 && <Setting icon={<Group />} name="Group by"><Choose label="Group by" quiet value={group?.id ?? ""} options={[...(view.layout === "board" ? [] : [{ id: "", name: "Nothing" }]), ...groups.map((p) => ({ id: p.id, name: p.name }))]} onPick={(id) => look(db, view, { group: id || null })} /></Setting>
      )}
      {db.properties.length > 0 && <><Rule /><Properties db={db} view={view} /></>}
      <Rule />
      <button type="button" className={line} onClick={() => { const copy = { ...view, id: newViewId(), name: view.name + " (copy)" }; change(db.id, [{ do: "view", view: copy }]); onView(copy.id); }}><CopyPlus /> Duplicate</button>
      {db.views.length > 1 && <button type="button" className={cn(line, "text-danger [&>svg]:text-danger!")} onClick={() => { change(db.id, [{ do: "unview", view: view.id }]); toast(`“${view.name}” removed.`, { action: { label: "Undo", run: () => change(db.id, [{ do: "view", view }]) } }); }}><Trash2 /> Delete view</button>}
    </div>
  );
}
const Setting = ({ icon, name, children }: { icon: ReactNode; name: string; children: ReactNode }) => (
  <div className="flex min-h-[34px] items-center gap-2.5 px-2 text-[13.5px] [&>svg]:size-4 [&>svg]:text-muted-foreground">{icon} <span className="flex-1">{name}</span> {children}</div>
);
/** Which properties show, in which order. */
function Properties({ db, view }: { db: Database; view: View }) {
  const shown = view.shown.flatMap((id) => db.properties.find((p) => p.id === id) ?? []);
  const all = [...shown, ...db.properties.filter((p) => !shown.includes(p))];
  const set = (shown: string[]) => look(db, view, { shown });
  const drag = useDrag<{ id: string; edge: "before" | "after" }>({
    find: (x, y, id) => {
      const at = under(x, y, "property");
      return at && at.id !== id ? { id: at.id, edge: y < at.box.top + at.box.height / 2 ? "before" : "after" } : null;
    },
    drop: (id, to) => {
      const ids = shown.map((p) => p.id).filter((p) => p !== id);
      const i = ids.indexOf(to.id);
      set(i < 0 ? [...ids, id] : ids.toSpliced(i + (to.edge === "after" ? 1 : 0), 0, id));
    },
  });
  const move = (id: string, by: number) => {
    const ids = shown.map((p) => p.id);
    const i = ids.indexOf(id);
    if (i < 0 || i + by < 0 || i + by >= ids.length) return;
    ids.splice(i + by, 0, ...ids.splice(i, 1));
    set(ids);
  };
  return (
    <div role="group" aria-label="Properties" className="max-h-[250px] overflow-y-auto overscroll-contain">
      {all.map((p) => {
        const on = shown.includes(p);
        const mark = drag.place?.id === p.id ? drag.place.edge : undefined;
        return (
          <div key={p.id} data-drag data-property={p.id} className={cn("relative flex min-h-[34px] items-center gap-1 rounded-md pr-1 text-[13.5px] hover:bg-accent pointer-coarse:min-h-11", !on && "text-faint", mark && "before:absolute before:inset-x-1 before:h-0.5 before:rounded-full before:bg-brand", mark && (mark === "before" ? "before:top-0" : "before:bottom-0"))}>
            <button type="button" className="grid h-7 w-5 cursor-grab touch-none place-items-center text-faint [&_svg]:size-3.5" aria-label={`Move ${p.name}. Arrow keys change its place`} onPointerDown={drag.press(p.id)} onKeyDown={(e) => { const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0; if (by) e.preventDefault(), move(p.id, by); }}><GripVertical /></button>
            <span className="[&_svg]:size-4 [&_svg]:text-muted-foreground">{kindIcons[p.type]}</span>
            <span className="min-w-0 flex-1 truncate pl-1">{p.name || "Untitled"}</span>
            <button type="button" className="grid size-7 place-items-center rounded-md text-muted-foreground hover:text-foreground pointer-coarse:size-11 [&_svg]:size-4" aria-pressed={on} aria-label={(on ? "Hide " : "Show ") + p.name} onClick={() => set(on ? shown.filter((x) => x !== p).map((x) => x.id) : [...shown.map((x) => x.id), p.id])}>{on ? <Eye /> : <EyeOff />}</button>
          </div>
        );
      })}
    </div>
  );
}

const undoing = (db: Database, message: string) => toast(message, { ms: 8000, action: { label: "Undo", run: () => undo(db.id) } });
/** Kinds to choose from, and for a relation the database it leads to. */
export function KindPicker({ value, onPick }: { value?: Kind; onPick: (kind: Kind, database?: string) => void }) {
  const [relating, setRelating] = useState(false);
  const list = useDatabases((s) => s.list);
  const notes = useNotes((s) => s.list);
  useEffect(() => void (relating && loadDatabases().catch(() => {})), [relating]);
  if (relating)
    return (
      <div className="max-h-[320px] overflow-y-auto" role="group" aria-label="Relation to">
        <button type="button" className={cn(line, "text-muted-foreground")} onClick={() => setRelating(false)}><ChevronLeft /> Relation to</button>
        {list?.map((d) => <button key={d.id} type="button" className={line} onClick={() => onPick("relation", d.id)}><TableIcon /> <span className="truncate">{d.name || notes?.find((n) => n.links?.includes(d.id))?.name || "Untitled"}</span></button>)}
      </div>
    );
  return (
    <div className="max-h-[320px] overflow-y-auto" role="group" aria-label="Kind of property">
      {kinds.map((kind) => (
        <button key={kind} type="button" aria-pressed={kind === value} className={line} onClick={() => (kind === "relation" ? setRelating(true) : onPick(kind))}>
          {kindIcons[kind]} <span className="flex-1">{kindNames[kind]}</span> {kind === "relation" && <ChevronRight />} {kind === value && <span className="size-1.5 rounded-full bg-brand" />}
        </button>
      ))}
    </div>
  );
}
/** Chosen by kind; its name can be written at once. */
export function NewProperty({ db, view, after, onDone }: { db: Database; view?: View; after?: string; onDone: (id: string) => void }) {
  const [name, setName] = useState("");
  const add = (type: Kind, database?: string) => {
    const property: Property = { id: newPropertyId(), name: name.trim() || kindNames[type], type, ...(type === "status" ? { options: stagesNow() } : hasOptions(type) ? { options: [] } : {}), ...(database ? { database } : {}) };
    change(db.id, [{ do: "property", property, ...(view ? { view: view.id } : {}), ...(after ? { after } : {}) }]);
    onDone(property.id);
  };
  return (
    <div className="p-2">
      <input autoFocus className={cn(field, "mb-1.5 w-full")} placeholder="Name of the property" aria-label="Name of the property" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && name.trim() && add("text")} />
      <KindPicker onPick={add} />
    </div>
  );
}
export function PropertyMenu({ db, view, id, onDone }: { db: Database; view?: View; id: string; onDone: () => void }) {
  const property = fieldOf(db, id);
  const [page, setPage] = useState<"kind" | "options">();
  const [option, setOption] = useState<string>();
  const [name, setName] = useState(property?.name ?? "");
  const latest = useRef(() => {});
  latest.current = () => {
    if (!property || !name.trim() || name === property.name) return;
    change(db.id, [id === "title" ? { do: "name", label: name.trim() } : { do: "rename", property: id, name: name.trim() }]);
  };
  useEffect(() => () => latest.current(), []);
  if (!property) return null;
  const title = id === "title";
  const turn = (type: Kind, database?: string) => {
    if (type === property.type && type !== "relation") return onDone();
    const into = { ...turned(db, { ...property, name: name.trim() || property.name }, type, newPropertyId()), ...(database ? { database } : {}) };
    onDone();
    change(db.id, [{ do: "turn", property: id, into }]);
    undoing(db, `“${into.name}” is now: ${kindNames[type]}.`);
  };
  const edited = property.options?.find((o) => o.id === option);
  if (edited) return <OptionForm db={db} property={property} option={edited} onDone={() => setOption(undefined)} />;
  if (page)
    return (
      <div className="p-2">
        <button type="button" className={cn(line, "text-muted-foreground")} onClick={() => setPage(undefined)}><ChevronLeft /> {page === "kind" ? "Kind" : "Options"}</button>
        {page === "kind" ? (
          <KindPicker value={property.type} onPick={turn} />
        ) : (
          <div className="max-h-[300px] overflow-y-auto">
            {property.options?.map((o) => <button key={o.id} type="button" className={line} onClick={() => setOption(o.id)}><Chip option={o} /> <ChevronRight className="ml-auto" /></button>)}
            <button type="button" className={cn(line, "text-muted-foreground")} onClick={() => { const made = { id: newOptionId(), name: "New", color: nextColour(property.options), ...(property.type === "status" ? { stage: "todo" as const } : {}) }; change(db.id, [{ do: "option", property: id, option: made }]); setOption(made.id); }}><Plus /> Add an option</button>
          </div>
        )}
      </div>
    );
  const sort = (down: boolean) => (look(db, view!, { sorts: [{ field: id, ...(down ? { down } : {}) }] }), onDone());
  return (
    <div className="p-2">
      <input className={cn(field, "mb-1.5 w-full")} aria-label="Name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && onDone()} />
      {!title && <button type="button" className={line} onClick={() => setPage("kind")}>{kindIcons[property.type]} <span className="flex-1">{kindNames[property.type]}</span> <ChevronRight /></button>}
      {hasOptions(property.type) && <button type="button" className={line} onClick={() => setPage("options")}><ListIcon /> <span className="flex-1">Options</span> <span className="text-faint">{property.options?.length || ""}</span> <ChevronRight /></button>}
      {view && (
        <>
          {!title && <Rule />}
          <button type="button" className={line} onClick={() => sort(false)}><ArrowUp /> Sort up</button>
          <button type="button" className={line} onClick={() => sort(true)}><ArrowDown /> Sort down</button>
        </>
      )}
      {!title && (
        <>
          <Rule />
          {view && <button type="button" className={line} onClick={() => (look(db, view, { shown: view.shown.filter((p) => p !== id) }), onDone())}><EyeOff /> Hide</button>}
          <button type="button" className={cn(line, "text-danger [&>svg]:text-danger!")} onClick={() => { onDone(); change(db.id, [{ do: "drop", property: id }]); undoing(db, `“${property.name}” deleted.`); }}><Trash2 /> Delete</button>
        </>
      )}
    </div>
  );
}

// CSV ------------------------------------------------------------------------------------
export function CsvItems({ db, view, rows, name, nameOf, onFile }: { db: Database; view: View; rows: Row[]; name: string; nameOf: (id: string) => string | undefined; onFile: () => void }) {
  const save = () => {
    const fields = ["title", ...view.shown, ...db.properties.map((p) => p.id).filter((id) => !view.shown.includes(id))];
    // A spreadsheet takes it for UTF-8 only with this mark.
    const url = URL.createObjectURL(new Blob(["﻿" + writeCsv(cellsOf(db, rows, fields, nameOf))], { type: "text/csv" }));
    Object.assign(document.createElement("a"), { href: url, download: (name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "Database") + ".csv" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  return (
    <>
      <DropdownMenuItem onSelect={onFile}><Upload /> Import CSV</DropdownMenuItem>
      <DropdownMenuItem onSelect={save}><Download /> Export CSV</DropdownMenuItem>
    </>
  );
}
export async function importCsv(db: Database, view: View, file: File) {
  if (file.size > 3_000_000) return void toast("This file is too large. It can have 3 MB.", { tone: "error" });
  const cells = parseCsv(await file.text());
  if (cells.length < 2) return void toast("There are no rows in this file.", { tone: "error" });
  const changes = intoDatabase(db, cells, view.id);
  change(db.id, changes);
  toast(plural(changes.reduce((n, c) => n + (c.do === "add" ? c.rows.length : 0), 0), "row") + " added.");
}
