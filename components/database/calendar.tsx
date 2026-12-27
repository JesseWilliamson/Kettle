"use client";

// A month, with rows on their days. On a phone a day is pressed to see its rows.
import { useEffect, useState } from "react";
import { cn } from "cn";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { dayOf, valueOf } from "@/lib/database/values";
import { monthAfter, pageOf } from "@/lib/database/view";
import type { Row } from "@/lib/schema/database";
import { RowName, shownOf } from "./cards";
import type { Layout } from "./database";
import { under, useDrag } from "./use-drag";
import { monthName, setValue, Shown, weekdays } from "./values";

const FEW = 4;
export function CalendarView({ db, view, rows, actions, editable, fresh, phone }: Layout) {
  const today = dayOf(new Date());
  const [month, setMonth] = useState(today.slice(0, 7));
  const [day, setDay] = useState(today);
  const [open, setOpen] = useState<string>();
  useEffect(() => void (fresh.id && (actions.open(fresh.id), fresh.done())), [fresh.id]);
  const date = db.properties.find((p) => p.id === view.date && p.type === "date") ?? db.properties.find((p) => p.type === "date");
  const drag = useDrag<{ id: string }>({
    find: (x, y) => { const to = under(x, y, "day"); return to ? { id: to.id } : null; },
    drop: (id, to) => date && setValue(db, id, date.id, to.id),
  });
  if (!date) return <p className="border-t py-8 text-center text-[13.5px] text-faint">A calendar needs a date.</p>;
  const by = new Map<string, Row[]>();
  for (const row of rows) {
    const on = (valueOf(row, date) as string | undefined) ?? "";
    by.set(on, [...(by.get(on) ?? []), row]);
  }
  const none = by.get("") ?? [];
  const properties = shownOf(db, view, date.id);
  const go = (to: string) => {
    setMonth(to);
    if (day.slice(0, 7) !== to) setDay(to === today.slice(0, 7) ? today : to + "-01");
  };
  const entry = (row: Row, large = false) => (
    <li key={row.id} data-drag onPointerDown={editable && !large ? drag.press(row.id) : undefined}>
      <button type="button" className={cn("block w-full rounded-[6px] border bg-raised px-1.5 py-[3px] text-left text-[12.5px] leading-[18px] hover:bg-accent", large && "px-3 py-2.5 text-sm", drag.dragging === row.id && "opacity-40")} onClick={() => actions.open(row.id)}>
        <RowName row={row} className="block truncate font-[530]" />
        {properties.map((p) => valueOf(row, p) !== undefined && <span key={p.id} className="mt-0.5 flex min-w-0 text-[12px] text-muted-foreground"><Shown db={db} row={row} property={p} /></span>)}
      </button>
    </li>
  );
  const long = (d: string) => new Date(d + "T12:00:00").toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  return (
    <div>
      <div className="flex items-center gap-0.5 border-t py-1.5">
        <div role="heading" aria-level={3} className="flex-1 text-[15px] font-semibold whitespace-nowrap" aria-live="polite">{monthName(month)}</div>
        {none.length > 0 && !phone && (
          <Popover>
            <PopoverTrigger asChild><Button variant="ghost" size="sm" className="text-muted-foreground pointer-coarse:h-11">{none.length} without a date</Button></PopoverTrigger>
            <PopoverContent align="end" collisionPadding={8} className="max-h-[320px] w-[260px] overflow-y-auto p-2"><ul className="flex flex-col gap-1">{none.map((r) => entry(r, true))}</ul></PopoverContent>
          </Popover>
        )}
        <Button variant="ghost" size="sm" className="pointer-coarse:h-11" onClick={() => (setMonth(today.slice(0, 7)), setDay(today))}>Today</Button>
        <Button variant="ghost" size="icon" className="size-8 pointer-coarse:size-11" aria-label="Month before" onClick={() => go(monthAfter(month, -1))}><ChevronLeft /></Button>
        <Button variant="ghost" size="icon" className="size-8 pointer-coarse:size-11" aria-label="Month after" onClick={() => go(monthAfter(month, 1))}><ChevronRight /></Button>
      </div>
      <div className="grid grid-cols-7 text-[12px] text-faint" aria-hidden="true">{weekdays(phone ? "narrow" : "short").map((d, i) => <span key={i} className={cn("pb-1", phone ? "text-center" : "pr-2 text-right")}>{d}</span>)}</div>
      {phone ? (
        <>
          <div className="grid grid-cols-7">
            {pageOf(month).map((d) => {
              const n = by.get(d)?.length ?? 0;
              return (
                <button key={d} type="button" aria-pressed={d === day} aria-label={long(d) + (n ? `, ${n}` : "")} className="flex h-12 flex-col items-center justify-center gap-1" onClick={() => setDay(d)}>
                  <span className={cn("grid size-[30px] place-items-center rounded-full text-[14px] tabular-nums", d.slice(0, 7) !== month && "text-faint", d === today && "font-semibold text-brand-ink", d === day && "bg-brand text-white")}>{Number(d.slice(8))}</span>
                  <span className={cn("size-[5px] rounded-full", n ? "bg-muted-foreground" : "")} />
                </button>
              );
            })}
          </div>
          <div role="heading" aria-level={4} className="pt-3 pb-2 text-[13px] text-muted-foreground">{long(day)}</div>
          <ul className="flex flex-col gap-1.5">{(by.get(day) ?? []).map((r) => entry(r, true))}</ul>
          {editable && <button type="button" className="mt-1 flex h-11 w-full items-center gap-2 rounded-md px-2 text-[13.5px] text-faint [&_svg]:size-4" onClick={() => actions.add({ [date.id]: day })}><Plus /> New</button>}
          {none.length > 0 && (
            <>
              <div role="heading" aria-level={4} className="pt-4 pb-2 text-[13px] text-muted-foreground">Without a date</div>
              <ul className="flex flex-col gap-1.5">{none.map((r) => entry(r, true))}</ul>
            </>
          )}
        </>
      ) : (
        <div className="grid grid-cols-7 border-t border-l">
          {pageOf(month).map((d) => {
            const all = by.get(d) ?? [];
            const some = open === d ? all : all.slice(0, FEW);
            return (
              <div key={d} data-day={d} role="group" aria-label={long(d)} className={cn("group/day min-h-[104px] min-w-0 border-r border-b p-1", d.slice(0, 7) !== month && "bg-[color-mix(in_srgb,var(--foreground)_2.5%,transparent)]", drag.dragging && drag.place?.id === d && "bg-brand-soft")}>
                <div className="flex h-[26px] items-center justify-between">
                  {editable ? <button type="button" className="grid size-6 place-items-center rounded-md text-faint opacity-0 group-hover/day:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100 [&_svg]:size-3.5" aria-label={"New on " + long(d)} onClick={() => actions.add({ [date.id]: d })}><Plus /></button> : <span />}
                  <span className={cn("grid h-[22px] min-w-[22px] place-items-center rounded-full px-1 text-[12.5px] tabular-nums", d === today ? "bg-brand font-semibold text-white" : d.slice(0, 7) === month ? "text-muted-foreground" : "text-faint")}>{Number(d.slice(8))}</span>
                </div>
                <ul className="flex flex-col gap-1">{some.map((r) => entry(r))}</ul>
                {all.length > some.length && <button type="button" className="mt-0.5 rounded px-1.5 text-[12px] text-muted-foreground hover:bg-accent" onClick={() => setOpen(d)}>{all.length - some.length} more</button>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
