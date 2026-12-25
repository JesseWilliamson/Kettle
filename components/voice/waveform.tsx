"use client";

// The recording's picture of sound, drawn on a canvas.
// With a microphone level: bars that scroll in from the right as you speak.
// Without one (phones, Safari, a refused level): a row of dots that ripples
// when words arrive, so nothing pretends to be a level that isn't measured.
// With reduced motion: a still meter whose bars light up with the level.
import { useEffect, useRef } from "react";
import type { Dictation } from "@/lib/dictation";

const BAR = 3;
const PITCH = 6;
const STEP_MS = 85;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Waveform({ dictation }: { dictation: Dictation }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { level, spokeAt } = dictation;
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
      const h = Math.max(BAR, size);
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.roundRect(x, (height - h) / 2, BAR, h, BAR / 2);
      ctx.fill();
    };
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const still = reduced();
      if (still && now - drawn < 200) return;
      drawn = now;
      const live = level();
      canvas.dataset.source = live === null ? "words" : "level";
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = color;
      const count = Math.floor((width + PITCH - BAR) / PITCH);
      if (still) {
        const lit = live === null ? 0 : Math.round(live * count);
        for (let i = 0; i < count; i++) bar(i * PITCH, i < lit ? height * 0.5 : BAR, i < lit ? 1 : 0.4);
        return;
      }
      if (live === null) {
        const ripple = Math.exp(-Math.max(0, Date.now() - spokeAt()) / 700);
        for (let i = 0; i < count; i++) {
          const wave = Math.max(0, Math.sin(now / 420 - i * 0.32));
          const middle = Math.exp(-(((i / count - 0.5) * 3.2) ** 2));
          bar(i * PITCH, BAR + wave * (1.5 + ripple * middle * height * 0.5), 0.4 + 0.45 * wave * (0.35 + 0.65 * ripple));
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
        bar(width - i * PITCH - shift, value * height, value > 0.08 ? 1 : 0.4);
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
  }, [level, spokeAt]);
  return <canvas ref={ref} className="h-full w-0 min-w-0 flex-1 text-brand-ink [mask-image:linear-gradient(90deg,transparent,#000_44px)] group-data-quiet/sound:@max-[440px]/voice:hidden" aria-hidden="true" />;
}
