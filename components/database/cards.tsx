"use client";

// The board, the list and the gallery: rows as cards and lines.
import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { Ellipsis, FileText, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/lib/api";
import { newOptionId } from "@/lib/database/ids";
import { nextColour, valueOf } from "@/lib/database/values";
import { valueFor } from "@/lib/database/view";
import { change } from "@/lib/databases";
import { splitFront } from "@/lib/editor/front";
import { renderEmbed } from "@/components/notes/editor/embeds";
import { useNotes } from "@/lib/notes";
import type { Database, Property, Row, View } from "@/lib/schema/database";
import type { Layout } from "./database";
import { GroupHead, RowMenuItems } from "./table";
import { under, useDrag, type Place } from "./use-drag";
import { Chip, OptionForm, setValue, Shown, Title } from "./values";

const Still = dynamic(() => import("@/components/notes/editor/still").then((m) => m.Still), { ssr: false });
export const shownOf = (db: Database, view: View, not?: string) => view.shown.flatMap((id) => (id === not ? [] : (db.properties.find((p) => p.id === id) ?? [])));
const iconOf = (id: string) => (s: ReturnType<typeof useNotes.getState>) => s.list?.find((n) => n.id === id)?.icon;
export function RowName({ row, className }: { row: Row; className?: string }) {
  const icon = useNotes(iconOf(row.id));
  return <span className={cn("min-w-0", className)}>{icon && <span className="mr-1.5" aria-hidden="true">{icon}</span>}<Title row={row} /></span>;
}
/** The properties of a card that say something. */
function Values({ db, row, properties, className }: { db: Database; row: Row; properties: Property[]; className?: string }) {
  const some = properties.filter((p) => valueOf(row, p) !== undefined);
  if (!some.length) return null;
  return (
    <div className={cn("flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground", className)}>
      {some.map((p) => (
        <span key={p.id} className="flex max-w-full min-w-0 items-center gap-1.5" title={p.name}>
          <Shown db={db} row={row} property={p} wrap={p.type === "multi"} />
          {p.type === "checkbox" && <span className="truncate">{p.name}</span>}
        </span>
      ))}
    </div>
  );
}
function CardMenu({ actions, row, before, after, className }: { actions: Layout["actions"]; row: Row; before?: Row; after?: Row; className?: string }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className={cn("size-7 bg-inherit text-muted-foreground opacity-0 group-focus-within/card:opacity-100 group-hover/card:opacity-100 data-[state=open]:opacity-100 pointer-coarse:size-10 pointer-coarse:opacity-100", className)} aria-label={"Options for " + (row.title || "Untitled")} onPointerDown={(e) => e.stopPropagation()}><Ellipsis /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" collisionPadding={8} onClick={(e) => e.stopPropagation()}><RowMenuItems actions={actions} row={row} before={before} after={after} /></DropdownMenuContent>
    </DropdownMenu>
  );
}
const Add = ({ onClick, className, children = "New" }: { onClick: () => void; className?: string; children?: ReactNode }) => (
  <button type="button" className={cn("flex h-[34px] items-center gap-2 rounded-md px-2 text-left text-[13.5px] text-faint hover:bg-accent hover:text-muted-foreground pointer-coarse:h-11 [&_svg]:size-4", className)} onClick={onClick}><Plus /> {children}</button>
);
/** New rows open, since a card has nowhere to write. */
const useFresh = ({ fresh, actions }: Layout) => useEffect(() => void (fresh.id && (actions.open(fresh.id), fresh.done())), [fresh.id]);

export function BoardView(props: Layout) {
  const { db, view, groups, by, actions, editable } = props;
  useFresh(props);
  const area = useRef<HTMLDivElement>(null);
  const [adding, setAdding] = useState(false);
  const drag = useDrag<Place & { group: string }>({
    scroller: () => area.current,
    find: (x, y, id) => {
      const box = area.current!.getBoundingClientRect();
      const column = under(x, Math.max(box.top + 10, Math.min(y, box.bottom - 10)), "group");
      if (!column) return null;
      const card = under(x, y, "row");
      return card && card.id !== id ? { group: column.id, id: card.id, edge: y < card.box.top + card.box.height / 2 ? "before" : "after" } : { group: column.id, id: "" };
    },
    drop: (id, { group, id: beside, edge }) => {
      const row = db.rows.find((r) => r.id === id);
      const value = valueFor(by!, group);
      if (row && (valueOf(row, by!) ?? null) !== value) setValue(db, id, by!.id, value);
      if (beside) actions.move(id, beside, edge!);
    },
  });
  if (!groups || !by) return null;
  const properties = shownOf(db, view, by.id);
  return (
    <div ref={area} className="db-area overflow-x-auto overscroll-x-contain pb-3">
      <div className="flex min-w-fit items-start gap-3">
        {groups.map((group) => (
          <section key={group.key} data-group={group.key} aria-label={group.name} className={cn("db-tone flex w-[260px] flex-none flex-col rounded-[10px] bg-[color-mix(in_srgb,var(--tone)_7%,transparent)] p-2", drag.dragging && drag.place?.group === group.key && "bg-[color-mix(in_srgb,var(--tone)_13%,transparent)]")} data-tone={group.option?.color ?? "gray"}>
            <header className="flex h-8 items-center gap-1.5 pl-1">
              {group.option && editable ? (
                <Popover>
                  <PopoverTrigger asChild><button type="button" className="flex min-w-0 rounded-[5px]" aria-label={"Change " + group.name}><Chip option={group.option} /></button></PopoverTrigger>
                  <PopoverContent align="start" collisionPadding={8} className="w-[260px] p-0"><OptionForm db={db} property={by} option={group.option} onDone={() => {}} /></PopoverContent>
                </Popover>
              ) : group.option ? <Chip option={group.option} /> : <span className="truncate text-[13px] font-[530] text-muted-foreground">{group.name}</span>}
              <span className="text-[13px] text-faint tabular-nums">{group.rows.length}</span>
              {editable && <Button variant="ghost" size="icon" className="ml-auto size-7 text-faint pointer-coarse:size-10" aria-label={"New in " + group.name} onClick={() => actions.add({ [by.id]: valueFor(by, group.key) }, null)}><Plus /></Button>}
            </header>
            <ul className="flex flex-col gap-1.5 pt-1.5">
              {group.rows.map((row, i) => {
                const mark = drag.place?.id === row.id ? drag.place.edge : undefined;
                return (
                  <li key={row.id} data-row={row.id} data-drag className={cn("group/card relative rounded-[8px] border bg-raised hover:bg-accent [-webkit-touch-callout:none]", drag.dragging === row.id && "opacity-40", mark && "before:absolute before:inset-x-0 before:h-0.5 before:rounded-full before:bg-brand", mark && (mark === "before" ? "before:-top-[5px]" : "before:-bottom-[5px]"))} onPointerDown={editable ? drag.press(row.id) : undefined}>
                    <button type="button" className="block w-full rounded-[8px] px-3 py-2.5 text-left" onClick={() => actions.open(row.id)}>
                      <RowName row={row} className="block text-sm leading-[1.4] font-[530] wrap-anywhere" />
                      <Values db={db} row={row} properties={properties} className="pt-1.5" />
                    </button>
                    {editable && <CardMenu actions={actions} row={row} before={group.rows[i - 1]} after={group.rows[i + 1]} className="absolute top-1.5 right-1.5" />}
                  </li>
                );
              })}
            </ul>
            {editable && <Add className="mt-1 w-full" onClick={() => actions.add({ [by.id]: valueFor(by, group.key) }, group.rows.at(-1)?.id)} />}
          </section>
        ))}
        {editable && by.type !== "checkbox" && (adding ? (
          <input autoFocus className="mt-2 h-8 w-[180px] flex-none rounded-md bg-secondary px-2 text-[13.5px] outline-none! placeholder:text-faint max-sm:text-base" placeholder="Name of the column" aria-label="Name of the column" maxLength={100} onBlur={(e) => {
            const name = e.target.value.trim();
            setAdding(false);
            if (name) change(db.id, [{ do: "option", property: by.id, option: { id: newOptionId(), name, color: nextColour(by.options), ...(by.type === "status" ? { stage: "todo" } : {}) } }]);
          }} onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (e.key === "Escape") e.currentTarget.value = ""; if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur(); }} />
        ) : (
          <Button variant="ghost" size="icon" className="mt-1.5 size-8 flex-none text-faint pointer-coarse:size-11" aria-label="Add a column" title="Add a column" onClick={() => setAdding(true)}><Plus /></Button>
        ))}
      </div>
    </div>
  );
}

const PART = 100;
/** In parts, so that thousands of rows open at once. */
function useParts(count: number) {
  const [limit, setLimit] = useState(PART);
  return { limit, more: count > limit && <Button variant="ghost" size="sm" className="mt-1 text-muted-foreground pointer-coarse:h-11" onClick={() => setLimit(limit + PART * 2)}>Show more</Button> };
}
export function ListView(props: Layout) {
  const { db, view, rows, groups, by, actions, editable } = props;
  useFresh(props);
  const [shut, setShut] = useState<string[]>([]);
  const { limit, more } = useParts(rows.length);
  const properties = shownOf(db, view, by?.id);
  const drag = useDrag<Place>({
    find: (x, y, id) => {
      const to = under(x, y, "row");
      return to && to.id !== id ? { id: to.id, edge: y < to.box.top + to.box.height / 2 ? "before" : "after" } : null;
    },
    drop: (id, to) => actions.move(id, to.id, to.edge!),
  });
  let drawn = 0;
  return (
    <div className="border-t pt-1">
      {(groups ?? [null]).map((group) => {
        const closed = !!group && shut.includes(group.key);
        const all = group?.rows ?? rows;
        const visible = closed ? [] : all.slice(0, Math.max(0, limit - drawn));
        drawn += visible.length;
        return (
          <section key={group?.key ?? "all"} aria-label={group?.name}>
            {group && <GroupHead group={group} closed={closed} onClick={() => setShut(closed ? shut.filter((k) => k !== group.key) : [...shut, group.key])} />}
            <ul>
              {visible.map((row, i) => {
                const mark = drag.place?.id === row.id ? drag.place.edge : undefined;
                return (
                  <li key={row.id} data-row={row.id} data-drag className={cn("group/card relative flex items-center rounded-md hover:bg-accent [-webkit-touch-callout:none]", mark && "before:absolute before:inset-x-0 before:h-0.5 before:bg-brand", mark && (mark === "before" ? "before:-top-px" : "before:-bottom-px"))} onPointerDown={editable ? drag.press(row.id) : undefined}>
                    <button type="button" className="flex min-h-[34px] min-w-0 flex-1 items-center gap-3 rounded-md px-2 text-left max-sm:flex-col max-sm:items-start max-sm:gap-1 max-sm:py-2.5" onClick={() => actions.open(row.id)}>
                      <RowName row={row} className="flex-1 truncate text-sm font-[530] max-sm:max-w-full" />
                      <Values db={db} row={row} properties={properties} className="sm:max-w-[60%] sm:flex-nowrap sm:overflow-hidden" />
                    </button>
                    {editable && <CardMenu actions={actions} row={row} before={all[i - 1]} after={all[i + 1]} className="mr-0.5 flex-none" />}
                  </li>
                );
              })}
            </ul>
            {editable && !closed && <Add className="w-full" onClick={() => actions.add(group && by ? { [by.id]: valueFor(by, group.key) } : {}, all.at(-1)?.id)} />}
          </section>
        );
      })}
      {more}
    </div>
  );
}
export function GalleryView(props: Layout) {
  const { db, view, rows, groups, by, actions, editable } = props;
  useFresh(props);
  const { limit, more } = useParts(rows.length);
  const properties = shownOf(db, view, by?.id);
  const cards = (all: Row[], values: Record<string, any>) => (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3 max-sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))]">
      {all.slice(0, limit).map((row, i) => (
        <li key={row.id} className="group/card relative overflow-hidden rounded-[10px] border bg-raised hover:border-input">
          <Preview id={row.id} />
          <div className="border-t px-3 py-2.5">
            <button type="button" className="block w-full text-left after:absolute after:inset-0" onClick={() => actions.open(row.id)}><RowName row={row} className="block truncate text-sm font-[530]" /></button>
            <Values db={db} row={row} properties={properties} className="pt-1.5" />
          </div>
          {editable && <CardMenu actions={actions} row={row} before={all[i - 1]} after={all[i + 1]} className="absolute top-1.5 right-1.5 z-1 bg-popover shadow-soft hover:bg-accent" />}
        </li>
      ))}
      {editable && <li className="flex min-h-[90px]"><Add className="w-full justify-center rounded-[10px] border border-dashed pointer-coarse:h-auto h-auto" onClick={() => actions.add(values, all.at(-1)?.id)} /></li>}
    </ul>
  );
  return (
    <div className="border-t pt-3">
      {groups && by ? groups.map((g) => (
        <section key={g.key} aria-label={g.name} className="pb-4">
          <div className="flex items-center gap-2 pb-2">{g.option ? <Chip option={g.option} /> : <span className="text-[13px] font-[530] text-muted-foreground">{g.name}</span>}<span className="text-[13px] text-faint">{g.rows.length}</span></div>
          {cards(g.rows, { [by.id]: valueFor(by, g.key) })}
        </section>
      )) : cards(rows, {})}
      {more}
    </div>
  );
}
const texts = new Map<string, { at: string; text: Promise<string> }>();
/** How a row's text begins, asked for once it is about to be seen. */
function Preview({ id }: { id: string }) {
  const at = useNotes((s) => s.list?.find((n) => n.id === id)?.updatedAt);
  const here = useNotes((s) => (s.docs[id]?.load === "ready" ? s.docs[id].text : undefined));
  const [text, setText] = useState<string>();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!at || here !== undefined) return;
    let current = true;
    const watch = new IntersectionObserver((seen) => {
      if (!seen.some((s) => s.isIntersecting)) return;
      watch.disconnect();
      let kept = texts.get(id);
      if (kept?.at !== at) texts.set(id, (kept = { at, text: api.note(id).then((n) => n.text) }));
      kept.text.then((t) => current && setText(t), () => void texts.delete(id));
    }, { rootMargin: "300px" });
    watch.observe(box.current!);
    return () => {
      current = false;
      watch.disconnect();
    };
  }, [id, at, here]);
  const body = splitFront(here ?? text ?? "").body.trim();
  return (
    <div ref={box} className="h-[118px] overflow-hidden" inert>
      {body ? <div className="w-[139%] origin-top-left scale-[0.72] px-4 pt-3"><Still id={id} text={body.slice(0, 1200)} depth={2} embed={renderEmbed} /></div> : <div className="grid size-full place-items-center text-faint/50"><FileText className="size-5" aria-hidden="true" /></div>}
    </div>
  );
}
