"use client";

// The picture of what the microphone hears, drawn on a canvas.
// It shows while dictating, and while a phrase is said (components/speech).
// With a microphone level: bars that scroll in from the right as you speak,
// and dashes where it is silent.
// Without one (phones, Safari, a refused level): dashes that ripple
// when words arrive, so nothing pretends to be a level that isn't measured.
// With reduced motion: a still meter whose bars light up with the level.
import { useEffect, useRef } from "react";
import { cn } from "cn";
import { voice } from "@/lib/voice";

const BAR = 4;
const DASH = 2.5;
const PITCH = 7;
const STEP_MS = 100;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** `level`: 0 to 1, where another recorder than dictation listens. */
export function Waveform({ level = voice.level, className }: { level?: () => number | undefined; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const heard = useRef(level);
  heard.current = level;
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let frame = 0;
    let width = 0;
    let height = 0;
    let color = "";
    /** Newest first. */
    let bars: number[] = [];
    let peak = 0;
    let stepped = performance.now();
    let drawn = 0;
    const size = () => {
      const ratio = devicePixelRatio || 1;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      color = getComputedStyle(canvas).color;
      drawn = 0;
    };
    const bar = (x: number, size: number, alpha: number) => {
      const h = Math.max(DASH, size);
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.roundRect(x, (height - h) / 2, BAR, h, Math.min(h, BAR) / 2);
      ctx.fill();
    };
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const still = reduced();
      if (still && now - drawn < 200) return;
      drawn = now;
      const live = heard.current() ?? null;
      canvas.dataset.source = live === null ? "words" : "level";
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = color;
      const count = Math.floor((width + PITCH - BAR) / PITCH);
      if (still) {
        const lit = live === null ? 0 : Math.round(live * count);
        for (let i = 0; i < count; i++) bar(i * PITCH, i < lit ? height * 0.5 : DASH, i < lit ? 0.9 : 0.5);
        return;
      }
      if (live === null) {
        const ripple = Math.exp(-Math.max(0, Date.now() - voice.wordsAt()) / 700);
        for (let i = 0; i < count; i++) {
          const wave = Math.max(0, Math.sin(now / 420 - i * 0.32));
          const middle = Math.exp(-(((i / count - 0.5) * 3.2) ** 2));
          bar(i * PITCH, DASH + wave * (1 + ripple * middle * height * 0.5), 0.45 + 0.45 * wave * (0.35 + 0.65 * ripple));
        }
        return;
      }
      peak = Math.max(peak, live);
      if (now - stepped > 1000) stepped = now - STEP_MS;
      while (now - stepped >= STEP_MS) {
        bars.unshift(peak);
        peak = live;
        stepped += STEP_MS;
      }
      bars = bars.slice(0, count + 2);
      const shift = ((now - stepped) / STEP_MS) * PITCH;
      for (let i = 0; i <= count + 1; i++) {
        const value = bars[i] ?? 0;
        bar(width - i * PITCH - shift, value * height, value > 0.08 ? 0.9 : 0.5);
      }
    };
    size();
    const watch = new ResizeObserver(size);
    watch.observe(canvas);
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
    };
  }, []);
  return (
    <canvas
      ref={ref}
      className={cn("h-6 w-0 min-w-0 flex-1 text-muted-foreground [mask-image:linear-gradient(90deg,transparent,#000_20px)]", className)}
      aria-hidden="true"
    />
  );
}
