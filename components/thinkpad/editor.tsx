"use client";
// The drawing surface: Excalidraw with the parts that belong on a scratchpad.
// Load it with next/dynamic and ssr: false, never directly: Excalidraw needs a
// browser and is larger than the rest of the app together.
import "@/lib/thinkpad/asset-path";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CaptureUpdateAction, Excalidraw } from "@excalidraw/excalidraw";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import "@excalidraw/excalidraw/index.css";
import { setDraft, setLive, setMarked, type PadDraft } from "@/lib/thinkpad/pads";
import { render } from "@/lib/thinkpad/render";
import { Moments, type Mark } from "@/lib/thinkpad/snapshots";
import "./editor.css";

const SETTLE_MS = 250;
const PAUSE_MS = 2500;
const RENDER_MS = 700;

/** Shortcuts for features that are hidden here. */
const blocked = (e: KeyboardEvent) => {
  const key = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) return ["s", "o", "p", "k", "e", "/"].includes(key);
  if (e.altKey) return ["r", "z", "/", "s"].includes(key);
  return ["?", "0", "9", "f", "k", "i"].includes(key);
};
const typing = (target: EventTarget | null) =>
  target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement;
const busy = (s: AppState) => s.cursorButton === "down" || !!s.editingTextElement || !!s.multiElement;

export type EditorProps = { padKey: string; draft?: PadDraft; theme: "light" | "dark" };

export default function Editor({ padKey, draft, theme }: EditorProps) {
  const root = useRef<HTMLDivElement>(null);
  const [empty, setEmpty] = useState(!draft?.saved.scene.length);
  const first = useRef(draft);
  const key = useRef(padKey);
  key.current = padKey;
  const pad = useRef<ReturnType<typeof keeper> | null>(null);
  pad.current ??= keeper(first.current, () => key.current, setEmpty);

  useEffect(() => {
    const keep = pad.current!;
    setLive({
      key: padKey,
      show: keep.show,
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
  // A layout effect, so it ends while Excalidraw still has its drawing.
  useLayoutEffect(() => {
    const leave = () => pad.current?.settle();
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      void pad.current?.flush();
    };
  }, []);
  useEffect(() => {
    const el = root.current!;
    const onKey = (e: KeyboardEvent) => {
      if (!typing(e.target) && blocked(e)) e.stopPropagation();
    };
    el.addEventListener("keydown", onKey, true);
    return () => el.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <div className="pad-editor" ref={root}>
      <Excalidraw
        excalidrawAPI={(api) => pad.current!.connect(api)}
        initialData={{
          elements: (first.current?.saved.scene ?? []) as unknown as ExcalidrawElement[],
          appState: {
            activeTool: { type: "freedraw", customType: null, locked: false, lastActiveTool: null },
            currentItemStrokeWidth: 1,
            currentItemRoughness: 0,
            viewBackgroundColor: "#ffffff",
          },
          scrollToContent: !!first.current,
        }}
        onChange={(elements, state) => pad.current!.change(elements, state)}
        theme={theme}
        langCode="en"
        name="Thinkpad"
        autoFocus
        aiEnabled={false}
        handleKeyboardGlobally={false}
        validateEmbeddable={false}
        onLinkOpen={(_element, event) => event.preventDefault()}
        UIOptions={{
          canvasActions: {
            changeViewBackgroundColor: false,
            clearCanvas: false,
            export: false,
            loadScene: false,
            saveToActiveFile: false,
            saveAsImage: false,
            toggleTheme: false,
          },
          tools: { image: false },
        }}
      />
      {empty && (
        <p className="pad-empty" aria-hidden="true">
          Write, sketch or work it out here
        </p>
      )}
    </div>
  );
}

/** Follows the canvas and keeps the draft in pads.ts current. */
function keeper(draft: PadDraft | undefined, key: () => string, onEmpty: (empty: boolean) => void) {
  let api: ExcalidrawImperativeAPI | undefined;
  let moments = new Moments(draft?.saved);
  let copies = new Map<string, { version: number; mark: Mark }>();
  let seen = "";
  let dirty = false;
  let work = draft?.work;
  let rendering: Promise<void> = Promise.resolve();
  let settling = 0;
  let pausing = 0;
  let due = 0;

  // Excalidraw changes elements in place, so moments keep copies of their own,
  // shared by every moment in which the element is the same.
  const copy = (elements: readonly ExcalidrawElement[]): Mark[] => {
    const next = new Map<string, { version: number; mark: Mark }>();
    const scene = elements
      .filter((e) => !e.isDeleted && !(e.type === "text" && !e.text.trim()))
      .map((e) => {
        const known = copies.get(e.id);
        const entry = known?.version === e.version ? known : { version: e.version, mark: { ...e } as unknown as Mark };
        next.set(e.id, entry);
        return entry.mark;
      });
    copies = next;
    return scene;
  };
  const store = () => {
    const saved = moments.save();
    setDraft(key(), saved.scene.length && work ? { saved, work } : undefined);
  };
  function settle() {
    clearTimeout(settling);
    settling = 0;
    if (!api || !dirty) return;
    dirty = false;
    moments.settle(copy(api.getSceneElements()), Date.now());
  }
  function draw() {
    clearTimeout(due);
    due = 0;
    const states = moments.choose();
    const of = moments;
    rendering = rendering
      .then(() => render(states))
      .then(
        (next) => {
          if (of !== moments) return;
          work = next;
          store();
        },
        (e) => console.error("thinkpad", e),
      );
    return rendering;
  }
  return {
    connect(next: ExcalidrawImperativeAPI) {
      api = next;
    },
    change(elements: readonly ExcalidrawElement[], state: AppState) {
      const now = elements.reduce((n, e) => n + (e.isDeleted ? 0 : e.version + 1), 0) + ":" + elements.length;
      if (now !== seen) {
        // The first call only reports what was loaded.
        dirty ||= seen !== "" || elements.length !== (draft?.saved.scene.length ?? 0);
        seen = now;
        onEmpty(!elements.some((e) => !e.isDeleted));
        setMarked(key(), elements.some((e) => !e.isDeleted && !(e.type === "text" && !e.text.trim())));
        clearTimeout(settling);
        settling = 0;
      }
      if (!dirty || busy(state) || settling) return;
      settling = window.setTimeout(() => {
        settle();
        clearTimeout(pausing);
        pausing = window.setTimeout(() => {
          moments.pause();
          void draw();
        }, PAUSE_MS);
        clearTimeout(due);
        due = window.setTimeout(draw, RENDER_MS);
      }, SETTLE_MS);
    },
    settle,
    async flush() {
      clearTimeout(pausing);
      settle();
      await draw();
    },
    show(next?: PadDraft) {
      clearTimeout(settling);
      clearTimeout(pausing);
      clearTimeout(due);
      settling = 0;
      moments = new Moments(next?.saved);
      work = next?.work;
      copies = new Map();
      dirty = false;
      api?.updateScene({
        elements: (next?.saved.scene ?? []) as unknown as ExcalidrawElement[],
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      api?.history.clear();
      if (next) api?.scrollToContent(undefined, { fitToContent: true });
    },
  };
}
