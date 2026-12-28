"use client";

// What a property's value looks like, and how it is changed.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { cn } from "cn";
import { ArrowUpRight, CalendarDays, CalendarPlus, Check, ChevronLeft, ChevronRight, CircleDot, Clock, Ellipsis, Hash, Link2, List, Loader, SquareCheck, Text, Trash2, X } from "lucide-react";
import { Statement } from "@/components/statement";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { newOptionId } from "@/lib/database/ids";
import { dateIn, dayOf, isDate, nextColour, numberIn, optionsOf, valueOf } from "@/lib/database/values";
import { monthAfter, pageOf } from "@/lib/database/view";
import { change, databaseNow, openDatabase, useDatabases } from "@/lib/databases";
import { safeHref } from "@/lib/editor/schema";
import { colours, stages, type Colour, type Database, type Kind, type Option, type Property, type Row, type Stage, type Value } from "@/lib/schema/database";

export const kindIcons: Record<Kind | "title", ReactNode> = {
  title: <Text />, text: <Text />, number: <Hash />, select: <CircleDot />, multi: <List />, status: <Loader />, date: <CalendarDays />, checkbox: <SquareCheck />, link: <Link2 />, relation: <ArrowUpRight />, created: <Clock />, edited: <CalendarPlus />,
};
export const kindNames: Record<Kind, string> = { text: "Text", number: "Number", select: "Select", multi: "Several choices", status: "Status", date: "Date", checkbox: "Checkbox", link: "Link", relation: "Relation", created: "Created", edited: "Last edited" };
export const stageNames: Record<Stage, string> = { todo: "To do", doing: "In progress", done: "Done" };
export const setValue = (db: Database, row: string, property: string, value: Value | null) => change(db.id, [{ do: "set", row, values: { [property]: value } }]);

const thisYear = new Date().getFullYear();
export function dayName(day: string) {
  const at = new Date(day.length > 10 ? day : day + "T12:00:00");
  return at.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(at.getFullYear() === thisYear ? {} : { year: "numeric" }) });
}
export function Chip({ option, className }: { option: Option; className?: string }) {
  return (
    <span className={cn("db-tone inline-flex h-[21px] max-w-full items-center gap-1.5 bg-[color-mix(in_srgb,var(--tone)_24%,transparent)] px-[7px] text-[13px] leading-none text-foreground", option.stage ? "rounded-full pr-2.5" : "rounded-[5px]", className)} data-tone={option.color}>
      {option.stage && <span className="size-[7px] flex-none rounded-full bg-(--tone)" aria-hidden="true" />}
      <span className="truncate leading-normal">{option.name || "Untitled"}</span>
    </span>
  );
}
/** The rows of another database, opened when something needs them. */
export function useOther(id?: string): Database | undefined {
  useEffect(() => void (id && !databaseNow(id) && openDatabase(id)), [id]);
  return useDatabases((s) => (id ? s.held[id]?.db : undefined));
}
function Related({ property, ids, wrap }: { property: Property; ids: string[]; wrap?: boolean }) {
  const other = useOther(property.database);
  const rows = ids.flatMap((id) => other?.rows.find((r) => r.id === id) ?? []);
  return (
    <span className={cn("flex min-w-0 gap-x-2.5 gap-y-0.5", wrap && "flex-wrap")}>
      {rows.map((r) => (
        <span key={r.id} className="truncate underline decoration-foreground/25 underline-offset-[3px]">{r.title || "Untitled"}</span>
      ))}
    </span>
  );
}
/** A value, or nothing when there is none. */
export function Shown({ db, row, property, wrap, onCheck }: { db: Database; row: Row; property: Property; wrap?: boolean; onCheck?: (on: boolean) => void }) {
  const value = valueOf(row, property);
  if (property.type === "checkbox")
    return (
      <span className={cn("grid size-[17px] flex-none place-items-center rounded-[4px] border-[1.5px] [&_svg]:size-3 [&_svg]:stroke-3", value ? "border-brand bg-brand text-white" : "border-foreground/40", onCheck && "cursor-pointer")} role={onCheck ? undefined : "img"} aria-label={onCheck ? undefined : value ? "Yes" : "No"} onClick={onCheck && ((e) => (e.stopPropagation(), onCheck(!value)))}>
        {value === true && <Check aria-hidden="true" />}
      </span>
    );
  if (value === undefined) return null;
  switch (property.type) {
    case "select":
    case "status":
    case "multi":
      return (
        <span className={cn("flex min-w-0 gap-1", wrap && "flex-wrap")}>
          {optionsOf(row, property).map((o) => <Chip key={o.id} option={o} className={wrap ? undefined : "min-w-0 flex-[0_1_auto]"} />)}
        </span>
      );
    case "date":
    case "created":
    case "edited":
      return <span className="truncate tabular-nums">{dayName(value as string)}</span>;
    case "number":
      return <span className="truncate tabular-nums">{(value as number).toLocaleString(undefined, { maximumFractionDigits: 10 })}</span>;
    case "relation":
      return <Related property={property} ids={value as string[]} wrap={wrap} />;
    case "link": {
      const to = safeHref(/^[a-z][a-z\d+.-]*:/i.test(value as string) ? (value as string) : "https://" + value);
      const words = (value as string).replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
      return to ? <a className="min-w-0 truncate underline decoration-foreground/25 underline-offset-[3px] hover:decoration-foreground" href={to} target="_blank" rel="noopener noreferrer" tabIndex={-1} onClick={(e) => e.stopPropagation()}>{words}</a> : <span className="truncate">{words}</span>;
    }
    default:
      return wrap ? <span className="min-w-0 whitespace-pre-wrap"><Words text={value as string} wrap /></span> : <Words text={value as string} />;
  }
}
/** What a row is called, with its formulas. */
export const Title = ({ row, className }: { row: Pick<Row, "title">; className?: string }) => <span className={cn("min-w-0", !row.title && "text-faint", className)}>{row.title ? <Words text={row.title} wrap /> : "Untitled"}</span>;
/** Words, with formulas and bold set as in a note. */
const Words = ({ text, wrap }: { text: string; wrap?: boolean }) =>
  /[$*`_[\\=~]/.test(text) ? <Statement text={text} className={wrap ? undefined : "block truncate"} /> : <span className={wrap ? "whitespace-[inherit] wrap-anywhere" : "truncate"}>{text}</span>;

// Changing ------------------------------------------------------------------------------
type Editor = { db: Database; row: Row; property: Property; at: HTMLElement; /** What was typed to begin with. */ first?: string; onDone: (then?: "next" | "back" | "down") => void };
/** Opens over the cell or line that it changes. */
export function ValueEditor(given: Editor) {
  const { property, at, db, row } = given;
  // Focus that moves on when it closes would close it a second time.
  const over = useRef(false);
  const onDone: Editor["onDone"] = (then) => {
    if (over.current) return;
    over.current = true;
    given.onDone(then);
  };
  const props = { ...given, onDone };
  const anchor = useMemo(() => ({ current: at }), [at]);
  const words = property.id === "title" || ["text", "number", "link"].includes(property.type);
  const box = at.getBoundingClientRect();
  return (
    <Popover open onOpenChange={(open) => open || onDone()}>
      <PopoverAnchor virtualRef={anchor as RefObject<HTMLElement>} />
      <PopoverContent
        align="start"
        collisionPadding={8}
        sideOffset={words ? -box.height : 2}
        className={cn("p-0", words && "animate-none! rounded-[8px]")}
        style={{ width: words ? Math.max(box.width, 240) : property.type === "date" ? 252 : 280 }}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onOpenAutoFocus={(e) => words && e.preventDefault()}
        aria-label={property.name}
      >
        {words ? (
          <WordsField {...props} height={box.height} />
        ) : property.type === "date" ? (
          <DatePicker first={props.first} value={valueOf(row, property) as string | undefined} onPick={(day) => (setValue(db, row.id, property.id, day), onDone())} />
        ) : property.type === "relation" ? (
          <RowPicker first={props.first} database={property.database} value={(valueOf(row, property) as string[] | undefined) ?? []} not={row.id} onChange={(ids) => setValue(db, row.id, property.id, ids.length ? ids : null)} />
        ) : (
          <OptionPicker first={props.first} db={db} property={property} value={[valueOf(row, property) ?? []].flat() as string[]} onChange={(ids) => {
            setValue(db, row.id, property.id, property.type === "multi" ? (ids.length ? ids : null) : (ids.at(-1) ?? null));
            if (property.type !== "multi") onDone();
          }} />
        )}
      </PopoverContent>
    </Popover>
  );
}
function WordsField({ db, row, property, first, onDone, height }: Editor & { height: number }) {
  const title = property.id === "title";
  const was = title ? row.title : String(valueOf(row, property) ?? "");
  const [text, setText] = useState(first ?? was);
  const field = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  const wrong = property.type === "number" && !!text.trim() && numberIn(text) === undefined;
  useLayoutEffect(() => {
    field.current!.focus({ preventScroll: true });
    field.current!.setSelectionRange(text.length, text.length);
  }, []);
  const save = () => {
    if (done.current || text === was || wrong) return;
    done.current = true;
    if (title) change(db.id, [{ do: "set", row: row.id, title: text.replace(/\s*\n\s*/g, " ").trim().slice(0, 200) }]);
    else setValue(db, row.id, property.id, property.type === "number" ? (numberIn(text) ?? null) : text.trim() ? text : null);
  };
  // Closing it in any way keeps what was written.
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => () => latest.current(), []);
  return (
    <textarea
      ref={field}
      className="field-sizing-content block max-h-[260px] w-full resize-none bg-transparent px-2 py-[6.5px] text-sm leading-[21px] outline-none! aria-invalid:text-danger max-sm:text-base"
      style={{ minHeight: height - 2 }}
      rows={1}
      aria-label={property.name}
      aria-invalid={wrong || undefined}
      inputMode={property.type === "number" ? "decimal" : property.type === "link" ? "url" : undefined}
      maxLength={title ? 200 : 5000}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") return (e.preventDefault(), e.stopPropagation(), save(), onDone());
        if (e.key === "Tab" || (e.key === "Enter" && !(e.shiftKey && !title && property.type === "text"))) {
          e.preventDefault();
          save();
          onDone(e.key === "Enter" ? "down" : e.shiftKey ? "back" : "next");
        }
      }}
    />
  );
}

const line = "flex min-h-[34px] w-full items-center gap-2 rounded-md px-2 text-left text-[13.5px] pointer-coarse:min-h-11";
/** A list with a field to look through it. The keys work from the field. */
function Pick<T extends { id: string }>({ all, words, render, onPick, onMake, onLast, placeholder, before, after, first = "" }: { first?: string; all: T[]; words: (item: T) => string; render: (item: T) => ReactNode; onPick: (item: T) => void; onMake?: (name: string) => void; /** Backspace in the empty field. */ onLast?: () => void; placeholder: string; before?: ReactNode; after?: (item: T) => ReactNode }) {
  const [text, setText] = useState(first);
  const [at, setAt] = useState(0);
  const id = useId();
  const q = text.trim().toLowerCase();
  const found = all.filter((x) => words(x).toLowerCase().includes(q)).slice(0, 200);
  const make = !!onMake && !!q && !all.some((x) => words(x).toLowerCase() === q);
  const count = found.length + (make ? 1 : 0);
  const now = Math.min(at, count - 1);
  const pick = (i: number) => {
    if (found[i]) onPick(found[i]);
    else if (make) onMake!(text.trim());
    setText("");
    setAt(0);
  };
  useEffect(() => void document.getElementById(id + now)?.scrollIntoView({ block: "nearest" }), [now]);
  return (
    <>
      <div className="flex flex-wrap items-center gap-1 border-b px-2.5 py-2">
        {before}
        <input
          autoFocus
          className="h-[21px] min-w-[80px] flex-1 bg-transparent text-[13.5px] outline-none! placeholder:text-faint max-sm:text-base"
          placeholder={placeholder}
          aria-label={placeholder}
          role="combobox"
          aria-expanded
          aria-controls={id}
          aria-activedescendant={count ? id + now : undefined}
          maxLength={100}
          value={text}
          onChange={(e) => (setText(e.target.value), setAt(0))}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if ((e.key === "ArrowDown" || e.key === "ArrowUp") && count) {
              e.preventDefault();
              setAt((now + (e.key === "ArrowDown" ? 1 : -1) + count) % count);
            } else if (e.key === "Enter") {
              e.preventDefault();
              pick(now);
            } else if (e.key === "Backspace" && !text) onLast?.();
          }}
        />
      </div>
      <div id={id} role="listbox" className="max-h-[260px] overflow-y-auto overscroll-contain p-1.5">
        {found.map((x, i) => (
          <div key={x.id} className="group/line relative flex items-center" onPointerEnter={(e) => e.pointerType === "mouse" && setAt(i)}>
            <div id={id + i} role="option" aria-selected={i === now} className={cn(line, "cursor-pointer aria-selected:bg-accent", after && "pr-9")} onPointerDown={(e) => e.preventDefault()} onClick={() => pick(i)}>
              {render(x)}
            </div>
            {after && <span className="absolute right-1">{after(x)}</span>}
          </div>
        ))}
        {make && (
          <div id={id + found.length} role="option" aria-selected={now === found.length} className={cn(line, "cursor-pointer text-muted-foreground aria-selected:bg-accent")} onPointerDown={(e) => e.preventDefault()} onPointerEnter={() => setAt(found.length)} onClick={() => pick(found.length)}>
            Add <span className="truncate text-foreground">{text.trim()}</span>
          </div>
        )}
        {!count && <p className="px-2 py-1.5 text-[13px] text-faint">{q ? "Nothing found" : onMake ? "Write to add one" : "Nothing here"}</p>}
      </div>
    </>
  );
}
export function OptionPicker({ db, property, value, onChange, first }: { first?: string; db: Database; property: Property; value: string[]; onChange: (ids: string[]) => void }) {
  const [editing, setEditing] = useState<string>();
  const options = property.options ?? [];
  const edited = options.find((o) => o.id === editing);
  if (edited) return <OptionForm db={db} property={property} option={edited} onDone={() => setEditing(undefined)} />;
  const several = property.type === "multi";
  const chosen = value.flatMap((id) => options.find((o) => o.id === id) ?? []);
  return (
    <Pick
      first={first}
      all={options}
      words={(o) => o.name}
      placeholder={chosen.length ? "" : "Find or add"}
      before={chosen.map((o) => (
        <button key={o.id} type="button" className="group/chip flex max-w-full items-center" aria-label={"Remove " + o.name} onClick={() => onChange(value.filter((id) => id !== o.id))}>
          <Chip option={o} className="rounded-r-none pr-1" />
          <span className="db-tone grid h-[21px] w-5 place-items-center rounded-r-[5px] bg-[color-mix(in_srgb,var(--tone)_24%,transparent)] text-muted-foreground group-hover/chip:text-foreground" data-tone={o.color}><X className="size-3" /></span>
        </button>
      ))}
      render={(o) => (
        <>
          <Chip option={o} />
          {value.includes(o.id) && <Check className="ml-auto size-3.5 text-muted-foreground" />}
        </>
      )}
      after={(o) => (
        <Button variant="ghost" size="icon" className="size-7 text-faint opacity-0 group-hover/line:opacity-100 focus-visible:opacity-100 pointer-coarse:size-9 pointer-coarse:opacity-100" aria-label={"Change " + o.name} onClick={() => setEditing(o.id)}><Ellipsis /></Button>
      )}
      onPick={(o) => onChange(several && value.includes(o.id) ? value.filter((id) => id !== o.id) : [...(several ? value : []), o.id])}
      onMake={(name) => {
        const option: Option = { id: newOptionId(), name, color: nextColour(options), ...(property.type === "status" ? { stage: "todo" as const } : {}) };
        change(db.id, [{ do: "option", property: property.id, option }]);
        onChange([...(several ? value : []), option.id]);
      }}
      onLast={() => value.length && onChange(value.slice(0, -1))}
    />
  );
}
/** An option's name, colour and, of a status, what it means. */
export function OptionForm({ db, property, option, onDone }: { db: Database; property: Property; option: Option; onDone: () => void }) {
  const [name, setName] = useState(option.name);
  const save = (to: Partial<Option>) => change(db.id, [{ do: "option", property: property.id, option: { ...option, ...to } }]);
  const rename = () => name.trim() && name !== option.name && save({ name: name.trim() });
  return (
    <div className="p-1.5">
      <div className="flex items-center gap-1 pb-1.5">
        <Button variant="ghost" size="icon" className="size-8 pointer-coarse:size-11" aria-label="Back" onClick={() => (rename(), onDone())}><ChevronLeft /></Button>
        <input autoFocus className="h-8 min-w-0 flex-1 rounded-md bg-secondary px-2 text-[13.5px] outline-none! max-sm:text-base pointer-coarse:h-11" aria-label="Name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} onBlur={rename} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && (e.preventDefault(), rename(), onDone())} />
      </div>
      <div className="flex flex-wrap gap-1 px-1 py-1.5" role="radiogroup" aria-label="Colour">
        {colours.map((color: Colour) => (
          <button key={color} type="button" role="radio" aria-checked={option.color === color} aria-label={color} title={color} className="db-tone grid size-[25px] place-items-center rounded-full bg-[color-mix(in_srgb,var(--tone)_50%,transparent)] aria-checked:ring-2 aria-checked:ring-foreground pointer-coarse:size-10" data-tone={color} onClick={() => save({ color })} />
        ))}
      </div>
      {property.type === "status" && (
        <div role="radiogroup" aria-label="Means" className="pt-1">
          {stages.map((stage) => (
            <button key={stage} type="button" role="radio" aria-checked={option.stage === stage} className={cn(line, "hover:bg-accent")} onClick={() => save({ stage })}>
              {stageNames[stage]} {option.stage === stage && <Check className="ml-auto size-3.5" />}
            </button>
          ))}
        </div>
      )}
      <button type="button" className={cn(line, "text-danger hover:bg-accent [&_svg]:size-4")} onClick={() => (change(db.id, [{ do: "unoption", property: property.id, option: option.id }]), onDone())}><Trash2 /> Delete</button>
    </div>
  );
}
export function RowPicker({ database, value, not, onChange, first }: { first?: string; database?: string; value: string[]; not?: string; onChange: (ids: string[]) => void }) {
  const other = useOther(database);
  const chosen = value.flatMap((id) => other?.rows.find((r) => r.id === id) ?? []);
  return (
    <Pick
      first={first}
      all={(other?.rows ?? []).filter((r) => r.id !== not)}
      words={(r) => r.title || "Untitled"}
      placeholder={chosen.length ? "" : "Find a row"}
      before={chosen.map((r) => (
        <button key={r.id} type="button" className="flex h-[21px] max-w-full items-center gap-1 rounded-[5px] bg-secondary px-1.5 text-[13px]" aria-label={"Remove " + (r.title || "Untitled")} onClick={() => onChange(value.filter((id) => id !== r.id))}>
          <span className="truncate">{r.title || "Untitled"}</span> <X className="size-3 flex-none text-muted-foreground" />
        </button>
      ))}
      render={(r) => (
        <>
          <span className="truncate">{r.title || "Untitled"}</span>
          {value.includes(r.id) && <Check className="ml-auto size-3.5 flex-none text-muted-foreground" />}
        </>
      )}
      onPick={(r) => onChange(value.includes(r.id) ? value.filter((id) => id !== r.id) : [...value, r.id])}
      onLast={() => value.length && onChange(value.slice(0, -1))}
    />
  );
}

const days = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i));
export const weekdays = (width: "narrow" | "short") => days.map((d) => d.toLocaleDateString(undefined, { weekday: width }));
export const monthName = (month: string) => new Date(month + "-01T12:00:00").toLocaleDateString(undefined, { month: "long", year: "numeric" });
export function DatePicker({ value, onPick, today: relative, first }: { first?: string; value?: string; onPick: (day: string | null) => void; /** Offers "today" as itself, whichever day that is. */ today?: boolean }) {
  const today = dayOf(new Date());
  const day = value === "today" ? today : value;
  const [text, setText] = useState(first ?? (value === "today" ? "Today" : (value ?? "")));
  const [month, setMonth] = useState((day ?? today).slice(0, 7));
  const [at, setAt] = useState(day ?? today);
  const grid = useRef<HTMLDivElement>(null);
  const typed = dateIn(text);
  const go = (to: string) => {
    setAt(to);
    setMonth(to.slice(0, 7));
    requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>("[tabindex='0']")?.focus());
  };
  const step = (by: number) => {
    const next = new Date(at + "T12:00:00");
    next.setDate(next.getDate() + by);
    go(dayOf(next));
  };
  return (
    <div className="p-2.5">
      <input
        autoFocus
        className="h-8 w-full rounded-md bg-secondary px-2 text-[13.5px] tabular-nums outline-none! placeholder:text-faint max-sm:text-base pointer-coarse:h-11"
        placeholder={today}
        aria-label="Date"
        value={text}
        onFocus={(e) => first === undefined && e.target.select()}
        onChange={(e) => {
          setText(e.target.value);
          const to = dateIn(e.target.value);
          if (to) setMonth(to.slice(0, 7)), setAt(to);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter") e.preventDefault(), typed ? onPick(typed) : !text.trim() && onPick(null);
          else if (e.key === "ArrowDown") e.preventDefault(), go(at);
        }}
      />
      <div className="flex items-center gap-0.5 pt-2 pb-1">
        <span className="flex-1 pl-1.5 text-[13.5px] font-[560]" aria-live="polite">{monthName(month)}</span>
        <Button variant="ghost" size="icon" className="size-7 pointer-coarse:size-10" aria-label="Month before" onClick={() => setMonth(monthAfter(month, -1))}><ChevronLeft /></Button>
        <Button variant="ghost" size="icon" className="size-7 pointer-coarse:size-10" aria-label="Month after" onClick={() => setMonth(monthAfter(month, 1))}><ChevronRight /></Button>
      </div>
      <div className="grid grid-cols-7 text-center text-[11.5px] text-faint" aria-hidden="true">{weekdays("narrow").map((d, i) => <span key={i} className="py-1">{d}</span>)}</div>
      <div
        ref={grid}
        className="grid grid-cols-7"
        role="group"
        aria-label={monthName(month)}
        onKeyDown={(e) => {
          const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
          if (by) e.preventDefault(), step(by);
        }}
      >
        {pageOf(month).map((d) => (
          <button key={d} type="button" tabIndex={d === at ? 0 : -1} aria-pressed={d === day} aria-current={d === today ? "date" : undefined} aria-label={new Date(d + "T12:00:00").toLocaleDateString(undefined, { dateStyle: "long" })} className={cn("grid h-8 place-items-center rounded-md text-[13px] tabular-nums hover:bg-accent aria-pressed:bg-brand aria-pressed:text-white pointer-coarse:h-10", d.slice(0, 7) !== month && "text-faint", d === today && d !== day && "font-semibold text-brand-ink")} onClick={() => onPick(d)}>
            {Number(d.slice(8))}
          </button>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between">
        <Button variant="ghost" size="sm" className="pointer-coarse:h-11" onClick={() => onPick(relative ? "today" : today)}>Today</Button>
        {value && (isDate(value) || value === "today") && <Button variant="ghost" size="sm" className="text-muted-foreground pointer-coarse:h-11" onClick={() => onPick(null)}>Clear</Button>}
      </div>
    </div>
  );
}
