"use client";
// The drawing surface: the engine in vendor/excalidraw with this app's own
// controls. Load it with next/dynamic and ssr: false, never directly: it needs
// a browser and is large.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { App, CaptureUpdateAction, newElementWith, type AppState, type ExcalidrawElement, type ExcalidrawImperativeAPI } from "@excalidraw/excalidraw";
import { itemsOf, thingOf, type Item } from "@/lib/draw/board";
import { hide, type TeachersMark } from "@/lib/draw/hand";
import { handsOn, setOffer } from "@/lib/draw/hands";
import { drawings, setLive, setMarked, type Mark, type PadDraft } from "@/lib/draw/pads";
import { around, covers, grown, holds, type Box } from "@/lib/draw/place";
import { madeBefore } from "@/lib/draw/teach";
import { isTeachers } from "@/lib/plot/hand";
import { render, restored } from "@/lib/draw/render";
import { watchBoard } from "@/lib/timeline/board";
import { note } from "@/lib/timeline/log";
import { pointed, pointedAway } from "@/lib/timeline/pointer";
import { mayRead, stillWriting } from "@/lib/timeline/reader";
import { looksLike, showsAnother, stepped } from "@/lib/timeline/states";
import { covered, layout } from "@/lib/draw/layout";
import { keepOptions, optionsOf, readOptions } from "@/lib/draw/options";
import { Tools, type Asked } from "./tools";
import "./editor.css";

/** Long enough that a word isn't drawn letter by letter. */
const SETTLE_MS = 700;

const typing = (target: EventTarget | null) => target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement;
const busy = (s: AppState) => s.cursorButton === "down" || !!s.editingTextElement || !!s.multiElement;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const signature = (elements: readonly ExcalidrawElement[]) => elements.map((e) => e.id + e.version + e.isDeleted).join();
const blank = (e: ExcalidrawElement) => e.isDeleted || (e.type === "text" && !e.text.trim());

export type EditorProps = {
  padKey: string;
  draft?: PadDraft;
  /** It covers the chat, so it takes the focus. */
  covers: boolean;
};

export default function Editor({ padKey, draft, covers }: EditorProps) {
  const root = useRef<HTMLDivElement>(null);
  const [hint, setHint] = useState(draft ? "" : START);
  const [asked, setAsked] = useState<Asked>(null);
  const first = useRef(draft);
  const key = useRef(padKey);
  key.current = padKey;
  const pad = useRef<ReturnType<typeof keeper> | null>(null);
  pad.current ??= keeper(first.current, () => key.current, setHint);

  useEffect(() => {
    const keep = pad.current!;
    setLive({
      key: padKey,
      show: keep.show,
      clear: () => keep.clear(),
      async flush() {
        // Text being typed joins the drawing when its box loses the focus.
        const focused = document.activeElement;
        if (typing(focused) && root.current?.contains(focused)) {
          (focused as HTMLElement).blur();
          await new Promise((r) => setTimeout(r, 30));
        }
        await keep.flush();
      },
      scene: keep.scene,
      at: keep.at,
      seen: keep.seen,
      ready: keep.ready,
      idle: keep.idle,
      put: keep.put,
      teachers: keep.teachers,
      look: keep.look,
    });
    return () => setLive();
  }, [padKey]);
  // Over the chat it slides in, and marks go where the canvas was last seen.
  useEffect(() => {
    const moving = root.current?.closest("section")?.getAnimations() ?? [];
    void Promise.allSettled(moving.map((a) => a.finished)).then(() => pad.current?.moved());
  }, []);
  // Text is measured as it's typed, so the letters of formulas have to be here by then.
  // The handwriting has no Greek and few signs: those come from Inter.
  useEffect(() => {
    for (const font of ["Excalifont", '"Inter Variable"']) document.fonts.load("20px " + font, "aéθΔ→≤√").catch(() => {});
  }, []);
  // A layout effect, so it ends while the engine still has its drawing.
  useLayoutEffect(() => {
    const leave = () => void pad.current?.flush();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
      pad.current?.leave();
    };
  }, []);

  return (
    <div className="size-full" ref={root} onPointerMoveCapture={(e) => pointed(e, "board")} onPointerLeave={() => pointedAway()}>
      <App
        excalidrawAPI={(api) => pad.current!.connect(api)}
        initialData={{
          elements: (first.current?.scene ?? []) as unknown as ExcalidrawElement[],
          // What somebody chose stays, but the pen is always in hand.
          appState: {
            currentItemStrokeWidth: 1,
            ...readOptions(),
            activeTool: { type: "freedraw", customType: null, locked: false, lastActiveTool: null },
          },
          scrollToContent: !!first.current,
        }}
        onChange={(elements, state) => pad.current!.change(elements, state)}
        detectScroll
        autoFocus={covers}
        covered={() => pad.current!.covered()}
        onAsk={(panel) => setAsked({ panel })}
      >
        {hint && (
          <p className="pointer-events-none absolute inset-0 z-2 grid place-items-center p-6 text-center text-[15px] text-faint" aria-hidden="true">
            {hint}
          </p>
        )}
        <Tools onClear={() => pad.current!.clear(false)} asked={asked} />
      </App>
    </div>
  );
}

const START = "Write, sketch or work it out here";

/** Follows the canvas and keeps the draft in pads.ts current. */
function keeper(draft: PadDraft | undefined, key: () => string, onHint: (hint: string) => void) {
  let api: ExcalidrawImperativeAPI | undefined;
  let seen: string | undefined;
  /** The same, of what the teacher didn't make. */
  let own = "";
  let dirty = false;
  /** The person changed it since the last draft, not only the teacher. */
  let theirs = false;
  let due = 0;
  /** Counts drawings put here from outside: a picture of the one before is out of date. */
  let turn = 0;
  let rendering: Promise<void> = Promise.resolve();
  let after = START;
  let options: string | undefined;
  let gone = false;
  /** Tells what the person changes, and when each change began (lib/timeline). */
  const watch = watchBoard();
  let begun = 0;
  let found: { of: string; items: Item[] } | undefined;

  function draw() {
    clearTimeout(due);
    due = 0;
    if (!api || !dirty) return rendering;
    dirty = false;
    const mine = turn;
    const byThem = theirs;
    theirs = false;
    // Copies, as the engine changes its elements in place.
    const scene = api.getSceneElements().filter((e) => !blank(e)).map((e) => ({ ...e })) as unknown as Mark[];
    rendering = rendering
      .then(() => render(scene))
      .then(
        (next) => {
          if (mine !== turn) return;
          drawings.drawn(key(), next, byThem);
          // Drawn on meanwhile.
          if (dirty) setMarked(key(), true);
        },
        (e) => console.error("drawing", e),
      );
    return rendering;
  }
  const cover = () => {
    const { width, height } = api!.getAppState();
    return covered(layout({ width, height, touch: matchMedia("(pointer: coarse)").matches }));
  };
  const all = () => api?.getSceneElementsIncludingDeleted() ?? [];
  const scene = () => (api?.getSceneElements() ?? []).filter((e) => !blank(e)) as unknown as readonly Mark[];
  function inSight(): Box {
    const { width, height, scrollX, scrollY, zoom } = api!.getAppState();
    const { left, top, right, bottom } = cover();
    const z = zoom.value;
    return { x: left / z - scrollX, y: top / z - scrollY, w: Math.max(1, width - left - right) / z, h: Math.max(1, height - top - bottom) / z };
  }
  /** What is on it now is no news. */
  function remember() {
    seen = signature(all());
    own = signature(all().filter((e) => !isTeachers(e)));
    know();
  }
  function know() {
    watch.know(scene());
    looksLike(key(), "board", { scene: scene() }, drawings.state(key()).sent);
  }
  function tell() {
    const [at, to] = [begun, Date.now()];
    begun = 0;
    const changes = watch.see(scene(), at);
    const idsOf = (...kinds: string[]) => changes.flatMap((c) => (kinds.includes(c.do) ? c.ids : []));
    if (changes.length) stepped(key(), "board", { scene: scene() }, { at, to, gone: idsOf("remove", "change"), moved: idsOf("move") });
    for (const change of changes) {
      note(key(), { ...change, to });
      mayRead(key(), change, scene());
    }
  }
  /** Shows the scene as the next step to undo, and not as something the person did. */
  function commit(next: readonly ExcalidrawElement[], drawn = false) {
    const now = all();
    const wanted = new Set(next.map((e) => e.id));
    const there = new Set(now.map((e) => e.id));
    api!.updateScene({
      elements: [...now.map((e) => (wanted.has(e.id) || e.isDeleted ? e : newElementWith(e, { isDeleted: true }))), ...next.filter((e) => !there.has(e.id))],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    remember();
    onHint(next.length ? "" : after);
    if (drawn) return;
    dirty = true;
    clearTimeout(due);
    due = window.setTimeout(draw, SETTLE_MS);
  }
  /** What the teacher did while this was closed can be undone here, step by step. */
  function replay() {
    const made = madeBefore(key(), scene());
    if (!made.length) return;
    api!.updateScene({ elements: restored(made[0]), captureUpdate: CaptureUpdateAction.NEVER });
    api!.history.clear();
    for (const step of made.slice(1)) commit(restored(step), true);
  }
  function glide(of: readonly ExcalidrawElement[], box: Box, close: boolean) {
    const { width, height, zoom } = api!.getAppState();
    const { left, top, right, bottom } = cover();
    const fits = Math.min((width - left - right) / Math.max(box.w, 1), (height - top - bottom) / Math.max(box.h, 1));
    // As near as it was if all of it fits, and nearer only when that is what was asked for.
    const to = Math.max(0.1, close ? Math.min(fits * 0.75, Math.max(zoom.value, 1.4)) : Math.min(fits, zoom.value));
    api!.scrollToContent(of, { fitToViewport: true, minZoom: to, maxZoom: to, canvasOffsets: cover(), animate: !calm.matches, duration: 450 });
  }
  let offered: Box | undefined;
  return {
    scene,
    at(x: number, y: number) {
      if (!api || seen === undefined) return;
      const { scrollX, scrollY, zoom, offsetLeft, offsetTop } = api.getAppState();
      const place: [number, number] = [(x - offsetLeft) / zoom.value - scrollX, (y - offsetTop) / zoom.value - scrollY];
      if (found?.of !== seen) found = { of: seen, items: itemsOf(scene().map(thingOf)) };
      // What it touches, or else the smallest that it is in: a label before the shape around it.
      const parts = found.items.flatMap((item) => (item.parts.length ? item.parts : [item])).sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h);
      const dot = grown({ x: place[0], y: place[1], w: 0, h: 0 }, 8 / zoom.value);
      const on = parts.find((p) => p.things.some((t) => covers(t, dot))) ?? parts.find((p) => holds(p.box, dot, dot.w));
      return on && { ids: on.things.map((t) => t.id).slice(0, 400), place };
    },
    seen: inSight,
    ready: () => !!api && seen !== undefined,
    async idle() {
      while (api && !gone && busy(api.getAppState())) await new Promise((r) => setTimeout(r, 60));
    },
    leave: () => void (gone = true),
    put(add: readonly TeachersMark[], away: readonly string[]) {
      commit([...api!.getSceneElements().filter((e) => !away.includes(e.id)), ...restored(add)]);
    },
    teachers(what: "hide" | "show" | "remove") {
      api?.updateScene({
        elements: all().map((e) => {
          const next = e.isDeleted || !isTeachers(e) ? undefined : what === "remove" ? { isDeleted: true } : hide(e as unknown as Mark, what === "hide");
          return next ? newElementWith(e, next as object) : e;
        }),
        appState: { selectedElementIds: {}, selectedGroupIds: {} },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
    },
    look(ids: readonly string[], go: boolean, asked = false) {
      const of = api!.getSceneElements().filter((e) => ids.includes(e.id));
      const box = around(of.map((e) => thingOf(e as unknown as Mark)));
      if (!box) return;
      const view = inSight();
      const visible = holds(view, box, 4);
      if (visible && !go) return;
      const move = () => {
        offered = undefined;
        glide(of, box, go && of.length < scene().length);
      };
      if (asked || !handsOn()) return move();
      if (visible) return;
      const [dx, dy] = [box.x + box.w / 2 - view.x - view.w / 2, box.y + box.h / 2 - view.y - view.h / 2];
      offered = box;
      setOffer({ key: key(), to: Math.abs(dx) * view.h > Math.abs(dy) * view.w ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up", go: move });
    },
    connect(next: ExcalidrawImperativeAPI) {
      api = next;
    },
    covered: cover,
    change(elements: readonly ExcalidrawElement[], state: AppState) {
      if (!busy(state)) {
        const next = optionsOf(state);
        if (options !== undefined && next !== options) keepOptions(next);
        options = next;
      }
      if (offered && holds(inSight(), offered, 4)) {
        offered = undefined;
        setOffer();
      }
      const now = signature(elements);
      if (now !== seen) {
        const something = elements.some((e) => !blank(e));
        // The first call only reports what was loaded.
        if (seen === undefined) {
          know();
          if (something) api?.scrollToContent(undefined, { fitToContent: true });
          setTimeout(replay);
        } else dirty = true;
        const theirsNow = signature(elements.filter((e) => !isTeachers(e)));
        const byThem = dirty && theirsNow !== own;
        theirs ||= byThem;
        own = theirsNow;
        seen = now;
        if (elements.some((e) => !e.isDeleted)) {
          onHint("");
          after = START;
        } else onHint(after);
        if (byThem) {
          setMarked(key(), something);
          begun ||= Date.now();
          stillWriting(key());
        }
        clearTimeout(due);
        due = 0;
      }
      if (begun && !busy(state)) tell();
      if (dirty && !busy(state) && !due) due = window.setTimeout(draw, SETTLE_MS);
    },
    flush: draw,
    moved: () => api?.refresh(),
    clear(sent = true) {
      turn++;
      clearTimeout(due);
      due = 0;
      after = (sent ? "Sent. " : "") + "Undo brings it back.";
      api?.updateScene({
        elements: api.getSceneElementsIncludingDeleted().map((e) => (e.isDeleted ? e : newElementWith(e, { isDeleted: true }))),
        appState: { selectedElementIds: {}, selectedGroupIds: {} },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      api?.setActiveTool({ type: "freedraw" });
    },
    show(next?: PadDraft) {
      turn++;
      clearTimeout(due);
      due = 0;
      api?.updateScene({ elements: restored(next?.scene ?? []), captureUpdate: CaptureUpdateAction.NEVER });
      api?.history.clear();
      if (seen !== undefined) {
        // Whether it goes with the next message is for whoever put it here to say.
        dirty = theirs = false;
        after = START;
        remember();
        showsAnother(key(), "board", { scene: scene() });
        onHint(next ? "" : after);
      }
      if (next) api?.scrollToContent(undefined, { fitToContent: true });
    },
  };
}
