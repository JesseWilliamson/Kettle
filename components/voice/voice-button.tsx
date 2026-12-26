"use client";

import { useEffect } from "react";
import { Mic } from "lucide-react";
import { cn } from "cn";
import { create } from "zustand";
import { useVoice, voice, voiceShortcut } from "@/lib/voice";

/** Turns voice on and off. Red while it's on, so it can't be overlooked. */
export function VoiceButton({ disabled, compact, className }: { disabled?: boolean; compact?: boolean; className?: string }) {
  const on = useVoice((s) => s.status !== "off");
  return (
    <button
      type="button"
      className={cn(
        "inline-flex h-[34px] flex-none items-center gap-[7px] rounded-[10px] border pr-3 pl-2.5 text-[13px] font-[550] transition-[background-color,color,border-color] duration-120 disabled:opacity-50 pointer-coarse:h-11 pointer-coarse:rounded-xl pointer-coarse:pr-3.5 pointer-coarse:pl-3",
        on
          ? "border-transparent bg-danger/14 text-danger hover:bg-danger/20"
          : "text-muted-foreground hover:not-disabled:bg-accent hover:not-disabled:text-foreground",
        compact && "pointer-coarse:h-10 max-sm:w-10 max-sm:justify-center max-sm:px-0!",
        className,
      )}
      aria-label={on ? "Stop listening" : "Think aloud"}
      aria-keyshortcuts={voiceShortcut.aria}
      title={(on ? "Stop listening" : "Think aloud while you work") + " (" + voiceShortcut.label + ")"}
      // Turning it off always works.
      disabled={disabled && !on}
      onClick={voice.toggle.bind(voice)}
    >
      <Mic className="size-4" aria-hidden="true" />
      <span className={cn(compact && "max-sm:hidden")}>{on ? "Stop" : "Think aloud"}</span>
    </button>
  );
}

/** Red and breathing while it listens; hollow while it can't. */
export const VoiceDot = ({ className }: { className?: string }) => {
  const listening = useVoice((s) => s.status === "listening");
  return (
    <span
      className={cn(
        "size-[7px] flex-none rounded-full",
        listening ? "animate-[breathe_2.4s_ease-in-out_infinite] bg-danger" : "border-[1.5px] border-warn",
        className,
      )}
      aria-hidden="true"
    />
  );
};

/** How many voice rows are on screen. Views without one get the indicator. */
const useRows = create(() => 0);
export function useRowShown() {
  useEffect(() => {
    useRows.setState((n) => n + 1, true);
    return () => useRows.setState((n) => n - 1, true);
  }, []);
}

/** The switch in the header of a view that has no voice row, or that covers
    it, while it's on. */
export function VoiceIndicator({ className, covers }: { className?: string; covers?: boolean }) {
  const on = useVoice((s) => s.status !== "off");
  const row = useRows() > 0;
  if (!on || (row && !covers)) return null;
  return (
    <span className={cn("flex items-center gap-2.5", className)} data-voice-indicator>
      <VoiceDot />
      <VoiceButton compact />
    </span>
  );
}

/** Says what the microphone does to people who can't see it. */
export function VoiceAnnouncer() {
  const status = useVoice((s) => s.status);
  const used = useVoice((s) => s.status !== "off" || s.heard);
  return (
    <span className="sr-only" aria-live="polite">
      {!used
        ? ""
        : { off: "Voice is off.", starting: "", listening: "Listening.", paused: "Voice is paused." }[status]}
    </span>
  );
}
