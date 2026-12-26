"use client";
// The drawing surface: the engine in vendor/excalidraw with this app's own
// controls. Load it with next/dynamic and ssr: false, never directly: it needs
// a browser and is large.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { App, CaptureUpdateAction, newElementWith, type AppState, type ExcalidrawElement, type ExcalidrawImperativeAPI } from "@excalidraw/excalidraw";
import { setDraft, setLive, setMarked, type Mark, type PadDraft } from "@/lib/draw/pads";
import { render, restored } from "@/lib/draw/render";
import { covered, layout } from "@/lib/draw/layout";
import { keepOptions, optionsOf, panelShown, readOptions } from "@/lib/draw/options";
import { Tools, type Asked } from "./tools";
import "./editor.css";

/** Long enough that a word isn't drawn letter by letter. */
const SETTLE_MS = 700;

const typing = (target: EventTarget | null) => target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement;
const busy = (s: AppState) => s.cursorButton === "down" || !!s.editingTextElement || !!s.multiElement;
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
    };
  }, []);

  return (
    <div className="size-full" ref={root}>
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
  let dirty = false;
  let due = 0;
  /** Counts drawings put here from outside: a picture of the one before is out of date. */
  let turn = 0;
  let rendering: Promise<void> = Promise.resolve();
  let after = START;
  let options: string | undefined;

  function draw() {
    clearTimeout(due);
    due = 0;
    if (!api || !dirty) return rendering;
    dirty = false;
    const mine = turn;
    // Copies, as the engine changes its elements in place.
    const scene = api.getSceneElements().filter((e) => !blank(e)).map((e) => ({ ...e })) as unknown as Mark[];
    rendering = rendering
      .then(() => render(scene))
      .then(
        (next) => void (mine === turn && setDraft(key(), next)),
        (e) => console.error("drawing", e),
      );
    return rendering;
  }
  return {
    connect(next: ExcalidrawImperativeAPI) {
      api = next;
    },
    covered() {
      const { width, height } = api!.getAppState();
      return covered(layout({ width, height, touch: matchMedia("(pointer: coarse)").matches }), panelShown());
    },
    change(elements: readonly ExcalidrawElement[], state: AppState) {
      if (!busy(state)) {
        const next = optionsOf(state);
        if (options !== undefined && next !== options) keepOptions(next);
        options = next;
      }
      const now = elements.map((e) => e.id + e.version + e.isDeleted).join();
      if (now !== seen) {
        const something = elements.some((e) => !blank(e));
        // The first call only reports what was loaded.
        if (seen === undefined) {
          if (something) api?.scrollToContent(undefined, { fitToContent: true });
        } else dirty = true;
        seen = now;
        if (elements.some((e) => !e.isDeleted)) {
          onHint("");
          after = START;
        } else onHint(after);
        setMarked(key(), something);
        clearTimeout(due);
        due = 0;
      }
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
      if (next) api?.scrollToContent(undefined, { fitToContent: true });
    },
  };
}
