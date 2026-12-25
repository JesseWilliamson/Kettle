"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "cn";
import { micShortcut, type Dictation } from "@/lib/dictation";

function prompt({ phase, unheard }: Dictation, slow: boolean, text: string) {
  if (phase === "starting") return slow ? "Allow the microphone if your browser asks." : "Starting…";
  if (text.trim()) return "Listening…";
  if (unheard) return "No words yet. Take your time, or check that the right microphone is on.";
  return "Listening. Take your time.";
}

/**
 * The words as they're recognised, after the text already in the box. Settled
 * words look like typed text and the unsettled tail is dimmer. It keeps the
 * newest words in view unless you scroll up to reread. Earlier words slip
 * under the top edge instead of being cut. Tests find the tail by its class.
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
      data-voice-words
      className={cn(
        "cursor-default overflow-y-auto overscroll-contain break-words whitespace-pre-wrap outline-none data-scrolled:[mask-image:linear-gradient(transparent,#000_28px)]",
        className,
      )}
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
      <span className="sr-only" id={id}>
        Recording. Enter sends, {micShortcut.spoken} finishes, Escape cancels.
      </span>
      {gap(text)}
      {gap(settled)}
      {latest && (
        <span className="animate-settle" key={settled.length}>
          {gap(latest)}
        </span>
      )}
      {interim ? (
        <span className="voice-interim text-muted-foreground">{interim}</span>
      ) : (
        !words && <span className="text-faint">{prompt(dictation, slow, text)}</span>
      )}
    </div>
  );
}
