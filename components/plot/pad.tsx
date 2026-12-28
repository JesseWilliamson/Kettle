"use client";

// The graphing calculator beside the chat: the list of formulas, and the plot in
// the rest. Where that is narrow, as on a phone, the list is below the plot.
// Load it with next/dynamic and ssr: false, never directly: it needs a browser.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { FolderClosed, House, Image as ImageIcon, Keyboard, PanelBottomClose, PanelBottomOpen, PanelLeftClose, PanelLeftOpen, Plus, SquareFunction, StickyNote, Table2 } from "lucide-react";
import { cn } from "cn";
import { ZoomInIcon, ZoomOutIcon } from "@/components/draw/excalidraw-icons";
import { toast } from "@/components/toaster";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { preferences } from "@/lib/account";
import { openedByHand } from "@/lib/draw/panel";
import { plots } from "@/lib/plot/drafts";
import { listed } from "@/lib/plot/folders";
import { pictureFrom } from "@/lib/plot/pictures";
import { keep, type Keeper } from "@/lib/plot/keep";
import { createPad, type Pad } from "@/lib/plot/pad";
import { emptyPlot, isEmptyRow, MOST_PICTURES, pictured, START_BOX, type Folder, type Maths, type Picture, type Table } from "@/lib/plot/state";
import { isHome, STEP, type Sides } from "@/lib/plot/view";
import { pointed, pointedAway } from "@/lib/timeline/pointer";
import { Graph, type GraphHandle } from "./graph";
import { Keypad } from "./keypad";
import { List } from "./list";
import { Axes, copyAsImage, Help, Menu } from "./menu";
import { Act, bar, History, Item, PadContext, Tap, usePadState, usePlot, useTouch, type Plotting } from "./parts";
import { targetNow, useTarget } from "./target";
import "./plot.css";

export type PlotProps = {
  padKey: string;
  /** It covers the chat, so it takes the focus. */
  covers: boolean;
};

export default function PlotPad({ padKey, covers }: PlotProps) {
  const [pad, setPad] = useState<Pad>();
  const graph = useRef<GraphHandle | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const key = useRef(padKey);
  key.current = padKey;
  const now = useRef<Pad>(undefined);
  const keeper = useRef<Keeper>(undefined);
  /** Not only what is drafted: whoever comes back at once finds what they typed last. */
  const first = useRef<ReturnType<typeof plots.newest>>(undefined);
  first.current ??= plots.newest(padKey);

  // A layout effect, so that it ends before what it shows.
  useLayoutEffect(() => {
    const kept = (keeper.current = keep(() => now.current, () => key.current));
    const made = (now.current = createPad(first.current!.plot ?? emptyPlot(), {
      changed: () => kept.changed(made.store.getState().plot),
      drawn: () => graph.current?.soon(),
    }));
    setPad(made);
    if (first.current!.undrawn) kept.changed(first.current!.plot!);
    const leave = () => {
      plots.leave(key.current);
      void kept.flush();
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      first.current = { plot: made.store.getState().plot };
      void kept.flush();
      made.close();
    };
  }, []);
  useEffect(() => {
    plots.setLive({ key: padKey, flush: async () => keeper.current?.flush(), show: (next) => keeper.current?.show(next), get pad() { return now.current; } });
    return () => plots.setLive();
  }, [padKey]);

  return (
    <div className="absolute inset-0 overflow-hidden" ref={root} onPointerMoveCapture={(e) => pointed(e, "plot")} onPointerLeave={() => pointedAway()}>
      {pad && <Controls pad={pad} graph={graph} covers={covers} root={root} />}
    </div>
  );
}

/** From here up the list has a place at the left of the plot, and below it otherwise. */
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
    if ((covers || asked) && (empty || !touch)) pad.focus(listed(rows).at(-1)!.id);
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
      else if (!ctrl && e.shiftKey && e.altKey && (e.code === "KeyD" || e.code === "KeyH")) {
        const { lead, plot } = pad.store.getState();
        const row = plot.rows.find((r) => r.id === lead);
        if (!row) return;
        if (e.code === "KeyD") pad.duplicate(row.id);
        else if (row.kind === "table") {
          const hide = row.columns.slice(1).some((c) => !c.hidden);
          pad.patch<Table>(row.id, { columns: row.columns.map((c, i) => (i ? { ...c, hidden: hide || undefined } : c)) });
        } else if (row.kind !== "note") pad.patch<Maths | Picture | Folder>(row.id, { hidden: !row.hidden || undefined });
      } else if (!ctrl && e.shiftKey && e.altKey && e.code === "KeyT") pad.addTable(undefined, pad.store.getState().lead);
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
  return (
    <PadContext.Provider value={plotting}>
      <Layout room={room} graph={graph} onAxes={() => setDialog("axes")} onHelp={() => setDialog("help")} />
      {dialog === "axes" && <Axes stage={graph.current?.stage} onClose={() => setDialog(undefined)} />}
      {dialog === "help" && <Help onClose={() => setDialog(undefined)} />}
    </PadContext.Provider>
  );
}

/** The list's size: beside the plot how wide it is, and below it its share of the height. Remembered for the account. */
const WIDTH = { key: "plot:list-width", usual: 320, least: 240 };
const SHARE = { key: "plot:list-share", usual: 0.44, least: 0.2, most: 0.8 };
const FOLDED = "plot:list-folded";
/** The narrowest and the lowest plot worth looking at. */
const PLOT = { w: 300, h: 150 };
const between = (least: number, v: number, most: number) => Math.max(least, Math.min(most, v));
const stored = (key: string) => Number(preferences.getItem(key)) || undefined;
/** What the numbers on the axes keep clear of. */
const EDGE: Sides = { top: 8, right: 8, bottom: 8, left: 8 };

function Layout({ room, graph, onAxes, onHelp }: { room: Room; graph: React.RefObject<GraphHandle | null>; onAxes: () => void; onHelp: () => void }) {
  const { touch, keypad, setKeypad } = usePlot();
  const [width, setWidth] = useState(() => stored(WIDTH.key));
  const [share, setShare] = useState(() => stored(SHARE.key));
  const [folded, setFolded] = useState(() => preferences.getItem(FOLDED) === "on");
  const wide = room.w >= WIDE;
  /** The keys have a place of their own below the list, and lie on the plot beside it. */
  const keys = keypad && !wide ? (touch ? 238 : 182) : 0;
  const [least, most] = wide ? [WIDTH.least, room.w - PLOT.w] : [120, Math.max(120, room.h - keys - PLOT.h)];
  const size = Math.round(between(least, wide ? (width ?? WIDTH.usual) : between(SHARE.least, share ?? SHARE.usual, SHARE.most) * (room.h - keys), most));
  const taken = folded ? 0 : size;
  const resize = (to: number | undefined, done: boolean) => {
    const next = to === undefined ? undefined : wide ? Math.round(between(least, to, most)) : between(least, to, most) / (room.h - keys);
    (wide ? setWidth : setShare)(next);
    const { key } = wide ? WIDTH : SHARE;
    if (next === undefined) preferences.removeItem(key);
    else if (done) preferences.setItem(key, String(next));
  };
  const fold = (on: boolean) => {
    setFolded(on);
    preferences.setItem(FOLDED, on ? "on" : "off");
    if (on) setKeypad(false);
  };
  return (
    <>
      {/* It stays the same element in every layout, so that a formula keeps the focus. */}
      <section
        aria-label="List"
        hidden={folded}
        className={cn("absolute flex flex-col bg-background", folded && "hidden", wide ? "inset-y-0 left-0 border-r" : "inset-x-0 border-t")}
        style={wide ? { width: size } : { bottom: keys, height: size }}
      >
        <Header onFold={() => fold(true)} wide={wide} />
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <List />
        </div>
        <Divider wide={wide} size={size} least={least} most={most} onResize={resize} />
      </section>
      <div className="absolute top-0 right-0 overflow-hidden" style={wide ? { left: taken, bottom: 0 } : { left: 0, bottom: keys + taken }}>
        <Graph covered={EDGE} middle={(room.h - (wide ? 0 : keys + taken)) / 2} ref={graph} />
        <div className="pointer-events-none absolute inset-0 z-4">
          {folded && (
            <div data-buttons className={cn(bar, "absolute left-2 p-0.5", wide ? "top-2" : "bottom-2")}>
              <Act name="Show the list" onClick={() => fold(false)}>
                {wide ? <PanelLeftOpen /> : <PanelBottomOpen />}
              </Act>
            </div>
          )}
          <Beside onAxes={onAxes} onHelp={onHelp} small={touch && !wide} />
          {keypad && wide && (
            <div className="absolute inset-x-2 bottom-2 mx-auto max-w-[440px]">
              <Keypad onClose={() => setKeypad(false)} />
            </div>
          )}
        </div>
      </div>
      {keypad && !wide && (
        <div className="absolute inset-x-0 bottom-0 border-t bg-popover" style={{ height: keys }}>
          <Keypad className="rounded-none border-0 shadow-none" onClose={() => setKeypad(false)} />
        </div>
      )}
    </>
  );
}

/** Between the list and the plot: drag it, use the arrow keys, or double-click to put it back. */
function Divider({ wide, size, least, most, onResize }: { wide: boolean; size: number; least: number; most: number; onResize: (to: number | undefined, done: boolean) => void }) {
  const drag = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const edge = e.currentTarget;
    const start = wide ? e.clientX : -e.clientY;
    let to = size;
    edge.setPointerCapture(e.pointerId);
    edge.onpointermove = (m) => onResize((to = size + (wide ? m.clientX : -m.clientY) - start), false);
    edge.onlostpointercapture = () => {
      edge.onpointermove = edge.onlostpointercapture = null;
      if (to !== size) onResize(to, true);
    };
  };
  return (
    <div
      role="separator"
      aria-orientation={wide ? "vertical" : "horizontal"}
      aria-label={wide ? "Width of the list" : "Height of the list"}
      aria-valuenow={size}
      aria-valuemin={least}
      aria-valuemax={most}
      tabIndex={0}
      title="Drag to resize. Double-click to put it back."
      className={cn(
        "group/edge absolute z-10 touch-none outline-none after:absolute after:transition-[background-color] hover:after:bg-input focus-visible:after:bg-brand active:after:bg-brand",
        wide
          ? "inset-y-0 -right-[5px] w-[9px] cursor-col-resize after:inset-y-0 after:left-1 after:w-px pointer-coarse:-right-[11px] pointer-coarse:w-[21px] pointer-coarse:after:left-2.5"
          : "inset-x-0 -top-[7px] h-[13px] cursor-row-resize after:inset-x-0 after:top-1.5 after:h-px pointer-coarse:-top-[14px] pointer-coarse:h-[24px] pointer-coarse:after:top-3.5",
      )}
      onPointerDown={drag}
      onDoubleClick={() => onResize(undefined, true)}
      onKeyDown={(e) => {
        const by = (wide ? { ArrowLeft: -24, ArrowRight: 24 } : { ArrowUp: 24, ArrowDown: -24 })[e.key as "ArrowUp"];
        if (e.key === "Home") onResize(undefined, true);
        else if (by) onResize(size + by, true);
        else return;
        e.preventDefault();
      }}
    >
      {/* Where it isn't at the edge of a column, something has to say that it moves. */}
      {!wide && <span className="absolute top-[9px] left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-input pointer-coarse:top-[17px]" aria-hidden="true" />}
    </div>
  );
}

function Header({ onFold, wide }: { onFold: () => void; wide: boolean }) {
  const { pad, keypad, setKeypad } = usePlot();
  const toggle = () => {
    setKeypad(!keypad);
    if (keypad || targetNow()) return;
    const { lead, plot } = pad.store.getState();
    const row = plot.rows.find((r) => r.id === lead) ?? listed(plot.rows).at(-1)!;
    if (row.kind === "note" || row.kind === "folder") pad.addMaths(row.id);
    else pad.focus(row.id);
  };
  return (
    <div className={cn("flex flex-none items-center gap-0.5 border-b px-1.5 py-1", !wide && "pt-2")} role="toolbar" aria-label="List of formulas">
      <Add />
      <History />
      <span className="flex-1" />
      <Act name="Keys for maths" aria-pressed={keypad} onPointerDown={(e) => e.preventDefault()} onClick={toggle}>
        <Keyboard />
      </Act>
      <Act name="Hide the list" onClick={onFold}>
        {wide ? <PanelLeftClose /> : <PanelBottomClose />}
      </Act>
    </div>
  );
}

const useAway = () => usePadState((s) => (s.plot.space ? s.plot.box !== START_BOX && JSON.stringify(s.plot.box) !== JSON.stringify(START_BOX) : !isHome(s.plot.view, s.plot.settings)));
/** What is about the plot and not about the list, at its right edge. On a phone two fingers zoom, and the way back is there once there is one. */
function Beside({ onAxes, onHelp, small }: { onAxes: () => void; onHelp: () => void; small: boolean }) {
  const { pad } = usePlot();
  const space = usePadState((s) => s.plot.space);
  const away = useAway();
  const by = (share: number) => pad.zoom?.(share);
  const home = (
    <Act name="Back to the start view" hint={small ? undefined : "0"} disabled={!away} onClick={() => pad.home()}>
      <House />
    </Act>
  );
  return (
    <div className="absolute top-2 right-2 flex flex-col gap-2">
      <div data-buttons className={cn(bar, "flex flex-col gap-0.5 p-0.5")}>
        <Menu onAxes={onAxes} onHelp={onHelp} />
        <Act name="Plot in 3D" hint={small ? undefined : "Alt+3"} aria-pressed={space} className="text-[12.5px] font-medium pointer-coarse:text-[14px]" onClick={() => pad.change({ space: !space })}>
          3D
        </Act>
      </div>
      {small ? (
        away && <div data-buttons className={cn(bar, "animate-in p-0.5 duration-120 fade-in-0")}>{home}</div>
      ) : (
        <div data-buttons className={cn(bar, "flex flex-col gap-0.5 p-0.5")} role="group" aria-label="Zoom">
          <Act name="Zoom in" hint="+" onClick={() => by(1 / STEP)}>
            {ZoomInIcon}
          </Act>
          {home}
          <Act name="Zoom out" hint="−" onClick={() => by(STEP)}>
            {ZoomOutIcon}
          </Act>
        </div>
      )}
    </div>
  );
}

/** What can be put on the list. */
const ADD: { name: string; icon: ReactNode; /** Without it, a file is asked for. */ do?: (pad: Pad) => void }[] = [
  { name: "Formula", icon: <SquareFunction />, do: (pad) => pad.addMaths() },
  { name: "Table", icon: <Table2 />, do: (pad) => pad.addTable(undefined, pad.store.getState().lead) },
  { name: "Note", icon: <StickyNote />, do: (pad) => pad.addNote(pad.store.getState().lead) },
  { name: "Picture", icon: <ImageIcon /> },
  { name: "Folder", icon: <FolderClosed />, do: (pad) => pad.addFolder(pad.store.getState().lead) },
];
function Add() {
  const { pad } = usePlot();
  /** The row has the focus once the menu is gone. */
  const next = useRef<(typeof ADD)[number]>(undefined);
  const file = useRef<HTMLInputElement>(null);
  const take = async (picked?: File) => {
    if (!picked) return;
    try {
      const { plot, lead } = pad.store.getState();
      pad.addPicture(await pictureFrom(picked, MOST_PICTURES - pictured(plot.rows)), lead);
    } catch (e) {
      toast(e instanceof Error ? e.message : "The picture couldn’t be added.", { tone: "error" });
    }
  };
  return (
    <>
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        aria-label="Picture"
        onChange={(e) => {
          void take(e.target.files?.[0]);
          // The same one again is a change, too.
          e.target.value = "";
        }}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Tap aria-label="Add" title="Add">
            <Plus />
          </Tap>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          data-plot-part
          align="start"
          sideOffset={6}
          collisionPadding={8}
          className="min-w-[180px]"
          onCloseAutoFocus={(e) => {
            if (!next.current) return;
            e.preventDefault();
            next.current.do?.(pad);
            next.current = undefined;
          }}
        >
          {ADD.map((a) => (
            <Item key={a.name} icon={a.icon} onSelect={() => (a.do ? void (next.current = a) : file.current!.click())}>
              {a.name}
            </Item>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
