"use client";

// The thinkpad beside the chat: the button that opens it, the draft as it sits
// in the message box or on the question card, and the surface itself. The box
// or card that owns a draft renders <Thinkpad>; the surface appears in
// <PadLayout>, beside the messages where there is room and over them where not.
import dynamic from "next/dynamic";
import {
  Component,
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ChevronDown, PenLine, RotateCw, Trash2, X } from "lucide-react";
import { cn } from "cn";
import { Spinner } from "@/components/spinner";
import { dismiss, toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { VoiceButton, VoiceDot } from "@/components/voice/voice-button";
import { useVoice, voice } from "@/lib/voice";
import { resolvedTheme, useAppearance } from "@/lib/appearance";
import { closePad, discardDraft, openPad, shotsToSend, useOpenPad, usePad, useSteps } from "@/lib/thinkpad/pads";
import { describe, GoingOut, StepsSwitch } from "./drawing";

/** The chat needs about 340 px and the canvas 460 to be worth having side by side. */
const SIDE_BY_SIDE = 820;
const Place = createContext<{ slot: HTMLElement | null; side: boolean }>({ slot: null, side: true });

/** Goes around the messages and the message box. */
export function PadLayout({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [side, setSide] = useState(true);
  const open = useOpenPad() !== undefined;
  useLayoutEffect(() => {
    const el = root.current!;
    const measure = () => setSide(el.clientWidth >= SIDE_BY_SIDE);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return (
    <div className="relative isolate flex min-h-0 flex-1" ref={root}>
      <Place.Provider value={{ slot, side }}>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col" inert={open && !side}>
          {children}
        </div>
      </Place.Provider>
      <div className="contents" ref={setSlot} />
    </div>
  );
}

export function ThinkpadButton({
  padKey,
  className,
  labelClassName,
  disabled,
}: {
  padKey: string;
  className?: string;
  labelClassName?: string;
  disabled?: boolean;
}) {
  const open = useOpenPad() === padKey;
  return (
    <button
      type="button"
      className={cn(
        "inline-flex flex-none items-center rounded-full border transition-[background-color,color] duration-120 disabled:opacity-50",
        className,
      )}
      aria-label="Thinkpad"
      aria-expanded={open}
      disabled={disabled}
      title="Draw or write by hand"
      onClick={() => (open ? closePad() : openPad(padKey))}
    >
      <PenLine aria-hidden="true" className="size-4" />
      <span className={labelClassName}>Thinkpad</span>
    </button>
  );
}

async function discard(padKey: string) {
  const undo = await discardDraft(padKey);
  const run = () => {
    dismiss(id);
    undo();
  };
  const id = toast("Drawing discarded.", { action: { label: "Undo", run } });
}

/** The draft where it will be sent from: its pictures, Edit and Remove. */
export function DraftDrawing({ padKey, className }: { padKey: string; className?: string }) {
  const { draft } = usePad(padKey);
  const steps = useSteps();
  const open = useOpenPad() === padKey;
  if (!draft) return null;
  return (
    <div
      className={cn(
        "flex cursor-default flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl border p-1.5 pr-1",
        className,
      )}
      role="group"
      aria-label="Your drawing"
    >
      <GoingOut work={draft.work} />
      <span className="min-w-0 flex-[1_1_56px] text-[13px] leading-[1.35] text-muted-foreground">
        {describe(shotsToSend(draft.work, steps).length)}
      </span>
      <span className="ml-auto flex items-center">
        {!open && (
          <Button
            type="button"
            variant="link"
            className="px-2.5 font-semibold pointer-coarse:h-11"
            onClick={() => openPad(padKey)}
          >
            Edit
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="pointer-coarse:size-11"
          aria-label="Remove drawing"
          onClick={() => void discard(padKey)}
        >
          <X />
        </Button>
      </span>
    </div>
  );
}

const wait = "absolute inset-0 flex flex-col items-center justify-center gap-3.5 p-6 text-center text-muted-foreground";
const Loading = () => (
  <div className={wait} role="status">
    <Spinner />
    Opening the thinkpad…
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
let editor: ReturnType<typeof loadEditor> | undefined;

class Fallback extends Component<{ children: ReactNode; failed: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.failed : this.props.children;
  }
}

function VoiceSwitch() {
  const on = useVoice((s) => s.status !== "off");
  return (
    <>
      {on && <VoiceDot className="mr-1" />}
      <VoiceButton compact />
    </>
  );
}

type ThinkpadProps = {
  padKey: string;
  /** "answer" on a question card, "message" in the message box. */
  goesWith: "answer" | "message";
  /** The question, shown above the canvas where it covers the chat. */
  question?: ReactNode;
};

/** The surface, while the pad with this key is open. Keep it outside a form:
 *  what is typed on the canvas would reach the form's own keys. */
export function Thinkpad(props: ThinkpadProps) {
  const { slot } = useContext(Place);
  const open = useOpenPad() === props.padKey;
  // Whoever owned the open pad is gone, say because you went to another chat.
  const mine = useRef(open);
  mine.current = open;
  useEffect(() => () => void (mine.current && closePad()), []);
  return open && slot ? createPortal(<Surface {...props} />, slot) : null;
}

function Surface({ padKey, goesWith, question }: ThinkpadProps) {
  const { side } = useContext(Place);
  const { ready, draft } = usePad(padKey);
  const steps = useSteps();
  const theme = resolvedTheme(useAppearance());
  const [tries, setTries] = useState(0);
  const [whole, setWhole] = useState(false);
  const count = draft ? shotsToSend(draft.work, steps).length : 0;
  const Editor = (editor ??= loadEditor());
  return (
    <section
      className={cn(
        "flex min-h-0 min-w-0 flex-col bg-background",
        side
          ? "w-[clamp(460px,58%,1100px)] flex-none animate-in border-l duration-160 fade-in-0"
          : "absolute inset-0 z-40 animate-in border-t pb-[env(safe-area-inset-bottom)] duration-220 ease-app fade-in-0 slide-in-from-bottom-6",
      )}
      aria-label="Thinkpad"
    >
      <header className="flex min-h-[52px] items-center gap-1.5 border-b pr-2.5 pl-4 max-sm:pl-3">
        <h2 className="text-[15px] font-semibold">Thinkpad</h2>
        <Button
          variant="ghost"
          size="icon"
          className="pointer-coarse:size-11"
          aria-label="Discard drawing"
          title="Discard drawing"
          disabled={!draft}
          onClick={() => void discard(padKey)}
        >
          <Trash2 className={cn(!draft && "opacity-40")} />
        </Button>
        <i className="flex-1" />
        {/* The chat's own switch is under here. */}
        {!side && voice.supported && <VoiceSwitch />}
        <Button className="pointer-coarse:h-11" onClick={closePad}>
          Done
        </Button>
      </header>
      {!side && question && (
        <div className="flex items-start gap-1 border-b bg-raised py-2 pr-2 pl-4 max-sm:pl-3">
          <div
            className={cn("min-w-0 flex-1", whole ? "max-h-[34dvh] overflow-y-auto" : "max-h-[3.1em] overflow-hidden")}
          >
            {question}
          </div>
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
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        <Fallback
          key={tries}
          failed={
            <div className={wait} role="alert">
              <p className="max-w-[34ch] text-sm leading-normal">
                <strong className="block font-semibold text-foreground">The thinkpad didn’t load.</strong> Check your
                connection. Anything you drew before is safe.
              </p>
              <Button
                variant="outline"
                onClick={() => {
                  // Some browsers remember that a script failed until the page reloads.
                  if (tries) return location.reload();
                  editor = undefined;
                  setTries(tries + 1);
                }}
              >
                <RotateCw /> {tries ? "Reload the page" : "Try again"}
              </Button>
            </div>
          }
        >
          {ready ? <Editor padKey={padKey} draft={draft} theme={theme} /> : <Loading />}
        </Fallback>
      </div>
      <footer className="flex min-h-[60px] flex-wrap items-center gap-x-3 gap-y-2 border-t px-4 py-2 text-[13px] leading-[1.4] text-muted-foreground max-sm:px-3 max-sm:gap-y-0">
        {draft && <GoingOut work={draft.work} />}
        <p className="min-w-0 flex-[1_1_150px]">
          {draft ? (
            <>
              <strong className="font-[550] text-foreground">{describe(count)}</strong> {count > 1 ? "go" : "goes"} with
              your {goesWith}.
            </>
          ) : (
            <>
              Your drawing goes with your {goesWith}
              {steps ? ", with a few pictures of your work in progress." : "."}
            </>
          )}
        </p>
        <span className="text-foreground">
          <StepsSwitch />
        </span>
      </footer>
    </section>
  );
}
