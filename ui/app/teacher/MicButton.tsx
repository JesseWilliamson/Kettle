// The mic toggle for thinking aloud, and the status line that goes with it:
// live words, the one-time privacy note and errors. Both render nothing where
// the browser has no speech recognition.
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { Tooltip } from "radix-ui";
import { Mic, TriangleAlert, X } from "lucide-react";
import { isMicShortcut, micShortcut, useDictation, type Dictation, type DictationOptions } from "./dictation";
import "./mic-button.css";

export type MicButtonProps = {
  dictation: Dictation;
  disabled?: boolean;
  /** Where Ctrl/Cmd+Shift+M (toggle) and Escape (stop) work: by default the
   *  closest [data-mic-scope] ancestor, else the enclosing form (the composer,
   *  a question card), else the parent element. */
  scope?: RefObject<HTMLElement | null>;
  className?: string;
};

export function MicButton({ dictation, disabled, scope, className }: MicButtonProps) {
  const button = useRef<HTMLButtonElement>(null);
  const latest = useRef(dictation);
  useLayoutEffect(() => {
    latest.current = dictation;
  });

  const { supported, listening } = dictation;
  useEffect(() => {
    const own = button.current;
    const area =
      scope?.current ?? own?.closest<HTMLElement>("[data-mic-scope]") ?? own?.closest("form") ?? own?.parentElement;
    if (!own || !area) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || own.matches(":disabled")) return;
      if (isMicShortcut(e)) {
        e.preventDefault();
        latest.current.toggle();
      } else if (e.key === "Escape" && latest.current.listening) {
        // The innermost thing goes first: this Escape stops dictation, not
        // also a reply that the composer would stop on Escape.
        e.preventDefault();
        e.stopPropagation();
        latest.current.stop();
      }
    };
    area.addEventListener("keydown", onKey);
    return () => area.removeEventListener("keydown", onKey);
  }, [scope, supported]);

  useEffect(() => {
    if (disabled) latest.current.stop();
  }, [disabled]);

  if (!supported) return null;
  return (
    <Tooltip.Provider delayDuration={350}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <button
            ref={button}
            type="button"
            className={"mic-button" + (className ? " " + className : "")}
            aria-label="Dictate"
            aria-pressed={listening}
            aria-keyshortcuts={micShortcut.aria}
            disabled={disabled}
            onClick={dictation.toggle}
          >
            <Mic aria-hidden="true" />
            <span className="mic-dot" aria-hidden="true" />
          </button>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content className="tip mic-tip" side="top" sideOffset={6}>
            {listening ? "Stop dictating" : "Dictate"}
            <kbd>{micShortcut.label}</kbd>
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}

// The latest words matter most while talking; older ones are already in the box.
const tail = (text: string) => (text.length > 160 ? "…" + text.slice(-160).trimStart() : text);

export function DictationStatus({ dictation, className }: { dictation: Dictation; className?: string }) {
  if (!dictation.supported) return null;
  const { listening, interim, error, notice } = dictation;
  return (
    <div className={"mic-status" + (className ? " " + className : "")}>
      {notice && (
        <p className="mic-notice">
          <span>Your browser's speech service turns your voice into text. Chrome sends the audio to Google.</span>
          <button type="button" onClick={dictation.dismissNotice}>
            Got it
          </button>
        </p>
      )}
      {error ? (
        <p className="mic-error" role="alert">
          <TriangleAlert aria-hidden="true" />
          <span>{error.message}</span>
          <button type="button" aria-label="Dismiss" onClick={dictation.dismissError}>
            <X aria-hidden="true" />
          </button>
        </p>
      ) : listening || interim ? (
        <p className="mic-live">{interim ? tail(interim) : "Listening…"}</p>
      ) : null}
    </div>
  );
}

/** The mic with its status beside it, for an action row such as the
 *  composer's: `extra={<Dictate onText={…} />}`. On narrow screens the
 *  status takes a line of its own above the row while it shows. */
export function Dictate({ disabled, className, ...options }: DictationOptions & { disabled?: boolean; className?: string }) {
  const dictation = useDictation(options);
  if (!dictation.supported) return null;
  const { notice, error, listening, interim } = dictation;
  return (
    <span
      className={"mic-group" + (className ? " " + className : "")}
      data-status={notice || !!error || listening || !!interim || undefined}
    >
      <DictationStatus dictation={dictation} />
      <MicButton dictation={dictation} disabled={disabled} />
    </span>
  );
}
