"use client";

import { useEffect, useRef, useState } from "react";
import { AudioLines, Mic, MicOff } from "lucide-react";
import { cn } from "cn";
import { useVoice, voice, voiceShortcut } from "@/lib/voice";
import { partnerOf } from "@/lib/voice/partner";
import type { Session } from "@/lib/sessions";
import { quietButton } from "./dictate";
import "./voice.css";

const onTouch = () => matchMedia("(pointer: coarse)").matches;

/** Starts a conversation. It stands where Send is while there is nothing to send. */
export function TalkButton({ session, disabled, className, focus }: { session: Session; disabled?: boolean; className: string; focus: () => HTMLElement | null }) {
  const other = useVoice((s) => !!s.dictating || !!s.talking);
  return (
    <button
      type="button"
      className={className}
      disabled={disabled || other}
      aria-label="Start a voice conversation"
      title="Talk"
      onClick={() => {
        voice.talk(session.uid, partnerOf(session));
        if (!onTouch()) focus()?.focus();
      }}
    >
      <AudioLines className="size-[18px]" aria-hidden="true" />
    </button>
  );
}

/** Three dots that move with the voice being heard, or read. */
export function VoiceDots({ state }: { state: "listening" | "thinking" | "speaking" | "off" }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (state !== "listening") return;
    let frame = requestAnimationFrame(function draw() {
      ref.current?.style.setProperty("--level", (voice.level() ?? 0).toFixed(2));
      frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, [state]);
  return (
    <span ref={ref} className="voice-dots h-[18px]" data-state={state} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

const pill =
  "flex h-9 flex-none items-center gap-2 rounded-full bg-secondary pr-3.5 pl-3 text-[13.5px] font-[550] transition-[background-color,scale] duration-120 hover:bg-accent active:scale-97 max-sm:h-[38px] pointer-coarse:h-11 pointer-coarse:pr-4 pointer-coarse:pl-3.5";

/** Ends the conversation, and shows what it is doing. */
export function TalkPill({ className }: { className?: string }) {
  const talking = useVoice((s) => s.talking);
  const ref = useRef<HTMLButtonElement>(null);
  // On a phone the button that was tapped is gone, and the box would open the keyboard.
  useEffect(() => {
    if (onTouch()) ref.current?.focus({ preventScroll: true });
  }, []);
  if (!talking) return null;
  const { phase, muted, lent } = talking;
  const state = phase === "speaking" ? "speaking" : phase === "paused" || lent || (phase === "listening" && muted) ? "off" : phase === "listening" ? "listening" : "thinking";
  return (
    <button ref={ref} type="button" className={cn(pill, className)} aria-label="Stop the conversation" title="Stop" onClick={voice.hangUp}>
      <VoiceDots state={state} />
      Stop
    </button>
  );
}

/** Closes and opens the microphone during a conversation. */
export function MuteButton() {
  const muted = useVoice((s) => !!s.talking?.muted);
  const label = muted ? "Turn the microphone on" : "Turn the microphone off";
  return (
    <button type="button" className={cn(quietButton, muted && "text-danger")} aria-label={label} aria-keyshortcuts={voiceShortcut.aria} title={label + " (" + voiceShortcut.label + ")"} onClick={voice.mute}>
      {muted ? <MicOff className="size-[18px]" aria-hidden="true" /> : <Mic className="size-[18px]" aria-hidden="true" />}
    </button>
  );
}

/** What the message box says during a conversation, or undefined outside one. */
export function useTalkStatus(session: Session): string | undefined {
  const talking = useVoice((s) => (s.talking?.chat === session.uid ? s.talking : undefined));
  const reading = useVoice((s) => !!s.reading);
  const phase = talking?.phase;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (phase !== "starting") return;
    // Usually it's on at once. If not, the browser is asking for permission.
    const t = setTimeout(() => setSlow(true), 900);
    return () => clearTimeout(t);
  }, [phase]);
  if (!talking) return undefined;
  if (talking.lent) return reading ? "Waiting while a reply is read…" : "Waiting while you practise…";
  switch (phase) {
    case "starting":
      return slow ? "Allow the microphone if your browser asks" : "Starting…";
    case "listening":
      return talking.muted ? "Microphone off" : "Listening…";
    case "speaking":
      return "Speaking… " + (onTouch() ? "Tap" : "Click") + " to interrupt";
    case "paused":
      return "Paused";
    default:
      return "Thinking…";
  }
}

/** The dots of a reply that is read because somebody asked for it. */
export const readingState = (phase: "preparing" | "speaking") => (phase === "speaking" ? "speaking" : "thinking");
/** Stops that reply, where its own button is out of reach. `besides`: the pill of a
    conversation is in sight too, which also says Stop. */
export function ReadingPill({ besides, className }: { besides?: boolean; className?: string }) {
  const phase = useVoice((s) => s.reading?.phase);
  if (!phase) return null;
  return (
    <button type="button" className={cn(pill, className)} aria-label="Stop reading" title="Stop reading (Esc)" onClick={() => voice.stopReading()}>
      <VoiceDots state={readingState(phase)} />
      <span>Stop{besides && <span className="max-[360px]:hidden"> reading</span>}</span>
    </button>
  );
}

/** The way out of voice in something that covers the message box. */
export function CoveredVoice({ className }: { className?: string }) {
  const { talking, dictating, reading } = useVoice((s) => s);
  // A conversation waits for it.
  if (reading) return <ReadingPill className={className} />;
  if (talking) return <TalkPill className={className} />;
  if (!dictating) return null;
  return (
    <button type="button" className={cn(pill, className)} aria-label="Finish dictation" onClick={voice.finish}>
      <VoiceDots state={dictating.phase === "listening" ? "listening" : "thinking"} />
      Finish
    </button>
  );
}

/** Says what the microphone does to people who can't see it. While a reply is
    read aloud it keeps quiet. */
export function VoiceAnnouncer() {
  const said = useVoice(({ talking, dictating }) =>
    talking
      ? talking.lent
        ? ""
        : talking.phase === "listening"
        ? talking.muted
          ? "Microphone off."
          : "Listening."
        : talking.phase === "paused"
          ? "Voice is paused."
          : ""
      : dictating?.phase === "listening"
        ? "Listening. Press Enter to finish or Escape to cancel."
        : dictating?.phase === "writing"
          ? "Writing down what you said."
          : "",
  );
  return (
    <span className="sr-only" aria-live="polite">
      {said}
    </span>
  );
}
