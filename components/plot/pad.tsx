"use client";

// The graphing calculator beside the chat. The plot fills the pad; the list of
// formulas and the buttons lie on it, like the whiteboard's.
// Load it with next/dynamic and ssr: false, never directly: it needs a browser.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { House, Keyboard, Plus, SquareFunction, StickyNote, Table2 } from "lucide-react";
import { cn } from "cn";
import { ZoomInIcon, ZoomOutIcon } from "@/components/draw/excalidraw-icons";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { openedByHand } from "@/lib/draw/panel";
import { plots, type PlotDraft } from "@/lib/plot/drafts";
import { keep, type Keeper } from "@/lib/plot/keep";
import { createPad, type Pad } from "@/lib/plot/pad";
import { emptyPlot, isEmptyRow, START_BOX } from "@/lib/plot/state";
import { isHome, type Sides } from "@/lib/plot/view";
import { Graph, type GraphHandle } from "./graph";
import { Keypad } from "./keypad";
import { List } from "./list";
import { Axes, copyAsImage, Help, Menu } from "./menu";
import { Act, bar, History, Item, PadContext, Tap, usePadState, usePlot, useTouch, type Plotting } from "./parts";
import { targetNow, useTarget } from "./target";
import "./plot.css";

export type PlotProps = {
  padKey: string;
  draft?: PlotDraft;
  /** It covers the chat, so it takes the focus. */
  covers: boolean;
};

export default function PlotPad({ padKey, draft, covers }: PlotProps) {
  const [pad, setPad] = useState<Pad>();
  const graph = useRef<GraphHandle | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const key = useRef(padKey);
  key.current = padKey;
  const now = useRef<Pad>(undefined);
  const keeper = useRef<Keeper>(undefined);
  const first = useRef(draft);

  // A layout effect, so that it ends before what it shows.
  useLayoutEffect(() => {
    const kept = (keeper.current = keep(() => now.current, () => key.current));
    const made = (now.current = createPad(first.current?.plot ?? emptyPlot(), {
      changed: () => kept.changed(made.store.getState().plot),
      drawn: () => graph.current?.soon(),
    }));
    setPad(made);
    const leave = () => void kept.flush();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      first.current = { ...(first.current as PlotDraft), plot: made.store.getState().plot };
      leave();
      made.close();
    };
  }, []);
  useEffect(() => {
    plots.setLive({ key: padKey, flush: async () => keeper.current?.flush(), show: (next) => keeper.current?.show(next) });
    return () => plots.setLive();
  }, [padKey]);

  return (
    <div className="absolute inset-0 overflow-hidden" ref={root}>
      {pad && <Controls pad={pad} graph={graph} covers={covers} root={root} />}
    </div>
  );
}

/** From here up the list has a place at the left. */
const WIDE = 640;
type Room = { w: number; h: number };

function Controls({ pad, graph, covers, root }: { pad: Pad; graph: React.RefObject<GraphHandle | null>; covers: boolean; root: React.RefObject<HTMLDivElement | null> }) {
  const touch = useTouch();
  const [room, setRoom] = useState<Room>();
  const [keypad, setKeypad] = useState(false);
  const [dialog, setDialog] = useState<"axes" | "help">();
  const toGraph = useCallback(() => root.current?.querySelector<HTMLElement>("[data-graph]")?.focus({ preventScroll: true }), []);
  const plotting = useMemo<Plotting>(() => ({ pad, touch, keypad, setKeypad, toGraph }), [pad, touch, keypad]);

  useLayoutEffect(() => {
    const el = root.current!;
    const measure = () => setRoom({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // Somebody who opens it wants to type. On a phone the keys would hide what is there already.
  useEffect(() => {
    const asked = openedByHand();
    const { rows } = pad.store.getState().plot;
    const empty = rows.every(isEmptyRow);
    if ((covers || asked) && (empty || !touch)) pad.focus(rows.at(-1)!.id);
  }, [pad]);
  // On a phone the keys are there while there is something to type in.
  const target = useTarget();
  useEffect(() => {
    if (!touch || !keypad || target) return;
    const t = setTimeout(() => setKeypad(false), 150);
    return () => clearTimeout(t);
  }, [touch, keypad, target]);
  useEffect(() => {
    const el = root.current!;
    const inside = (e: Event) => e.target instanceof Element && (el.contains(e.target) || !!e.target.closest("[data-plot-part]"));
    // A click can take away what it was on, such as a row with its Delete. The page has the focus then, and the keys still mean the plot.
    let here = el.contains(document.activeElement);
    const where = (e: Event) => void (here = inside(e));
    const listen = (e: KeyboardEvent) => {
      if (!inside(e) && !(here && e.target === document.body)) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const letter = e.key.toLowerCase();
      const typing = e.target instanceof HTMLElement && !!e.target.closest("input:not([type=range]), textarea, math-field");
      if (ctrl && !e.altKey && letter === "z") pad[e.shiftKey ? "redo" : "undo"]();
      else if (ctrl && !e.altKey && !e.shiftKey && letter === "y") pad.redo();
      else if (ctrl && letter === "/") setDialog("help");
      else if (!ctrl && !typing && e.key === "?") setDialog("help");
      else if (!ctrl && e.altKey && !e.shiftKey && e.code === "Digit3") pad.change({ space: !pad.store.getState().plot.space });
      else if (!ctrl && e.shiftKey && e.altKey && e.code === "KeyC") copyAsImage(pad.store.getState().plot);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    const off = new AbortController();
    const early = { capture: true, signal: off.signal };
    for (const name of ["pointerdown", "focusin"]) document.addEventListener(name, where, early);
    document.addEventListener("keydown", listen, early);
    return () => off.abort();
  }, [pad]);

  if (!room) return null;
  const wide = room.w >= WIDE && room.h >= 440;
  return (
    <PadContext.Provider value={plotting}>
      <Layout room={room} wide={wide} graph={graph} onAxes={() => setDialog("axes")} onHelp={() => setDialog("help")} />
      {dialog === "axes" && <Axes stage={graph.current?.stage} onClose={() => setDialog(undefined)} />}
      {dialog === "help" && <Help onClose={() => setDialog(undefined)} />}
    </PadContext.Provider>
  );
}

const LIST = 340;
function Layout({ room, wide, graph, onAxes, onHelp }: { room: Room; wide: boolean; graph: React.RefObject<GraphHandle | null>; onAxes: () => void; onHelp: () => void }) {
  const { touch, keypad, setKeypad } = usePlot();
  const phone = touch && !wide;
  const tap = touch ? 44 : 32;
  /** The height of keypad.tsx. */
  const keys = touch ? 238 : 182;
  // The room the buttons, the keys and the list take at the bottom of a narrow pad.
  const foot = phone && keypad ? 4 + keys : 12 + tap + 10 + (keypad ? keys + 8 : 0);
  const most = Math.round(Math.max(120, Math.min(room.h * (keypad ? 0.3 : 0.42), room.h - foot - 190)));
  // In 2D the plot stays where it is while the list grows. In 3D the box has the room that is left, in steps, so that it doesn't move with every line.
  const space = usePadState((s) => s.plot.space);
  const list = useRef<HTMLElement>(null);
  const [listed, setListed] = useState(0);
  useLayoutEffect(() => {
    if (!space || wide) return;
    const el = list.current!;
    const measure = () => setListed(Math.ceil(el.offsetHeight / 70) * 70);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [space, wide]);
  const taken = space ? Math.min(most, listed) : most;
  const covered = useMemo<Sides>(
    () => (wide ? { top: 8, right: 8, bottom: 12, left: LIST + 16 } : { top: 8, right: 8, bottom: foot + 8 + taken, left: 8 }),
    [wide, foot, taken],
  );
  const beside = wide ? { left: LIST + 16 } : undefined;
  /** The toolbar in the middle, and the menu in the corner. */
  const apart = room.w >= LIST + 390;
  return (
    <>
      <Graph covered={covered} middle={(covered.top + room.h - covered.bottom) / 2} ref={graph} />
      <div className="pointer-events-none absolute inset-0 z-4">
        {/* It stays the same element in every layout, so that a formula keeps the focus. */}
        <section
          ref={list}
          aria-label="List"
          className={cn(bar, "absolute overflow-y-auto overscroll-contain", wide ? "top-2 left-2" : touch ? "inset-x-1" : "inset-x-2")}
          style={wide ? { width: LIST, maxHeight: `calc(100% - ${8 + 62}px)` } : { bottom: foot + 8, maxHeight: most }}
        >
          <List />
        </section>
        {wide ? (
          <div className="absolute bottom-3 left-2">
            <Corner />
          </div>
        ) : (
          <div className="absolute top-2 right-2">{phone ? <HomeButton alone /> : <Zoom />}</div>
        )}
        <div className={cn("absolute inset-x-0 flex flex-col items-center", touch ? "px-1" : "px-2", phone && keypad ? "bottom-1" : "bottom-3")} style={beside}>
          {keypad && (
            <div className={cn("w-full", phone ? "" : "max-w-[440px] pb-2")}>
              <Keypad onClose={() => setKeypad(false)} />
            </div>
          )}
          {!(phone && keypad) && (
            <div className={cn("flex w-full items-center gap-1.5", wide ? "relative justify-center" : "justify-between")}>
              {!phone && !wide && (
                <div className={cn(bar, "p-1")}>
                  <History />
                </div>
              )}
              <Toolbar phone={phone} />
              <div className={cn(bar, "flex-none p-1", wide && apart && "absolute right-0")}>
                <Menu onAxes={onAxes} onHelp={onHelp} />
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

const useAway = () => usePadState((s) => (s.plot.space ? s.plot.box !== START_BOX && JSON.stringify(s.plot.box) !== JSON.stringify(START_BOX) : !isHome(s.plot.view)));

/** The way back to the start view: on a phone only once there is one. */
function HomeButton({ alone }: { alone?: boolean }) {
  const { pad } = usePlot();
  const away = useAway();
  if (alone && !away) return null;
  const button = (
    <Act name="Back to the start view" hint={alone ? undefined : "0"} disabled={!away} onClick={() => pad.home()}>
      <House />
    </Act>
  );
  return alone ? <div className={cn(bar, "animate-in p-0.5 duration-120 fade-in-0")}>{button}</div> : button;
}
function Zoom() {
  const { pad } = usePlot();
  const by = (share: number) => {
    const { plot } = pad.store.getState();
    if (!plot.space) return pad.zoom?.(share);
    const { box } = plot;
    const about = ([a, b]: [number, number]): [number, number] => [(a + b) / 2 - ((b - a) / 2) * share, (a + b) / 2 + ((b - a) / 2) * share];
    pad.look({ box: { ...box, x: about(box.x), y: about(box.y), z: about(box.z) } });
  };
  return (
    <div className={cn(bar, "flex gap-0.5 p-0.5")} role="group" aria-label="Zoom">
      <Act name="Zoom out" hint="−" onClick={() => by(1.7)}>
        {ZoomOutIcon}
      </Act>
      <HomeButton />
      <Act name="Zoom in" hint="+" onClick={() => by(1 / 1.7)}>
        {ZoomInIcon}
      </Act>
    </div>
  );
}
const Corner = () => (
  <div className="flex gap-2">
    <Zoom />
    <div className={cn(bar, "p-0.5")}>
      <History />
    </div>
  </div>
);

const Line = () => <span className="mx-1 h-5 w-px flex-none bg-input" aria-hidden="true" />;
/** What can be put on the list. */
const ADD: { name: string; icon: ReactNode; do: (pad: Pad) => void }[] = [
  { name: "Formula", icon: <SquareFunction />, do: (pad) => pad.addMaths() },
  { name: "Table", icon: <Table2 />, do: (pad) => pad.addTable(undefined, pad.store.getState().lead) },
  { name: "Note", icon: <StickyNote />, do: (pad) => pad.addNote(pad.store.getState().lead) },
];
function Toolbar({ phone }: { phone: boolean }) {
  const { pad, keypad, setKeypad } = usePlot();
  const space = usePadState((s) => s.plot.space);
  const mode = (name: string, on: boolean, value: boolean): ReactNode => (
    <Act name={`Plot in ${name}`} hint={on ? undefined : "Alt+3"} aria-pressed={on} className="w-9 text-[12.5px] font-medium pointer-coarse:w-11 pointer-coarse:text-[14px]" onClick={() => pad.change({ space: value })}>
      {name}
    </Act>
  );
  const toggle = () => {
    setKeypad(!keypad);
    if (keypad || targetNow()) return;
    const { lead, plot } = pad.store.getState();
    const row = plot.rows.find((r) => r.id === lead) ?? plot.rows.at(-1)!;
    if (row.kind === "note") pad.addMaths();
    else pad.focus(row.id);
  };
  const keys = (
    <Act name="Keys for maths" aria-pressed={keypad} onPointerDown={(e) => e.preventDefault()} onClick={toggle}>
      <Keyboard />
    </Act>
  );
  if (phone)
    return (
      <div className={cn(bar, "flex flex-1 items-center justify-between gap-0.5 p-1")} role="toolbar" aria-label="Plot">
        <Add />
        {keys}
        <Act name="Plot in 3D" aria-pressed={space} className="text-[14px] font-medium" onClick={() => pad.change({ space: !space })}>
          3D
        </Act>
        <Line />
        <History />
      </div>
    );
  return (
    <div className={cn(bar, "flex items-center gap-0.5 p-1")} role="toolbar" aria-label="Plot">
      {ADD.map((a) => (
        <Act key={a.name} name={a.name} onClick={() => a.do(pad)}>
          {a.icon}
        </Act>
      ))}
      <Line />
      {mode("2D", !space, false)}
      {mode("3D", space, true)}
      <Line />
      {keys}
    </div>
  );
}
function Add() {
  const { pad } = usePlot();
  /** The row has the focus once the menu is gone. */
  const next = useRef<(typeof ADD)[number]>(undefined);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Tap aria-label="Add" title="Add">
          <Plus />
        </Tap>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        data-plot-part
        side="top"
        align="start"
        sideOffset={10}
        collisionPadding={8}
        className="min-w-[180px]"
        onCloseAutoFocus={(e) => {
          if (!next.current) return;
          e.preventDefault();
          next.current.do(pad);
          next.current = undefined;
        }}
      >
        {ADD.map((a) => (
          <Item key={a.name} icon={a.icon} onSelect={() => void (next.current = a)}>
            {a.name}
          </Item>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
