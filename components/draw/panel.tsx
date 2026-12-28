"use client";

// Drawing and plotting beside the chat. The pad is part of the page: open at the
// right where there is room for both, and over the chat on a phone. One pad
// serves the message box and every question card. The whiteboard and the plot
// take turns in it.
import dynamic from "next/dynamic";
import {
  Component,
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ChartSpline, ChevronDown, PenLine, RotateCw, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { Spinner } from "@/components/spinner";
import { Button } from "@/components/ui/button";
import { CoveredVoice } from "@/components/voice/talk";
import { Offered } from "./offered";
import { goesAlong, leaveOut, usePad } from "@/lib/draw/pads";
import { beginWithoutPad, closePad, endWithoutPad, PAD_MIN, resetWidth, resizePad, setRoom, togglePad, usePanel, type Tool } from "@/lib/draw/panel";
import { touched } from "@/lib/draw/hands";
import { usePaint } from "@/lib/draw/theme";
import { plots } from "@/lib/plot/drafts";

type ButtonProps = { className?: string; disabled?: boolean };
/** Shows the whiteboard, or hides it. */
export const DrawButton = (props: ButtonProps) => <ToolButton tool="draw" name="Draw" icon={PenLine} {...props} />;
/** Shows the plot, or hides it. */
export const PlotButton = (props: ButtonProps) => <ToolButton tool="plot" name="Plot" icon={ChartSpline} {...props} />;

function ToolButton({ tool, name, icon: Icon, className, disabled }: ButtonProps & { tool: Tool; name: string; icon: LucideIcon }) {
  const { open, tool: now } = usePanel();
  return (
    <button
      type="button"
      className={cn(
        "grid flex-none place-items-center rounded-full border transition-[background-color,color] duration-120 disabled:opacity-50",
        className,
      )}
      aria-label={name}
      aria-expanded={open && now === tool}
      title={name}
      disabled={disabled}
      onClick={() => togglePad(tool)}
    >
      <Icon aria-hidden="true" className="size-4" />
    </button>
  );
}

const Slot = createContext<HTMLElement | null>(null);

/** The chat, with the pad beside or over it. `fresh` is for a chat that has nothing in it yet. */
export function PadLayout({ padKey, uid, shown, fresh, children }: { padKey: string; uid: number; shown: boolean; fresh: boolean; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const { open, tool, side, width, most } = usePanel();
  const plotting = tool === "plot";
  // Only as it begins: the first message changes nothing beside the chat.
  useLayoutEffect(() => {
    if (!fresh) return;
    beginWithoutPad();
    return endWithoutPad;
  }, []);
  useLayoutEffect(() => {
    const el = root.current!;
    const measure = () => setRoom(el.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  usePaint();
  return (
    <div className="relative isolate flex min-h-0 flex-1" ref={root}>
      <Slot.Provider value={slot}>
        {/* Out of reach once the pad lies over it. Not inert: in older Chromes, a text box that was takes no text any more. */}
        <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", open && !side && "invisible transition-[visibility] duration-220")}>
          {children}
        </div>
      </Slot.Provider>
      {open && (
        <section
          className={cn(
            "flex min-h-0 min-w-0 flex-col bg-background",
            side
              ? "relative flex-none border-l"
              : "absolute inset-0 z-40 animate-in border-t pb-[env(safe-area-inset-bottom)] duration-220 ease-app fade-in-0 slide-in-from-bottom-6",
          )}
          style={side ? { width } : undefined}
          aria-label={plotting ? "Plot" : "Drawing"}
          onPointerDownCapture={() => touched(true)}
          onWheelCapture={() => touched()}
          onKeyDownCapture={() => touched()}
        >
          {side ? (
            <Edge width={width} most={most} name={plotting ? "Width of the plot" : "Width of the drawing"} />
          ) : (
            <>
              <header className="flex min-h-[52px] items-center gap-1.5 border-b pr-2.5 pl-4 max-sm:pl-3">
                {plotting ? <PlotGoes padKey={padKey} /> : <DrawingGoes padKey={padKey} />}
                {/* The message box is under here. */}
                <CoveredVoice />
                <Button className="pointer-coarse:h-11" onClick={closePad}>
                  Done
                </Button>
              </header>
              <div className="contents" ref={setSlot} />
            </>
          )}
          <div className="relative min-h-0 flex-1">
            <Pad key={tool + uid} tool={tool} padKey={padKey} shown={shown || !side} />
            <Offered padKey={padKey} />
          </div>
        </section>
      )}
    </div>
  );
}

/** The question, above the canvas where that covers the chat. */
export function OverPad({ children }: { children: ReactNode }) {
  const slot = useContext(Slot);
  const [whole, setWhole] = useState(false);
  if (!slot) return null;
  return createPortal(
    <div className="flex items-start gap-1 border-b bg-raised py-2 pr-2 pl-4 max-sm:pl-3">
      <div className={cn("min-w-0 flex-1", whole ? "max-h-[34dvh] overflow-y-auto" : "max-h-[3.1em] overflow-hidden")}>{children}</div>
      <Button
        variant="ghost"
        size="icon"
        className="pointer-coarse:size-11"
        aria-expanded={whole}
        aria-label={whole ? "Show less of the question" : "Show the whole question"}
        onClick={() => setWhole(!whole)}
      >
        <ChevronDown className={cn("transition-[rotate]", whole && "rotate-180")} />
      </Button>
    </div>,
    slot,
  );
}

function DrawingGoes({ padKey }: { padKey: string }) {
  const pad = usePad(padKey);
  return <Goes something={!!(pad.draft || pad.marked) && !pad.sent} goes={goesAlong(pad)} out={pad.out} leaveOut={(out) => leaveOut(padKey, out)} />;
}
function PlotGoes({ padKey }: { padKey: string }) {
  const plot = plots.use(padKey);
  return <Goes something={!!(plot.draft || plot.marked) && !plot.sent} goes={plots.goesAlong(plot)} out={plot.out} leaveOut={(out) => plots.leaveOut(padKey, out)} />;
}
/** Says what will happen to what is on the pad where that covers the message box. */
function Goes({ something, goes, out, leaveOut }: { something: boolean; goes: boolean; out?: boolean; leaveOut: (out: boolean) => void }) {
  return (
    <p className="min-w-0 flex-1 text-[13px] leading-[1.3] text-muted-foreground">
      {something && (
        <>
          {goes ? "Goes with what you send next. " : "Stays here. "}
          <Button
            variant="link"
            size="text"
            className="relative inline text-[13px] leading-[inherit] whitespace-normal before:absolute before:-inset-2.5"
            onClick={() => leaveOut(!out)}
          >
            {out ? "Include it" : "Leave it out"}
          </Button>
        </>
      )}
    </p>
  );
}

/** The panel's left edge: drag it, use the arrow keys, or double-click to put it back. */
function Edge({ width, most, name }: { width: number; most: number; name: string }) {
  const drag = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const edge = e.currentTarget;
    const start = e.clientX;
    let to = width;
    edge.setPointerCapture(e.pointerId);
    edge.onpointermove = (m) => resizePad((to = width + start - m.clientX), false);
    edge.onlostpointercapture = () => {
      edge.onpointermove = edge.onlostpointercapture = null;
      if (to !== width) resizePad(to);
    };
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const by = { ArrowLeft: 24, ArrowRight: -24 }[e.key];
    if (e.key === "Home") resetWidth();
    else if (by) resizePad(width + by);
    else return;
    e.preventDefault();
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={name}
      aria-valuenow={width}
      aria-valuemin={PAD_MIN}
      aria-valuemax={most}
      tabIndex={0}
      className="absolute inset-y-0 -left-[5px] z-10 w-[9px] cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1 after:w-px after:transition-[background-color,box-shadow] hover:after:bg-input focus-visible:after:bg-brand focus-visible:after:shadow-[0_0_0_1px_var(--brand)] active:after:bg-brand pointer-coarse:-left-[11px] pointer-coarse:w-[21px] pointer-coarse:after:left-2.5"
      title="Drag to resize. Double-click to put it back."
      onPointerDown={drag}
      onDoubleClick={resetWidth}
      onKeyDown={onKeyDown}
    />
  );
}

const wait = "absolute inset-0 flex flex-col items-center justify-center gap-3.5 p-6 text-center text-muted-foreground";
/** Quiet at first: usually the canvas is there at once. */
const Loading = () => (
  <div className={cn(wait, "animate-in delay-700 duration-300 fill-mode-both fade-in-0")} role="status" aria-label="Loading">
    <Spinner />
  </div>
);
// Made anew for each try, since a failed load is remembered.
const loadEditor = () =>
  dynamic(() => import("./editor"), {
    ssr: false,
    loading: ({ error }) => {
      if (error) throw error;
      return <Loading />;
    },
  });
const loadPlot = () =>
  dynamic(() => import("@/components/plot/pad"), {
    ssr: false,
    loading: ({ error }) => {
      if (error) throw error;
      return <Loading />;
    },
  });
let editor: ReturnType<typeof loadEditor> | undefined;
let plot: ReturnType<typeof loadPlot> | undefined;

class Fallback extends Component<{ children: ReactNode; failed: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.failed : this.props.children;
  }
}

/** True once the browser has nothing better to do after `when`. */
function useIdle(when: boolean) {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!when || idle) return;
    if (!("requestIdleCallback" in window)) {
      const t = setTimeout(() => setIdle(true), 200);
      return () => clearTimeout(t);
    }
    const id = requestIdleCallback(() => setIdle(true), { timeout: 2000 });
    return () => cancelIdleCallback(id);
  }, [when, idle]);
  return idle;
}

/** The whiteboard or the plot, loaded after the chat has shown. */
function Pad({ tool, padKey, shown }: { tool: Tool; padKey: string; shown: boolean }) {
  const { side } = usePanel();
  const pad = usePad(padKey);
  const plotted = plots.use(padKey);
  const { ready } = tool === "plot" ? plotted : pad;
  const [tries, setTries] = useState(0);
  const idle = useIdle(shown);
  if (!(idle || !side) || !ready) return <Loading />;
  const Editor = tool === "draw" && (editor ??= loadEditor());
  const Plot = tool === "plot" && (plot ??= loadPlot());
  return (
    <Fallback
      key={tries}
      failed={
        <div className={wait} role="alert">
          <p className="max-w-[34ch] text-sm leading-normal">
            <strong className="block font-semibold text-foreground">{tool === "plot" ? "The plot" : "Drawing"} didn’t load.</strong> Check
            your connection. Anything you {tool === "plot" ? "plotted" : "drew"} before is safe.
          </p>
          <Button
            variant="outline"
            onClick={() => {
              // Some browsers remember that a script failed until the page reloads.
              if (tries) return location.reload();
              if (tool === "plot") plot = undefined;
              else editor = undefined;
              setTries(tries + 1);
            }}
          >
            <RotateCw /> {tries ? "Reload the page" : "Try again"}
          </Button>
        </div>
      }
    >
      {Editor && <Editor padKey={padKey} draft={pad.draft} covers={!side} />}
      {Plot && <Plot padKey={padKey} covers={!side} />}
    </Fallback>
  );
}
