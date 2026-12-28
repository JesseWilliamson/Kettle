"use client";

// The plot itself, flat or in 3D, with what is read off it beside the pointer.
import { useEffect, useLayoutEffect, useRef, useState, type Ref } from "react";
import { Spinner } from "@/components/spinner";
import { onPaint, paint } from "@/lib/draw/palette";
import { thingsOf } from "@/lib/plot/paint";
import type { Space } from "@/lib/plot/space";
import { openStage, type Readout, type Stage } from "@/lib/plot/stage";
import type { Plot } from "@/lib/plot/state";
import type { Sides } from "@/lib/plot/view";
import { written } from "@/lib/plot/numbers";
import { usePadState, usePlot } from "./parts";

export type GraphHandle = { soon(): void; stage?: Stage };

const LABEL = "pointer-events-none absolute top-0 left-0 rounded-[7px] border border-input bg-popover/95 px-2 py-0.5 text-[12.5px] leading-[1.5] whitespace-nowrap tabular-nums shadow-soft";

/** What is read off, each beside its place, inside the canvas and clear of the others. Only the last of them is said by a screen reader; the others are there to be read. */
function useReadout() {
  const label = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLDivElement>(null);
  const write = (covered: Sides) => (last?: Readout, others: readonly Readout[] = []) => {
    if (!label.current || !more.current) return;
    const { clientWidth, clientHeight } = label.current.parentElement!;
    const within: Sides = { top: covered.top + 4, right: clientWidth - 8, bottom: clientHeight - covered.bottom - 4, left: 8 };
    // They move with every frame, so React has no part in them.
    for (let i = more.current.childElementCount; i < others.length; i++) more.current.append(Object.assign(document.createElement("div"), { role: "note", className: LABEL + " z-1" }));
    // Only once there is something to put beside them.
    const buttons = last || others.length ? buttonsOver(label.current.parentElement!) : [];
    const taken = [...buttons];
    // Those that were there first keep their side.
    [...more.current.children].forEach((el, i) => set(el as HTMLElement, others[i], within, taken, buttons));
    set(label.current, last, within, taken, buttons);
  };
  const element = (
    <>
      <div ref={label} hidden role="status" className={LABEL + " z-2"} />
      <div ref={more} />
    </>
  );
  return { write, element };
}
type Box = { x: number; y: number; w: number; h: number };
const meet = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** Where the groups of buttons are that lie over the plot. */
function buttonsOver(plot: HTMLElement): Box[] {
  const from = plot.getBoundingClientRect();
  return [...plot.querySelectorAll("[data-buttons]")].map((el) => {
    const { left, top, width: w, height: h } = el.getBoundingClientRect();
    return { x: left - from.left, y: top - from.top, w, h };
  });
}
/** Beside its place and off the line, between these edges; on another side if one is there already. If none is free it is at least beside the buttons. */
function set(el: HTMLElement, at: Readout | undefined, within: Sides, taken: Box[], buttons: readonly Box[]) {
  el.hidden = !at;
  if (!at) return;
  if (el.textContent !== at.text) el.textContent = at.text;
  const { offsetWidth: w, offsetHeight: h } = el;
  const before = at.X + 12 + w > within.right;
  const below = at.Y - h - 10 < within.top || (!!at.rises?.[before ? 0 : 1] && at.Y + 14 + h < within.bottom);
  const side = (before: boolean, below: boolean): Box => ({ x: before ? at.X - 12 - w : at.X + 12, y: below ? at.Y + 14 : at.Y - h - 10, w, h });
  const beside = [side(before, below), side(before, !below), side(!before, below), side(!before, !below)];
  // Between two that are close there may be room only beyond them.
  const sides = [...beside, ...beside.map((b) => ({ ...b, y: b.y + (b.y > at.Y ? h + 2 : -h - 2) }))];
  const inside = ({ x, y }: Box) => x >= within.left && x + w <= within.right && y >= within.top && y + h <= within.bottom;
  const box = sides.find((b) => inside(b) && !taken.some((t) => meet(b, t))) ?? sides[0];
  const under = buttons.find((b) => meet(box, b));
  if (under) box.x = under.x + under.w / 2 > (within.left + within.right) / 2 ? under.x - 4 - w : under.x + under.w + 4;
  // Out of sight together with its place, where a screen reader still finds it.
  if (at.X >= 0) box.x = Math.max(within.left, box.x);
  taken.push(box);
  el.style.translate = `${Math.round(box.x)}px ${Math.round(box.y)}px`;
}

/** `middle` is that of the part nothing covers, from the top. */
export function Graph({ covered, middle, ref }: { covered: Sides; middle: number; ref: Ref<GraphHandle> }) {
  const space = usePadState((s) => s.plot.space);
  return space ? <InBox covered={covered} ref={ref} /> : <Flat covered={covered} middle={middle} ref={ref} />;
}
const give = (ref: Ref<GraphHandle>, handle: GraphHandle | null) => void (typeof ref === "function" ? ref(handle) : ref && (ref.current = handle));

function Flat({ covered, middle, ref }: { covered: Sides; middle: number; ref: Ref<GraphHandle> }) {
  const { pad } = usePlot();
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<Stage>(undefined);
  const sides = useRef(covered);
  sides.current = covered;
  const { write, element } = useReadout();
  useLayoutEffect(() => {
    const made = openStage(canvas.current!, pad, { read: (last, others) => write(sides.current)(last, others) });
    stage.current = made;
    made.cover(sides.current);
    made.measure();
    give(ref, { soon: made.soon, stage: made });
    return () => {
      made.close();
      give(ref, null);
    };
  }, [pad]);
  useLayoutEffect(() => stage.current?.cover(covered), [covered]);
  return (
    <>
      <canvas ref={canvas} data-graph data-middle={middle} tabIndex={0} role="img" aria-label="Plot" className="absolute inset-0 size-full touch-none outline-none" />
      {element}
    </>
  );
}

const name = (x: number, y: number, z: number) => `(${[x, y, z].map((v) => written(v, 4)).join(", ")})`;

/** The view in 3D, whose code comes with the first use of it. */
function InBox({ covered, ref }: { covered: Sides; ref: Ref<GraphHandle> }) {
  const { pad, touch } = usePlot();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"loading" | "shown" | "failed" | "lost">("loading");
  const [turn, setTurn] = useState(0);
  const sides = useRef(covered);
  sides.current = covered;
  const again = useRef<() => void>(undefined);
  const { write, element } = useReadout();
  useEffect(() => {
    let space: Space | undefined;
    let over = false;
    let frame = 0;
    /** While it is being turned by hand. */
    let own = false;
    const el = canvas.current!;
    const show = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (!space) return;
      const { plot, readings } = pad.store.getState();
      const things = thingsOf(plot, (id) => pad.work.solid.get(id), readings);
      space.show({ things, box: plot.box, settings: plot.settings, paint, covered: sides.current });
    };
    const soon = () => void (frame ||= requestAnimationFrame(show));
    const want = () => {
      const { plot, lead } = pad.store.getState();
      pad.work.want({ rows: plot.rows, space: true, settings: plot.settings, box: plot.box, lead });
    };
    again.current = soon;
    give(ref, { soon });
    want();
    const stop = [
      onPaint(soon),
      pad.store.subscribe((next, last) => {
        if (next.plot === last.plot) return;
        want();
        // Something was typed. What a slider does that plays isn't.
        if (next.plot.rows !== last.plot.rows && !next.playing.size) space?.halt();
        // Put somewhere else by a button: at once, or a glide that is still going on would take it away from there.
        if (!own && next.plot.box !== last.plot.box) show();
        else soon();
      }),
    ];
    // Also its picture for the message needs it.
    import("@/lib/plot/space").then(
      ({ openSpace }) => {
        if (over) return;
        try {
          const turned = (box: Plot["box"]) => {
            own = true;
            pad.look({ box });
            own = false;
          };
          space = openSpace(el, { box: turned, lost: () => setState("lost") });
          pad.zoom = space.zoom;
          pad.halt = space.halt;
          setState("shown");
          show();
        } catch (e) {
          console.warn("plot in 3D", e);
          setState("failed");
        }
      },
      () => over || setState("failed"),
    );
    const read = (e: PointerEvent) => {
      if (e.type === "pointermove" && (e.buttons || e.pointerType !== "mouse")) return;
      const at = space?.at(e.clientX, e.clientY);
      el.style.cursor = at && pad.store.getState().readings[at.row]?.click ? "pointer" : "";
      const box = el.getBoundingClientRect();
      write(sides.current)(at && { X: e.clientX - box.left, Y: e.clientY - box.top, text: name(at.x, at.y, at.z) });
    };
    const leave = () => write(sides.current)();
    /** A click on something that does something then, and not the end of turning it. */
    let from: [number, number] = [0, 0];
    const press = (e: PointerEvent) => void ((from = [e.clientX, e.clientY]), leave());
    const click = (e: Event) => {
      const { clientX, clientY } = e as PointerEvent;
      const row = Math.hypot(clientX - from[0], clientY - from[1]) < 5 && space?.at(clientX, clientY)?.row;
      if (row && pad.store.getState().readings[row]?.click) pad.act(row, "click");
      else read(e as PointerEvent);
    };
    el.addEventListener("pointermove", read);
    el.addEventListener("click", click);
    el.addEventListener("pointerdown", press);
    el.addEventListener("pointerleave", leave);
    return () => {
      over = true;
      cancelAnimationFrame(frame);
      stop.forEach((s) => s());
      el.removeEventListener("pointermove", read);
      el.removeEventListener("click", click);
      el.removeEventListener("pointerdown", press);
      el.removeEventListener("pointerleave", leave);
      space?.close();
      pad.zoom = pad.halt = undefined;
      give(ref, null);
    };
  }, [pad, turn]);
  useEffect(() => again.current?.(), [covered]);
  const message = "absolute inset-x-0 z-1 grid place-items-center p-6 text-center text-sm text-muted-foreground";
  const middle = { top: covered.top, bottom: covered.bottom, left: covered.left, right: covered.right };
  return (
    <>
      <canvas key={turn} ref={canvas} data-graph tabIndex={0} role="img" aria-label="Plot in 3D" className="absolute inset-0 size-full touch-none outline-none" />
      {element}
      {state === "loading" && (
        <div className={message + " animate-in delay-300 duration-300 fill-mode-both fade-in-0"} style={middle} role="status" aria-label="Loading">
          <Spinner />
        </div>
      )}
      {(state === "failed" || state === "lost") && (
        <div className={message} style={middle} role="alert">
          <p className="max-w-[34ch]">
            <strong className="block font-semibold text-foreground">{state === "lost" ? "The view in 3D stopped." : "3D doesn’t work here."}</strong>
            {state === "lost" ? "The browser took its memory back. " : "This needs a browser with WebGL. "}
            <button
              type="button"
              className="text-brand-ink underline-offset-2 hover:underline"
              onClick={() => {
                if (state === "failed") return pad.change({ space: false });
                setState("loading");
                setTurn(turn + 1);
              }}
            >
              {state === "lost" ? "Show it again" : "Back to 2D"}
            </button>
          </p>
        </div>
      )}
      {state === "shown" && <span className="sr-only">{touch ? "Drag to turn it" : "Drag to turn it, or use the arrow keys"}</span>}
    </>
  );
}
