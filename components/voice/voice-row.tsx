"use client";

import { useEffect, useState } from "react";
import { cn } from "cn";
import { useVoice, voice } from "@/lib/voice";
import { useRowShown, VoiceButton, VoiceDot } from "./voice-button";
import { Waveform } from "./waveform";

/** The microphone switch and what it hears, right under the composer. It has
    the same height on and off, so nothing moves. */
export function VoiceRow({ disabled, className }: { disabled?: boolean; className?: string }) {
  const status = useVoice((s) => s.status);
  useRowShown();
  if (!voice.supported) return null;
  return (
    <div role="group" aria-label="Voice" className={cn("voice-row flex h-[34px] items-center gap-3 pointer-coarse:h-11", className)}>
      <VoiceButton disabled={disabled} />
      {status === "starting" && <Asking />}
      {status === "listening" && (
        <>
          <VoiceDot />
          <Waveform />
        </>
      )}
      {status === "paused" && (
        <>
          <VoiceDot />
          <span className="-ml-1 text-[13px] text-muted-foreground">Paused</span>
        </>
      )}
    </div>
  );
}

/** Usually it's on at once. If not, the browser is asking for permission. */
function Asking() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 900);
    return () => clearTimeout(t);
  }, []);
  return (
    <span className="min-w-0 text-[13px] leading-[1.3] text-muted-foreground">
      {slow && "Allow the microphone if your browser asks."}
    </span>
  );
}
