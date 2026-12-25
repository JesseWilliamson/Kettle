// Recording as a mode of a text box, shared by the chat composer and the
// question card. While it's on, <VoiceWords> stands in for the text area and
// <VoiceControls> for the row of tools; <VoiceNote> has a place of its own
// beside the box for the privacy note, errors and Undo.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { flushSync } from "react-dom";
import { Tooltip } from "radix-ui";
import { Check, Mic, ShieldCheck, TriangleAlert, Undo2, X } from "lucide-react";
import { isMicShortcut, micShortcut, type Dictation } from "./dictation";
import { Waveform } from "./Waveform";
import "./voice.css";

const coarse = () => matchMedia("(pointer: coarse)").matches;

/**
 * Keyboard and focus for a box with a mic. In `scope`, Ctrl/⌘+Shift+M starts
 * and finishes and Escape cancels; both also work with nothing focused while
 * recording. When a recording ends, focus goes back to the text, or on touch
 * to the mic, so the keyboard doesn't jump up. The returned function does the
 * same after a control that had the focus goes away.
 */
export function useVoiceBox(
  dictation: Dictation,
  scope: RefObject<HTMLElement | null>,
  box: RefObject<HTMLTextAreaElement | null>,
  disabled = false,
): () => void {
  const latest = useRef(dictation);
  useLayoutEffect(() => {
    latest.current = dictation;
  });
  const { supported, active } = dictation;
  useEffect(() => {
    if (!supported || disabled) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      const { active, toggle, cancel } = latest.current;
      const target = e.target as Node | null;
      if (!scope.current?.contains(target) && !(active && target === document.body)) return;
      if (isMicShortcut(e)) toggle();
      else if (e.key === "Escape" && active) cancel();
      else return;
      // This Escape is spent: it mustn't also stop a reply.
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [supported, disabled, scope]);
  useEffect(() => {
    if (disabled) latest.current.release();
  }, [disabled]);

  // Only picks up focus that went missing with the control that had it.
  const refocus = useCallback(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    const words = scope.current?.querySelector<HTMLElement>(".voice-words");
    if (words) words.focus({ preventScroll: true });
    else if (coarse()) scope.current?.querySelector<HTMLElement>(".voice-start")?.focus();
    else box.current?.focus();
  }, [scope, box]);
  const before = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (active) {
      before.current = box.current?.value ?? "";
      return;
    }
    if (before.current === null) return;
    const changed = box.current?.value !== before.current;
    before.current = null;
    const el = box.current;
    if (changed && el) {
      el.setSelectionRange(el.value.length, el.value.length);
      el.scrollTop = el.scrollHeight;
    }
    refocus();
  }, [active, refocus]);
  return refocus;
}

/** Starts a recording: a round mic, or with `label` a full button. */
export function MicButton({ dictation, disabled, label }: { dictation: Dictation; disabled?: boolean; label?: string }) {
  if (!dictation.supported) return null;
  const button = (
    <button
      type="button"
      className={"voice-start " + (label ? "voice-aloud" : "voice-mic")}
      aria-label={label ? undefined : "Think aloud"}
      aria-keyshortcuts={micShortcut.aria}
      disabled={disabled}
      onClick={dictation.start}
    >
      <Mic aria-hidden="true" />
      {label}
    </button>
  );
  return (
    <Tooltip.Provider delayDuration={350}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>{button}</Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content className="tip voice-tip" side="top" sideOffset={6}>
            {!label && "Think aloud"}
            <kbd>{micShortcut.label}</kbd>
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}

function prompt({ phase, unheard }: Dictation, slow: boolean, text: string) {
  if (phase === "starting") return slow ? "Allow the microphone if your browser asks." : "Starting…";
  if (text.trim()) return "Listening…";
  if (unheard) return "No words yet. Take your time, or check that the right microphone is on.";
  return "Listening. Take your time.";
}

/**
 * The words as they're recognised, after the text already in the box. Settled
 * words look like typed text and the unsettled tail is dimmer. It keeps the
 * newest words in view unless you scroll up to reread.
 */
export function VoiceWords({
  dictation,
  text,
  className,
  onEnter,
}: {
  dictation: Dictation;
  /** What was in the box before. */
  text: string;
  className?: string;
  onEnter?: () => void;
}) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [slow, setSlow] = useState(false);
  const { phase, settled, latest, interim, words } = dictation;
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  useEffect(() => {
    if (phase !== "starting") return;
    const t = setTimeout(() => setSlow(true), 900);
    return () => clearTimeout(t);
  }, [phase]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (pinned.current) el.scrollTop = el.scrollHeight;
    el.toggleAttribute("data-scrolled", el.scrollTop > 2);
  }, [text, words]);
  const gap = (s: string) => (s && !/\s$/.test(s) ? s + " " : s);
  return (
    <div
      ref={ref}
      className={"voice-words" + (className ? " " + className : "")}
      role="group"
      tabIndex={0}
      aria-label="Your words so far"
      aria-describedby={id}
      onScroll={(e) => {
        const el = e.currentTarget;
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        el.toggleAttribute("data-scrolled", el.scrollTop > 2);
      }}
      onKeyDown={(e: KeyboardEvent) => {
        if (!onEnter || e.key !== "Enter" || e.shiftKey || e.altKey) return;
        e.preventDefault();
        onEnter();
      }}
    >
      <span className="fa-sr" id={id}>
        Recording. Enter sends, {micShortcut.spoken} finishes, Escape cancels.
      </span>
      {gap(text)}
      {gap(settled)}
      {latest && (
        <span className="voice-latest" key={settled.length}>
          {gap(latest)}
        </span>
      )}
      {interim ? (
        <span className="voice-interim">{interim}</span>
      ) : (
        !words && <span className="voice-prompt">{prompt(dictation, slow, text)}</span>
      )}
    </div>
  );
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
};
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!since) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [since]);
  return (
    <span className="voice-time" role="timer" aria-label="Recording time">
      {clock(since ? now - since : 0)}
    </span>
  );
}

/** Cancel, the waveform, the time and Done, for a `.voice-row`. */
export function VoiceControls({ dictation }: { dictation: Dictation }) {
  const { phase, quiet, since } = dictation;
  const finishing = phase === "finishing";
  return (
    <>
      <button type="button" className="voice-btn voice-cancel" aria-label="Cancel recording" title="Cancel (Esc)" onClick={dictation.cancel}>
        <X aria-hidden="true" />
        <span>Cancel</span>
      </button>
      <span className="voice-sound" data-quiet={quiet || finishing || undefined}>
        <Waveform dictation={dictation} />
        {(quiet || finishing) && <span className="voice-quiet">{finishing ? "Finishing…" : "Still listening"}</span>}
      </span>
      <Elapsed since={since} />
      <button
        type="button"
        className="voice-btn voice-done"
        aria-label="Done recording"
        aria-disabled={finishing || undefined}
        title={"Done (" + micShortcut.label + ")"}
        onClick={dictation.done}
      >
        <Check aria-hidden="true" />
        <span>Done</span>
      </button>
    </>
  );
}

/** A note that would appear off screen, say under a long answer, scrolls in. */
const show = (el: HTMLElement | null) => {
  // After the box has taken its new height.
  if (el) requestAnimationFrame(() => el.scrollIntoView({ block: "nearest" }));
};

/** What the recording has to say beside the box: an error, Undo after a
 *  cancel, or the one-time privacy note. */
export function VoiceNote({ dictation, refocus }: { dictation: Dictation; refocus: () => void }) {
  const dismiss = () => {
    flushSync(dictation.dismiss);
    refocus();
  };
  const { error, discarded, notice, active, outcome, quiet, phase } = dictation;
  if (!dictation.supported) return null;
  return (
    <>
      {error ? (
        <div ref={show} className="voice-note" data-tone="error" role="alert">
          <TriangleAlert aria-hidden="true" />
          <p>{error.message}</p>
          <span className="voice-note-actions">
            {error.retry && (
              <button type="button" onClick={dictation.start}>
                {error.kept ? "Keep going" : "Try again"}
              </button>
            )}
            <button type="button" className="voice-note-close" aria-label="Dismiss" onClick={dismiss}>
              <X aria-hidden="true" />
            </button>
          </span>
        </div>
      ) : discarded ? (
        <div ref={show} className="voice-note" data-tone="undo">
          <p>Recording discarded.</p>
          <button
            type="button"
            onClick={() => {
              flushSync(dictation.undo);
              refocus();
            }}
          >
            <Undo2 aria-hidden="true" /> Undo
          </button>
        </div>
      ) : notice ? (
        <div ref={show} className="voice-note" data-tone="notice" role="note">
          <ShieldCheck aria-hidden="true" />
          <p>
            Your browser turns your speech into text. Chrome sends the audio to Google to do it. Fillament only gets the
            words.
          </p>
          <button type="button" onClick={dismiss}>
            Got it
          </button>
        </div>
      ) : null}
      {/* Milestones only: reading out every word would talk over the speaker. */}
      <span className="fa-sr" aria-live="polite">
        {phase === "recording"
          ? quiet
            ? "Still listening."
            : ""
          : active
            ? ""
            : outcome === "added"
              ? "Recording finished. Your words are in the box."
              : outcome === "discarded"
                ? "Recording discarded."
                : ""}
      </span>
    </>
  );
}
