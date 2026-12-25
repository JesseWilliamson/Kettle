"use client";
// The thinkpad beside the chat: the button that opens it, the draft as it sits
// in the message box or on the question card, and the surface itself. The
// message box or card that owns a draft renders <Thinkpad>, so its voice
// recording keeps going while the person draws; the surface appears in
// <PadLayout>, beside the chat where there is room and over it where not.
import {
  Component,
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ChevronDown, PenLine, RotateCw, Trash2, X } from "lucide-react";
import type { EditorProps } from "./Editor.tsx";
import { describe, GoingOut, StepsSwitch } from "./Drawing.tsx";
import { closePad, discardDraft, openPad, shotsToSend, useOpenPad, usePad, useSteps } from "./pads.ts";
import "./thinkpad.css";

/** The chat needs about 340 px and the canvas 460 to be worth having side by side. */
const SIDE_BY_SIDE = 820;
type Mode = "side" | "sheet";
const Place = createContext<{ slot: HTMLElement | null; mode: Mode }>({ slot: null, mode: "side" });

/** Goes around the chat's own column. */
export function PadLayout({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [mode, setMode] = useState<Mode>("side");
  const open = useOpenPad() !== undefined;
  useLayoutEffect(() => {
    const el = root.current!;
    const measure = () => setMode(el.clientWidth >= SIDE_BY_SIDE ? "side" : "sheet");
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <div className="pad-layout" ref={root} data-open={open || undefined} data-mode={mode}>
      <Place.Provider value={{ slot, mode }}>
        <div className="pad-chat" inert={open && mode === "sheet"}>
          {children}
        </div>
      </Place.Provider>
      <div className="pad-slot" ref={setSlot} />
    </div>
  );
}

export function ThinkpadButton({ padKey, className, disabled }: { padKey: string; className?: string; disabled?: boolean }) {
  const open = useOpenPad() === padKey;
  return (
    <button
      type="button"
      className={className ?? "pad-button"}
      aria-expanded={open}
      disabled={disabled}
      title="Draw or write by hand"
      onClick={() => (open ? closePad() : openPad(padKey))}
    >
      <PenLine aria-hidden="true" />
      <span>Thinkpad</span>
    </button>
  );
}

/** The draft where it will be sent from: its pictures, Open and Remove. */
export function DraftDrawing({ padKey, onDiscard }: { padKey: string; onDiscard: (undo: () => void) => void }) {
  const id = useId();
  const { draft } = usePad(padKey);
  const steps = useSteps();
  const open = useOpenPad() === padKey;
  if (!draft) return null;
  return (
    <div className="pad-draft" role="group" aria-label="Your drawing">
      <GoingOut work={draft.work} switchId={id} />
      <span className="pad-draft-text">{describe(shotsToSend(draft.work, steps).length)}</span>
      <span className="pad-draft-actions">
        {!open && (
          <button type="button" className="pad-link" onClick={() => openPad(padKey)}>
            Edit
          </button>
        )}
        <button type="button" className="fa-icon-btn" aria-label="Remove drawing" onClick={async () => onDiscard(await discardDraft(padKey))}>
          <X />
        </button>
      </span>
    </div>
  );
}

class Fallback extends Component<{ children: ReactNode; failed: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.failed : this.props.children;
  }
}

export type ThinkpadProps = {
  padKey: string;
  /**
   * Makes the lazily loaded editor, once per try, since a failed load is
   * remembered: () => dynamic(() => import("./Editor"), { ssr: false, loading: PadLoading })
   */
  editor: () => ComponentType<EditorProps>;
  theme: "light" | "dark";
  /** "answer" on a question card, "message" in the message box. */
  goesWith: "answer" | "message";
  /** The question, shown above the canvas where it covers the chat. */
  question?: ReactNode;
  /** The recording controls of the box this belongs to. */
  voice?: ReactNode;
  /** Reports a discarded drawing, with the way to bring it back. */
  onDiscard: (undo: () => void) => void;
};

export const PadLoading = () => (
  <div className="pad-wait" role="status">
    <span className="fa-spinner" />
    Opening the thinkpad…
  </div>
);

/** The surface, while the pad with this key is open. */
export function Thinkpad(props: ThinkpadProps) {
  const { slot } = useContext(Place);
  const open = useOpenPad() === props.padKey;
  // Whoever owned the open pad is gone, say because you went to another chat.
  const mine = useRef(open);
  mine.current = open;
  useEffect(() => () => void (mine.current && closePad()), []);
  return open && slot ? createPortal(<Surface {...props} />, slot) : null;
}

function Surface({ padKey, editor, theme, goesWith, question, voice, onDiscard }: ThinkpadProps) {
  const id = useId();
  const { mode } = useContext(Place);
  const { ready, draft } = usePad(padKey);
  const steps = useSteps();
  const [tries, setTries] = useState(0);
  const [Editor, setEditor] = useState<ComponentType<EditorProps>>(() => editor());
  const [whole, setWhole] = useState(false);
  const count = draft ? shotsToSend(draft.work, steps).length : 0;
  return (
    <section
      className="pad"
      data-mode={mode}
      aria-label="Thinkpad"
      {...(mode === "sheet" ? { role: "dialog", "aria-modal": true } : {})}
    >
      <header className="pad-head">
        <h2>Thinkpad</h2>
        <button
          type="button"
          className="fa-icon-btn"
          aria-label="Discard drawing"
          title="Discard drawing"
          disabled={!draft}
          onClick={async () => onDiscard(await discardDraft(padKey))}
        >
          <Trash2 />
        </button>
        <div className="pad-voice voice-row">{voice}</div>
        <button type="button" className="fa-btn fa-btn-primary" onClick={closePad}>
          Done
        </button>
      </header>
      {mode === "sheet" && question && (
        <div className="pad-question" data-whole={whole || undefined}>
          <div>{question}</div>
          <button type="button" className="fa-icon-btn" aria-expanded={whole} aria-label={whole ? "Show less of the question" : "Show the whole question"} onClick={() => setWhole(!whole)}>
            <ChevronDown />
          </button>
        </div>
      )}
      <div className="pad-body">
        <Fallback
          key={tries}
          failed={
            <div className="pad-wait" role="alert">
              <p>
                <strong>The thinkpad didn’t load.</strong> Check your connection. Anything you drew before is safe.
              </p>
              <button
                type="button"
                className="fa-btn"
                onClick={() => {
                  // Some browsers remember that a script failed until the page reloads.
                  if (tries) return location.reload();
                  const next = editor();
                  setEditor(() => next);
                  setTries(tries + 1);
                }}
              >
                <RotateCw /> {tries ? "Reload the page" : "Try again"}
              </button>
            </div>
          }
        >
          {ready ? <Editor padKey={padKey} draft={draft} theme={theme} /> : <PadLoading />}
        </Fallback>
      </div>
      <footer className="pad-foot">
        {draft ? (
          <>
            <GoingOut work={draft.work} switchId={id + "steps"} />
            <p>
              <strong>{describe(count)}</strong> <span>{count > 1 ? "go" : "goes"} with your {goesWith}.</span>
            </p>
          </>
        ) : (
          <p>
            Your drawing goes with your {goesWith}
            {steps ? ", with a few pictures of your work in progress." : "."}
          </p>
        )}
        <StepsSwitch id={id + "steps"} />
      </footer>
    </section>
  );
}
