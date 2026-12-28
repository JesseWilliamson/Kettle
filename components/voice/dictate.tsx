"use client";

import { useEffect, useRef } from "react";
import { Check, Mic, X } from "lucide-react";
import { cn } from "cn";
import { Spinner } from "@/components/spinner";
import { type Box, useVoice, voice, voiceShortcut } from "@/lib/voice";
import { Waveform } from "./waveform";

const onTouch = () => matchMedia("(pointer: coarse)").matches;
export const quietButton =
  "grid size-9 flex-none place-items-center rounded-full text-muted-foreground transition-[background-color,color] duration-120 hover:not-disabled:bg-accent hover:not-disabled:text-foreground disabled:opacity-50 max-sm:size-[38px] pointer-coarse:size-11";

/** Offers a text box to dictation. The box may change with every render. */
export function useBox(box: Box) {
  const latest = useRef(box);
  latest.current = box;
  useEffect(
    () =>
      voice.register({
        id: box.id,
        main: box.main,
        root: () => latest.current.root(),
        enabled: () => latest.current.enabled(),
        chat: () => latest.current.chat?.(),
        taught: () => latest.current.taught?.() ?? [],
        put: (text, said) => latest.current.put(text, said),
      }),
    [box.id, box.main],
  );
}
/** How far dictation into a box is, or undefined. */
export const useDictating = (id: string) => useVoice((s) => (s.dictating?.box === id ? s.dictating.phase : undefined));

export function MicButton({ box, disabled, focus }: { box: Box; disabled?: boolean; focus: () => HTMLElement | null }) {
  const other = useVoice((s) => !!s.dictating || !!s.talking);
  if (!voice.canDictate) return null;
  return (
    <button
      type="button"
      className={quietButton}
      disabled={disabled || other}
      aria-label="Dictate"
      aria-keyshortcuts={voiceShortcut.aria}
      title={"Dictate (" + voiceShortcut.label + ")"}
      onClick={() => {
        voice.dictate(box);
        // The button goes away: carry on in the box, but bring up no keyboard.
        if (!onTouch()) focus()?.focus();
      }}
    >
      <Mic className="size-[18px]" aria-hidden="true" />
    </button>
  );
}

/** What takes the row's place while it records: the sound, and two ways out. */
export function Recording({ id, className }: { id: string; className?: string }) {
  const phase = useDictating(id);
  const finish = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (onTouch()) finish.current?.focus({ preventScroll: true });
  }, []);
  const writing = phase === "writing";
  const words = useVoice((s) => s.dictating?.words ?? "");
  return (
    <div role="group" aria-label="Dictation" className={cn("flex min-w-0 flex-1 items-center gap-1", className)}>
      <div className="relative flex h-9 min-w-0 flex-1 items-center px-2 text-[13px] text-muted-foreground">
        {words && <LatestWords text={words} />}
        {phase === "listening" ? <Waveform /> : <span className="ml-auto truncate">{writing ? "Writing it down…" : "Starting…"}</span>}
      </div>
      <button type="button" className={quietButton} aria-label="Cancel dictation" title="Cancel (Esc)" onClick={voice.cancel}>
        <X className="size-[18px]" aria-hidden="true" />
      </button>
      <button
        ref={finish}
        type="button"
        className={cn(quietButton, "bg-primary text-primary-foreground hover:not-disabled:bg-[color-mix(in_srgb,var(--primary)_85%,var(--background))] hover:not-disabled:text-primary-foreground aria-disabled:bg-input aria-disabled:text-faint")}
        aria-label="Finish dictation"
        aria-disabled={writing || undefined}
        title="Finish (Enter)"
        onClick={voice.finish}
      >
        {writing ? <Spinner /> : <Check className="size-[18px] [stroke-width:2.4]" aria-hidden="true" />}
      </button>
    </div>
  );
}

/** The last words heard, over the older sound: one line, so nothing moves. They
    may still change, so they only go into the box at the end. */
const LatestWords = ({ text }: { text: string }) => (
  <span className="pointer-events-none absolute inset-y-0 left-2 z-1 flex max-w-[62%] items-center justify-end overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_14px)]" aria-hidden="true">
    <span className="bg-(--words-behind,var(--card)) pr-2 pl-3.5 whitespace-nowrap">{text.slice(-90)}</span>
  </span>
);

/** Enter and Escape in the box being dictated into. True when it took the key. */
export function dictationKey(e: { key: string; shiftKey: boolean; nativeEvent: { isComposing?: boolean }; preventDefault: () => void }) {
  if (e.nativeEvent.isComposing || (e.key !== "Escape" && (e.key !== "Enter" || e.shiftKey))) return false;
  e.preventDefault();
  if (e.key === "Escape") voice.cancel();
  else voice.finish();
  return true;
}
