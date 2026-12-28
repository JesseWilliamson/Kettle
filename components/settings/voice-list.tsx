import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Trash2 } from "lucide-react";
import { cn } from "cn";
import { Spinner } from "@/components/spinner";
import { Button } from "@/components/ui/button";
import type { VoiceChoice } from "@/lib/api";
import { listKeys, VoiceRow } from "./voice-row";
import { PanelButton } from "./panel";

/** What can be done with a voice, and how that is going. */
export type RowActions = {
  /** The one that reads. */
  chosen: string;
  /** The one that is being made it, and whether it is added at ElevenLabs for that. */
  busy?: { voice: string; adding: boolean };
  /** Why the last one couldn't be. */
  refused?: { voice: string; why: string };
  onUse: (voice: VoiceChoice) => void;
};

/** Voices in a box that scrolls. `onEnd` is called when its end comes near. */
export function VoiceList({
  label,
  voices,
  dim,
  onEnd,
  onRemove,
  chosen,
  busy,
  refused,
  onUse,
  children,
}: RowActions & { label: string; voices: VoiceChoice[]; dim?: boolean; onEnd?: () => void; onRemove?: (voice: VoiceChoice) => ((() => void) | undefined); children?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const reached = useRef(onEnd);
  reached.current = onEnd;
  const wanted = !!onEnd;
  // Observed anew after each page: it may have been too short to move the end away.
  useEffect(() => {
    if (!wanted) return;
    const watch = new IntersectionObserver(([entry]) => entry.isIntersecting && reached.current?.(), { root: box.current, rootMargin: "600px" });
    watch.observe(end.current!);
    return () => watch.disconnect();
  }, [wanted, voices.length]);
  return (
    <div ref={box} className={cn("relative max-h-[min(560px,64dvh)] overflow-y-auto overscroll-contain transition-opacity", dim && "opacity-50")}>
      <ul aria-label={label} aria-busy={dim} className="divide-y" {...listKeys(voices, setAt)}>
        {voices.map((voice, i) => {
          const { id, name } = voice;
          const tabIndex = i === Math.min(at, voices.length - 1) ? 0 : -1;
          const used = id === chosen;
          const mine = busy?.voice === id;
          const remove = onRemove?.(voice);
          return (
            <li key={id} className="[contain-intrinsic-size:auto_60px] [content-visibility:auto]">
              <VoiceRow
                voice={voice}
                next={voices[i + 1]?.sample ? voices[i + 1].id : undefined}
                tabbable={!tabIndex}
                note={
                  refused?.voice === id && (
                    <p role="alert" className="px-[18px] pb-3 text-[13px] text-pretty text-danger max-sm:px-3.5">
                      {refused.why}
                    </p>
                  )
                }
              >
                {remove && (
                  <Button variant="ghost" size="icon" className="size-9 flex-none pointer-coarse:size-11" tabIndex={tabIndex} aria-label={"Remove " + name} disabled={!!busy} onClick={remove}>
                    <Trash2 className="size-4" />
                  </Button>
                )}
                <PanelButton
                  className={cn("min-w-[62px] flex-none pointer-coarse:h-11", used && "border-transparent bg-transparent text-brand-ink")}
                  tabIndex={tabIndex}
                  aria-label={(mine ? (busy.adding ? "Adding " : "Choosing ") : "Use ") + name}
                  aria-pressed={used}
                  // Not `disabled`, which would lose the focus.
                  aria-disabled={used || !!busy || undefined}
                  onClick={() => used || busy || onUse(voice)}
                >
                  {mine ? (
                    <>
                      <Spinner /> {busy.adding ? "Adding…" : "Use"}
                    </>
                  ) : used ? (
                    <>
                      <Check /> In use
                    </>
                  ) : (
                    "Use"
                  )}
                </PanelButton>
              </VoiceRow>
            </li>
          );
        })}
      </ul>
      <div ref={end} />
      {children}
    </div>
  );
}
