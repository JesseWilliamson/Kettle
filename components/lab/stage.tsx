import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ExternalLink, Flag, Moon, ScanLine, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { resolvedTheme, setAppearance, useAppearance } from "@/lib/appearance";
import { ROOM, shownOf, type Layout } from "@/lib/figures/issues";
import { when } from "@/lib/format";
import { foundIn, goTo, labHref, shelfOf, useLab, type Room } from "@/lib/lab";
import { href } from "@/lib/route-path";
import { modelName } from "@/lib/schema/models";
import type { LabDrawing } from "@/lib/schema/lab";
import { Segments } from "./segments";
import { Shown } from "./shown";
import { ICONS } from "./tree";

const ROOMS = { wide: "Computer", narrow: "Phone", both: "Both" };

export function Frame({ name, about, children, tools = true, single }: { name: string; about?: ReactNode; children: ReactNode; tools?: boolean; single?: boolean }) {
  const room = useLab((s) => s.room);
  const outlines = useLab((s) => s.outlines);
  const dark = resolvedTheme(useAppearance()) === "dark";
  const { both, ...one } = ROOMS;
  return (
    <main className="flex min-h-0 min-w-0 flex-col">
      <header className="flex min-h-[52px] items-center gap-3 border-b px-5 py-2">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[14px] font-[600]" title={name}>
            {name}
          </h1>
          {about && <p className="truncate text-[12px] text-muted-foreground">{about}</p>}
        </div>
        {tools && (
          <>
            <Segments<Room> label="Seen on" value={!single && room === "both" ? "wide" : room} choices={single ? { ...one, both } : one} onChange={(room) => useLab.setState({ room, look: undefined })} />
            <Button variant="ghost" size="icon" aria-pressed={outlines} aria-label="Outline what was found" title="Outline what was found" className="aria-pressed:bg-brand-soft aria-pressed:text-brand-ink" onClick={() => useLab.setState({ outlines: !outlines })}>
              <ScanLine />
            </Button>
          </>
        )}
        <Button variant="ghost" size="icon" aria-label={dark ? "Look at it in light" : "Look at it in dark"} title={dark ? "Look at it in light" : "Look at it in dark"} onClick={() => setAppearance({ theme: dark ? "light" : "dark" }, false)}>
          {dark ? <Sun /> : <Moon />}
        </Button>
      </header>
      {children}
    </main>
  );
}

export function One({ drawing }: { drawing: LabDrawing }) {
  const room = useLab((s) => s.room);
  const { chat } = drawing;
  const about = chat ? (
    <>
      {when(chat.at)}
      {chat.model && ` · ${modelName(chat.model) ?? chat.model}`} ·{" "}
      <a className="text-brand-ink hover:underline" href={href({ view: "chat", chatId: chat.id, messageId: chat.message })} target="_blank" rel="noreferrer">
        {chat.title} <ExternalLink className="inline size-3 align-[-1px]" aria-label="opens in a new tab" />
      </a>
    </>
  ) : (
    "An example that comes with Learnbetter"
  );
  const layouts: Layout[] = room === "both" ? ["wide", "narrow"] : [room];
  return (
    <Frame name={drawing.name} about={about} single>
      <div className="flex min-h-0 flex-1 flex-wrap content-start items-start justify-center gap-x-10 gap-y-8 overflow-auto px-6 py-8">
        {layouts.map((layout) =>
          layout === "wide" ? (
            <section key={layout} className="flex-none" style={{ width: ROOM.wide }} aria-label="On a computer">
              <Shown drawing={drawing} layout={layout} />
            </section>
          ) : (
            <section key={layout} className="flex-none rounded-[30px] border bg-background px-4 py-9 shadow-soft" style={{ width: ROOM.narrow + 34 }} aria-label="On a phone">
              <Shown drawing={drawing} layout={layout} />
            </section>
          ),
        )}
      </div>
    </Frame>
  );
}

const GAP = 16;
const EDGE = 2 * 16 + 2;
/** All of a shelf at once, smaller, to see what an option does to every one of them. */
export function Gallery({ name, drawings }: { name: string; drawings: LabDrawing[] }) {
  const room = useLab((s) => s.room);
  const layout: Layout = room === "narrow" ? "narrow" : "wide";
  const grid = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const watch = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    watch.observe(grid.current!);
    return () => watch.disconnect();
  }, []);
  const least = layout === "wide" ? 440 : ROOM.narrow + EDGE;
  const columns = Math.max(1, Math.floor((width + GAP) / (least + GAP)));
  const zoom = Math.min(1, ((width - GAP * (columns - 1)) / columns - EDGE) / ROOM[layout]);
  return (
    <Frame name={name} about={drawings.length === 1 ? "1 drawing" : `${drawings.length} drawings`}>
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <div ref={grid} className="grid" style={{ gap: GAP, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
          {width > 0 && drawings.map((d) => <Cell key={d.id} drawing={d} layout={layout} zoom={zoom} />)}
        </div>
        {!drawings.length && <p className="py-16 text-center text-muted-foreground">{name === "From your chats" ? "The teacher hasn’t drawn anything in your chats yet." : "Nothing was found."}</p>}
      </div>
    </Frame>
  );
}
/** The most of the page a drawing takes among others. */
const TALLEST = 380;
function Cell({ drawing, layout, zoom: most }: { drawing: LabDrawing; layout: Layout; zoom: number }) {
  const drawn = useLab((s) => s.drawn[drawing.id]);
  const zoom = drawn?.type === "still" ? Math.min(most, TALLEST / shownOf(drawn.pictures, layout).h) : most;
  const found = foundIn(drawn).filter((f) => f.layouts.includes(layout)).length;
  const Icon = ICONS[drawing.kind];
  const to = { at: shelfOf(drawing), id: drawing.id };
  return (
    <article className="relative flex min-w-0 flex-col rounded-xl border bg-background p-4 transition-colors hover:border-muted-foreground has-focus-visible:border-brand">
      <h2 className="mb-3 flex items-center gap-2 text-[13px] font-[550]">
        <Icon className="size-[15px] text-muted-foreground" aria-hidden />
        <a
          href={labHref(to)}
          title={drawing.alt}
          className="min-w-0 flex-1 truncate outline-none after:absolute after:inset-0"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            goTo(to);
          }}
        >
          {drawing.name}
        </a>
        {drawing.note && <Flag className="size-3.5 fill-current text-danger" aria-label="Has a note" />}
        {found > 0 && <span className="rounded-full bg-warn/15 px-2 py-px text-[11.5px] font-[550] text-warn">{found} to look at</span>}
      </h2>
      {/* It is a picture here. One opens it to use it. */}
      <div className="my-auto flex justify-center" inert>
        <div className="flex-none" style={{ zoom, width: ROOM[layout] }}>
          <Shown drawing={drawing} layout={layout} />
        </div>
      </div>
    </article>
  );
}
