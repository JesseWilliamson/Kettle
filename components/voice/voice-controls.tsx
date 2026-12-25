"use client";

import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { micShortcut, type Dictation } from "@/lib/dictation";
import { Waveform } from "./waveform";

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
    <span className="mr-2 min-w-[4.2ch] flex-none text-right text-[13px] font-[550] text-muted-foreground tabular-nums @max-[440px]/voice:mr-1.5" role="timer" aria-label="Recording time">
      {clock(since ? now - since : 0)}
    </span>
  );
}

const button =
  "h-9 gap-1.5 rounded-full pr-3.5 pl-[11px] font-semibold hover:not-disabled:bg-foreground/9 aria-disabled:cursor-default aria-disabled:bg-transparent! aria-disabled:opacity-50 pointer-coarse:h-11 [&_svg]:size-[17px]! [&_svg]:[stroke-width:2.2]";

/** The row a box keeps its tools in, or <VoiceControls> while recording. The
 *  controls fit themselves to its width. Tests find it by the class. */
export const voiceRow = "voice-row @container/voice flex items-center";

/** Cancel, the waveform, the time and Done. */
export function VoiceControls({ dictation, className }: { dictation: Dictation; /** For Done. */ className?: string }) {
  const { phase, quiet, since } = dictation;
  const finishing = phase === "finishing";
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        className={cn(
          button,
          "@max-[440px]/voice:w-9 @max-[440px]/voice:p-0 @max-[440px]/voice:pointer-coarse:w-11",
        )}
        aria-label="Cancel recording"
        title="Cancel (Esc)"
        onClick={dictation.cancel}
      >
        <X aria-hidden="true" />
        <span className="@max-[440px]/voice:hidden">Cancel</span>
      </Button>
      {/* Without room for both, "Still listening" takes the flat waveform's place. */}
      <span
        className="group/sound mr-2 ml-1 flex h-[30px] min-w-0 flex-1 items-center gap-3 @max-[440px]/voice:mr-1 @max-[440px]/voice:ml-0.5 @max-[440px]/voice:justify-center"
        data-quiet={quiet || finishing || undefined}
      >
        <Waveform dictation={dictation} />
        {(quiet || finishing) && (
          <span className="flex-none animate-in text-[13px] whitespace-nowrap text-muted-foreground duration-300 fade-in-0 @max-[440px]/voice:text-[12.5px]">
            {finishing ? "Finishing…" : "Still listening"}
          </span>
        )}
      </span>
      <Elapsed since={since} />
      <Button
        type="button"
        variant="outline"
        className={cn(
          button,
          "mr-1 bg-transparent @max-[440px]/voice:mr-0.5 @max-[440px]/voice:px-[13px]",
          className,
        )}
        aria-label="Done recording"
        aria-disabled={finishing || undefined}
        title={"Done (" + micShortcut.label + ")"}
        onClick={dictation.done}
      >
        <Check aria-hidden="true" className="@max-[440px]/voice:hidden" />
        <span>Done</span>
      </Button>
    </>
  );
}
