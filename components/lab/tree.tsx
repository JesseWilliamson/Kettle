import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronRight, CircleAlert, Ear, FileText, Flag, Gauge, PenLine, Search, SlidersHorizontal, Workflow, Wrench } from "lucide-react";
import { cn } from "cn";
import { Logo } from "@/components/logo";
import { Input } from "@/components/ui/input";
import { foundIn, goTo, labHref, needsLook, PAGES, shelfOf, SHELVES, useLab, type Place, type Shelf } from "@/lib/lab";
import type { DrawingKind, LabDrawing } from "@/lib/schema/lab";

export const ICONS: Record<DrawingKind, typeof PenLine> = { sketch: PenLine, boxes: Workflow, live: SlidersHorizontal };
const PAGE_ICONS = { instructions: FileText, tools: Wrench, limits: Gauge };

export function Tree({ place, drawings }: { place?: Place; drawings: LabDrawing[] }) {
  const drawn = useLab((s) => s.drawn);
  const [search, setSearch] = useState("");
  const [shut, setShut] = useState<Partial<Record<string, boolean>>>({});
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const press = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input:not([type=range]), textarea")) return;
      e.preventDefault();
      field.current?.focus();
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, []);
  useEffect(() => {
    // Newer browsers give a promise back, which React would take for a clean-up.
    list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [place]);

  const words = search.trim().toLowerCase();
  const found = useMemo(() => drawings.filter((d) => [d.name, d.alt, d.source, d.note, d.chat?.title].some((t) => t?.toLowerCase().includes(words))), [drawings, words]);
  const issues = useMemo(() => new Map(drawings.map((d) => [d.id, foundIn(drawn[d.id]).length])), [drawings, drawn]);
  const flagged = drawings.filter((d) => needsLook(d, drawn[d.id])).length;
  /** Up and down go through what is open, like in a list. */
  const walk = (e: KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!by) return;
    const all = [...list.current!.querySelectorAll<HTMLElement>("a, button")];
    const next = all[all.indexOf(document.activeElement as HTMLElement) + by];
    if (!next) return;
    e.preventDefault();
    next.focus();
    if (next.matches("a")) next.click();
  };
  const row = (to: Place, icon: ReactNode, name: string, more?: ReactNode) => (
    <a
      key={labHref(to)}
      href={labHref(to)}
      title={name}
      aria-current={place?.at === to.at && place.id === to.id ? "page" : undefined}
      className="flex h-[30px] items-center gap-2 rounded-md px-2 text-[13px] text-muted-foreground outline-offset-[-2px] hover:bg-accent hover:text-foreground aria-[current=page]:bg-brand-soft aria-[current=page]:font-[550] aria-[current=page]:text-foreground [&_svg]:size-[15px] [&>svg]:opacity-75"
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        goTo(to);
      }}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {more}
    </a>
  );
  const count = (n: number) => n > 0 && <span className="text-[11.5px] font-[550] text-warn tabular-nums" aria-label={`${n} to look at`}>{n}</span>;
  const shelf = (id: Shelf) => {
    const here = found.filter((d) => shelfOf(d) === id);
    if (!here.length) return null;
    const open = !!words || !shut[id];
    return (
      <section key={id} className="mt-3">
        <div className="flex items-center">
          <button type="button" aria-expanded={open} aria-label={(open ? "Close " : "Open ") + SHELVES[id]} className="grid size-6 flex-none place-items-center rounded text-faint hover:text-foreground" onClick={() => setShut({ ...shut, [id]: open })}>
            <ChevronRight className={cn("size-3.5 transition-transform duration-120", open && "rotate-90")} />
          </button>
          <a
            href={labHref({ at: id })}
            aria-current={place?.at === id && !place.id ? "page" : undefined}
            className="flex h-7 flex-1 items-center gap-1.5 rounded-md pr-2 pl-1 text-[12.5px] font-[600] hover:bg-accent aria-[current=page]:bg-brand-soft"
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              goTo({ at: id });
            }}
          >
            <span className="flex-1 truncate">{SHELVES[id]}</span>
            <span className="text-[11.5px] font-normal text-faint tabular-nums">{here.length}</span>
          </a>
        </div>
        {open && (
          <div className="pl-3">
            {here.map((d) => {
              const Icon = ICONS[d.kind];
              return row({ at: id, id: d.id }, <Icon />, d.name, <>{d.note && <Flag className="fill-current text-danger" aria-label="Has a note" />}{drawn[d.id]?.type === "wrong" ? <CircleAlert className="text-danger" aria-label="Can’t be drawn" /> : count(issues.get(d.id) ?? 0)}</>);
            })}
          </div>
        )}
      </section>
    );
  };
  return (
    <nav className="flex min-h-0 flex-col border-r bg-sidebar" aria-label="Drawings">
      <header className="flex items-center gap-2.5 px-4 pt-3.5 pb-3">
        <a href="/" title="Back to Learnbetter" aria-label="Back to Learnbetter" className="rounded-md">
          <Logo />
        </a>
        <strong className="text-[14.5px] font-[600]">Drawing lab</strong>
      </header>
      <div className="relative mx-3 mb-1.5">
        <Search className="pointer-events-none absolute top-[9px] left-2.5 size-3.5 text-faint" aria-hidden />
        <Input ref={field} type="search" className="h-8 bg-background pr-8 pl-8 text-[13px]" placeholder="Find a drawing" aria-label="Find a drawing" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === "Escape" && (setSearch(""), field.current?.blur())} />
        {!search && <kbd className="pointer-events-none absolute top-[7px] right-2 rounded border px-1.5 font-mono text-[11px] text-faint">/</kbd>}
      </div>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto px-2 pb-6" onKeyDown={walk}>
        {!words && row({ at: "issues" }, <CircleAlert />, "Something to look at", count(flagged))}
        {(Object.keys(SHELVES) as Shelf[]).map(shelf)}
        {words && !found.length && <p className="px-3 py-4 text-[13px] text-muted-foreground">No drawing has that in it.</p>}
        {!words && (
          <section className="mt-3">
            <h2 className="flex h-7 items-center pl-7 text-[12.5px] font-[600]">The teacher</h2>
            <div className="pl-3">
              {(Object.keys(PAGES) as (keyof typeof PAGES)[]).map((page) => {
                const Icon = PAGE_ICONS[page];
                return row({ at: page }, <Icon />, PAGES[page]);
              })}
            </div>
            <h2 className="mt-3 flex h-7 items-center pl-7 text-[12.5px] font-[600]">Speech</h2>
            <div className="pl-3">{row({ at: "sounds" }, <Ear />, "Speech sounds")}</div>
          </section>
        )}
      </div>
    </nav>
  );
}
