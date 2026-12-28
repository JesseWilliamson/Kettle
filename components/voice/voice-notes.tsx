"use client";

import type { ReactNode } from "react";
import { MicOff, ShieldCheck, TriangleAlert, VolumeX, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { type Trouble, useVoice, voice } from "@/lib/voice";

const troubles = (): Record<Trouble, string> => ({
  blocked: "Your browser is blocking the microphone. Allow it in the site settings, then try again.",
  device: "No microphone found. Connect one, then try again.",
  busy: "Another app is using the microphone. Close it there, then try again.",
  taken: "Something else took the microphone, so recording stopped.",
  elsewhere: "Voice is on in another Learnbetter tab now, so it’s off here.",
  service: voice.service()
    ? "Couldn’t turn that into text. Check your connection, then try again."
    : "Couldn’t reach your browser’s speech service. Check your connection, then try again.",
  language: "Your browser can’t turn speech into text in this language.",
  cut: "Recording stopped because the connection was lost. What you said until then is written down.",
  limit: voice.canFallBack ? "Today’s limit for voice is reached, so your browser takes over for now." : "Today’s limit for voice is reached. You can go on by typing.",
  budget: voice.canFallBack ? "This month’s AI budget is used up, so your browser listens and reads aloud until it resets." : "This month’s AI budget is used up. Voice comes back when it resets.",
  long: "Recording stopped because it was long. Start again to go on.",
  silence: "Recording stopped because nothing was said for a minute.",
  unheard: "No words were heard. Check that the right microphone is on.",
  quiet: "The conversation ended because nothing was said for a while.",
  away: "The conversation ended when you left the page.",
  mute: "Your browser can’t read aloud, so replies are only shown.",
  down: voice.canFallBack ? "The speech service isn’t available, so your browser listens for now." : "Voice isn’t available right now. You can go on by typing.",
  voice: "The usual voice isn’t available, so your browser reads aloud for now.",
});
/** Nothing went wrong; it only needs saying. */
const calm = new Set<Trouble>(["elsewhere", "quiet", "away", "unheard", "mute", "taken", "cut", "limit", "budget", "long", "silence", "down", "voice"]);

function Note({ className, role, icon, children }: { className?: string; role: "alert" | "note" | "status"; icon: ReactNode; children: ReactNode }) {
  return (
    <div
      role={role}
      className={cn(
        "flex animate-in items-center gap-x-2.5 rounded-xl border bg-raised py-1.5 pr-1.5 pl-3 text-left text-[13px] leading-[1.45] text-muted-foreground duration-200 fade-in-0 [&>p]:min-w-0 [&>p]:flex-1 [&>p]:py-1 [&>svg]:size-[17px] [&>svg]:flex-none",
        className,
      )}
    >
      {icon}
      {children}
    </div>
  );
}
const action = "h-8 flex-none rounded-lg px-3 text-[13px] font-semibold hover:bg-accent hover:no-underline pointer-coarse:h-11";

/** What voice has to say: what went wrong, or once where the sound goes. */
export function VoiceNotes() {
  const { trouble, note } = useVoice((s) => s);
  if (trouble) {
    const { code, again } = trouble;
    return (
      <Note
        key={code}
        role={calm.has(code) ? "status" : "alert"}
        icon={code === "mute" || code === "voice" ? <VolumeX aria-hidden="true" /> : calm.has(code) ? <MicOff aria-hidden="true" /> : <TriangleAlert aria-hidden="true" className="text-danger" />}
        className={calm.has(code) ? "" : "border-danger/38 bg-[color-mix(in_srgb,var(--danger)_9%,var(--background))] text-foreground"}
      >
        <p>{troubles()[code]}</p>
        {again && (
          <Button type="button" variant="link" className={action} onClick={again}>
            Try again
          </Button>
        )}
        <Button type="button" variant="ghost" className={cn(action, "w-8 p-0 pointer-coarse:w-11")} aria-label="Dismiss" onClick={voice.dismiss}>
          <X aria-hidden="true" />
        </Button>
      </Note>
    );
  }
  if (note)
    return (
      <Note role="note" icon={<ShieldCheck aria-hidden="true" />}>
        <p>
          {voice.service()
            ? "While you talk, the sound goes to ElevenLabs, which turns it into text. In a conversation it reads the replies aloud too. It also gets the chat’s technical terms, to hear them right. Learnbetter never keeps the sound."
            : "While you talk, your browser may send the sound to its maker (Google, in Chrome), which turns it into text. Learnbetter gets the text and never keeps the sound."}
        </p>
        <Button type="button" variant="link" className={action} onClick={voice.closeNote}>
          Got it
        </Button>
      </Note>
    );
  return null;
}
