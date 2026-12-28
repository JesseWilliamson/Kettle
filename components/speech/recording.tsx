"use client";

// One line that records, then plays: its round button starts, stops and plays,
// always in the same place, and the picture of the sound is beside it.
import { useEffect, useMemo, useRef, useState } from "react";
import { Mic, Play, Square, X } from "lucide-react";
import { cn } from "cn";
import { quietButton } from "@/components/voice/dictate";
import { Waveform } from "@/components/voice/waveform";
import { Button } from "@/components/ui/button";
import { playedTo, playTake, stopPlaying, usePlaying } from "@/lib/speech/player";
import type { Practice } from "@/lib/speech/practice";
import { barsOf, voiced } from "@/lib/speech/scores";
import type { Take } from "@/lib/speech/recorder";

/** What of a recording is shown and played: the voice, and every word that was found. */
export function partOf({ take, reading }: Practice) {
  if (!take) return { from: 0, to: 0 };
  const { from, to } = voiced(take.samples);
  const said = reading?.words.filter((w) => !w.omitted) ?? [];
  return { from: Math.max(0, Math.min(from, ...said.map((w) => w.start))), to: Math.min(take.seconds, Math.max(to, ...said.map((w) => w.end))) };
}

export function RecordingLine({ practice, disabled, focus }: { practice: Practice; disabled?: boolean; focus?: React.Ref<HTMLButtonElement> }) {
  const { stage, take, phrase } = practice;
  const key = "own " + phrase.text;
  const playing = usePlaying(key);
  const part = useMemo(() => partOf(practice), [take, practice.reading]);
  const ready = stage === "before";
  const live = stage === "recording";
  const press = () => {
    if (disabled || stage === "judging") return;
    if (ready) return practice.start();
    if (live) return practice.stop();
    if (playing) return stopPlaying();
    void playTake(key, take!, part).catch(() => {});
  };
  return (
    <div
      className={cn(
        "flex h-[62px] items-center gap-3 rounded-xl border border-input bg-[color-mix(in_srgb,var(--background)_70%,var(--raised))] pr-3 pl-[10px] transition-[border-color,background-color] duration-120",
        ready && !disabled && "cursor-pointer hover:border-foreground/30 hover:bg-secondary",
      )}
      // The whole line is easier to hit; the button in it is what others find.
      onClick={(e) => ready && !(e.target as Element).closest("button") && press()}
    >
      <Button
        ref={focus}
        type="button"
        disabled={disabled}
        aria-disabled={stage === "judging" || undefined}
        aria-label={ready ? "Record" : live ? "Stop recording" : playing ? "Stop playing" : "Play your recording"}
        className={cn(
          "size-10 rounded-full p-0 pointer-coarse:size-11",
          !ready && !live && "bg-secondary text-foreground hover:not-disabled:bg-[color-mix(in_srgb,var(--secondary)_80%,var(--foreground)_12%)] aria-disabled:opacity-50",
        )}
        onClick={press}
      >
        {ready ? <Mic className="size-[18px]" /> : live || playing ? <Square className="size-[13px] fill-current stroke-0" /> : <Play className="ml-0.5 size-[15px] fill-current stroke-0" />}
      </Button>
      {ready ? (
        <span aria-hidden="true" className={cn("flex min-w-0 flex-1 items-baseline gap-2", disabled && "opacity-50")}>
          <span className="text-[14.5px] font-[550]">{practice.trouble ? "Try again" : "Say it"}</span>
          <span className="truncate text-[13px] text-faint">Stops by itself</span>
        </span>
      ) : live ? (
        <>
          <Waveform level={practice.level} className="h-9" />
          <button type="button" className={cn(quietButton, "-mr-1.5")} aria-label="Cancel recording" title="Cancel (Esc)" onClick={practice.cancel}>
            <X className="size-[18px]" aria-hidden="true" />
          </button>
        </>
      ) : (
        <>
          <Bars practice={practice} take={take!} part={part} playing={playing === "sounding"} />
          <span className="flex-none text-[12.5px] text-faint tabular-nums">{(part.to - part.from).toFixed(1)} s</span>
        </>
      )}
    </div>
  );
}

const BAR = 3;
const PITCH = 5;
const HEIGHT = 38;
/** The recording as bars, the chosen word's in the accent colour. A click on a word chooses it. */
function Bars({ practice: { reading, word, choose, stage }, take, part, playing }: { practice: Practice; take: Take; part: { from: number; to: number }; playing: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);
  const count = Math.max(0, Math.floor((width + PITCH - BAR) / PITCH));
  const bars = useMemo(() => (count ? barsOf(take.samples, part, count) : []), [take, part, count]);
  const length = part.to - part.from;
  const now = stage === "after" ? reading : undefined;
  const chosen = now && !now.words[word]?.omitted ? now.words[word] : undefined;
  const at = (i: number) => part.from + ((i + 0.5) / count) * length;
  const draw = (mine: (i: number) => boolean) =>
    bars
      .map((size, i) => {
        if (!mine(i)) return "";
        const h = Math.max(0.5, size * (HEIGHT - BAR));
        return `M${i * PITCH + BAR / 2} ${((HEIGHT - h) / 2).toFixed(1)}v${h.toFixed(1)}`;
      })
      .join("");
  const inWord = (i: number) => !!chosen && at(i) >= chosen.start && at(i) <= chosen.end;
  useEffect(() => {
    if (!playing) return;
    let frame = requestAnimationFrame(function draw() {
      const now = playedTo();
      const line = head.current;
      if (line) {
        line.style.opacity = now === undefined ? "0" : "1";
        line.style.left = Math.min(1, Math.max(0, ((now ?? 0) - part.from) / length)) * 100 + "%";
      }
      frame = requestAnimationFrame(draw);
    });
    return () => {
      cancelAnimationFrame(frame);
      if (head.current) head.current.style.opacity = "0";
    };
  }, [playing, part, length]);
  return (
    <div
      ref={box}
      data-recording
      aria-hidden="true"
      className={cn("relative min-w-0 flex-1", now && "cursor-pointer")}
      style={{ height: HEIGHT }}
      onClick={(e) => {
        if (!now) return;
        const { left, width } = e.currentTarget.getBoundingClientRect();
        const time = part.from + ((e.clientX - left) / width) * length;
        const said = now.words.map((w, i) => ({ i, off: Math.max(w.start - time, time - w.end, 0), omitted: w.omitted })).filter((w) => !w.omitted);
        const nearest = said.sort((a, b) => a.off - b.off)[0];
        if (nearest) choose(nearest.i);
      }}
    >
      <svg width={width} height={HEIGHT} className="absolute inset-0 fill-none" strokeWidth={BAR} strokeLinecap="round">
        <path d={draw((i) => !inWord(i))} className="stroke-foreground/32" />
        <path data-chosen d={draw(inWord)} className="stroke-brand" />
      </svg>
      <i ref={head} className="absolute -inset-y-0.5 -ml-px w-0.5 rounded-full bg-foreground opacity-0" />
    </div>
  );
}
