"use client";

// Any reply read aloud, for whoever asks for it. See cloud/VOICE.md.
import { useEffect, useRef, useState, type RefObject } from "react";
import { Volume2 } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import type { LocalMessage } from "@/lib/sessions";
import { useVoice, voice } from "@/lib/voice";
import { hasWords } from "@/lib/voice/aloud";
import { sayMessage } from "@/lib/voice/partner";
import { ReadingPill, readingState, VoiceDots } from "./talk";

/** Under a reply: reads it aloud, or stops that. `taught`: the languages its chat teaches,
    "vi" or "vi es". `className` is for the icon. */
export function ReadAloud({ message, taught, className }: { message: LocalMessage; taught?: string; className: string }) {
  const { id, key, text, question } = message;
  const button = useRef<HTMLButtonElement>(null);
  const phase = useVoice(({ reading }) => (reading?.message === id ? reading.phase : undefined));
  const reads = !!phase;
  // Nobody could stop it any more: another chat or view is open, or the reply is gone.
  useEffect(() => () => voice.stopReading(id), [id]);
  // Escape stops it from anywhere in the chat, unless something there has a use for the key.
  useEffect(() => {
    if (!reads) return;
    const chat = button.current!.closest("[data-scroller]")!.parentElement!;
    const stop = (e: KeyboardEvent) => {
      const at = e.target as Element;
      if (e.key !== "Escape" || e.defaultPrevented || at.closest("dialog:modal") || !(at === document.body || chat.contains(at))) return;
      e.preventDefault();
      voice.stopReading();
    };
    window.addEventListener("keydown", stop);
    return () => window.removeEventListener("keydown", stop);
  }, [reads]);
  // A picture on its own has nothing to read.
  if (!voice.canRead || !(question || hasWords(text))) return null;
  return (
    <Button
      ref={button}
      variant={reads ? "chip" : "ghost"}
      size={reads ? "chip" : "icon"}
      className={reads ? "mx-0.5 h-[30px] gap-2" : className}
      aria-label={reads ? "Stop reading" : "Read aloud"}
      aria-keyshortcuts={reads ? "Escape" : undefined}
      title={reads ? "Stop reading (Esc)" : "Read aloud"}
      data-reading={phase}
      onClick={() => voice.read({ id, key, say: () => sayMessage(message, taught) })}
    >
      {reads ? (
        <>
          <VoiceDots state={readingState(phase)} />
          Stop
        </>
      ) : (
        <Volume2 />
      )}
    </Button>
  );
}

/** How far below the edge the button above has to be. The end of a card with a question
    is nearer to it than that: this would lie over what one presses there. */
const FAR = 160;
/** Stops it too, while the button above is scrolled out of sight. `room`: what is
    kept free under the last message, for what lies over the end of the messages. */
export function StopReading({ scroller, room, className }: { scroller: RefObject<HTMLElement | null>; room: number; className: string }) {
  const message = useVoice((s) => s.reading?.message);
  const waits = useVoice((s) => !!s.talking);
  const [away, setAway] = useState(false);
  useEffect(() => {
    const button = scroller.current?.querySelector("[data-reading]");
    if (!button) return setAway(false);
    // The edge is where a note begins, or where the messages have faded out.
    const watch = new IntersectionObserver((seen) => setAway(!seen.at(-1)!.isIntersecting), { root: scroller.current, rootMargin: `0px 0px ${FAR + 24 - room}px`, threshold: 0.5 });
    watch.observe(button);
    return () => watch.disconnect();
  }, [message, room]);
  return message && away && <ReadingPill besides={waits} className={cn("animate-in border border-input bg-raised shadow-soft duration-[160ms] fade-in-0", className)} />;
}
