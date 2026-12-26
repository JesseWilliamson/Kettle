"use client";

import type { ReactNode } from "react";
import { MicOff, ShieldCheck, TriangleAlert, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { closeNote, useVoice, useVoiceNote, voice } from "@/lib/voice";
import type { PauseReason, VoiceError } from "@/lib/voice/listener";

const errors: Record<VoiceError, string> = {
  blocked: "Your browser is blocking the microphone. Allow it in the site settings, then try again.",
  device: "No microphone found. Connect one, then try again.",
  language: "Your browser can’t turn speech into text in this language.",
  service: "Couldn’t reach your browser’s speech service. Check your connection, then try again.",
  elsewhere: "Voice is on in another Fillament tab now, so it’s off here.",
};
const pauses: Record<PauseReason, string> = {
  away: "Voice paused while you were away.",
  network: "Can’t reach your browser’s speech service. Voice goes on when it’s back.",
  device: "The microphone is gone. Voice goes on when it’s back.",
  interrupted: "Something interrupted the microphone, maybe another app. Voice goes on when it’s free.",
};

function Note({ className, role, icon, children }: { className?: string; role?: "alert" | "note" | "status"; icon: ReactNode; children: ReactNode }) {
  return (
    <div
      role={role}
      className={cn(
        "flex animate-in flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl border bg-raised py-1.5 pr-1.5 pl-3 text-left text-[13px] leading-[1.45] text-muted-foreground duration-200 fade-in-0 [&>p]:min-w-0 [&>p]:flex-[1_1_180px] [&>p]:py-1 [&>svg]:size-[17px]",
        className,
      )}
    >
      {icon}
      {children}
    </div>
  );
}
const action = "ml-auto h-8 rounded-lg px-3 text-[13px] font-semibold hover:bg-accent hover:no-underline pointer-coarse:h-10";

/** What voice has to say: why it's off or paused, or the note on privacy. */
export function VoiceNotes() {
  const { status, reason, error } = useVoice((s) => s);
  const note = useVoiceNote();
  if (error)
    return (
      <Note
        key="error"
        role="alert"
        icon={error === "elsewhere" ? <MicOff aria-hidden="true" /> : <TriangleAlert aria-hidden="true" className="text-danger" />}
        className={error === "elsewhere" ? "" : "border-danger/38 bg-[color-mix(in_srgb,var(--danger)_9%,var(--background))] text-foreground"}
      >
        <p>{errors[error]}</p>
        <span className="ml-auto flex flex-none">
          {error !== "language" && (
            <Button type="button" variant="link" className={action} onClick={() => voice.start()}>
              {error === "elsewhere" ? "Use it here" : "Try again"}
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            className={cn(action, "w-8 p-0 pointer-coarse:w-10")}
            aria-label="Dismiss"
            onClick={voice.dismiss}
          >
            <X aria-hidden="true" />
          </Button>
        </span>
      </Note>
    );
  if (status === "paused" && reason)
    return (
      <Note key="paused" role="status" icon={<MicOff aria-hidden="true" className="text-warn" />}>
        <p>{pauses[reason]}</p>
        <Button type="button" variant="link" className={action} onClick={() => voice.resume(true)}>
          {reason === "away" ? "Resume" : "Try now"}
        </Button>
      </Note>
    );
  if (note)
    return (
      <Note key="note" role="note" icon={<ShieldCheck aria-hidden="true" />}>
        <p>
          While this is on, your browser may send everything it hears to its speech service (Google’s, in Chrome).
          Fillament gets only the text and stores what you send, never audio.
        </p>
        <Button type="button" variant="link" className={action} onClick={closeNote}>
          Got it
        </Button>
      </Note>
    );
  return null;
}
