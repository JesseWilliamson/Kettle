"use client";

// How a tone runs, from low to high, with one's own voice over it. While the hum
// or the own word plays, a dot goes along its line.
import { useEffect, useRef } from "react";
import { cn } from "cn";
import { heightAt } from "@/lib/speech/hum";
import type { OwnCurve } from "@/lib/speech/pitch";
import { playedTo, usePlaying } from "@/lib/speech/player";
import { PAUSE_S } from "@/lib/speech/sounds/play";
import type { DrawnTone } from "@/lib/speech/tones";

const WIDTH = 196;
const HEIGHT = 132;
const LEFT = 30;
const RIGHT = 188;
const TOP = 14;
const BOTTOM = 116;
const EDGE = 0.55;
const x = (at: number) => LEFT + at * (RIGHT - LEFT);
/** Beyond the scale it runs along its edge. */
const y = (level: number) => BOTTOM - ((Math.min(5 + EDGE, Math.max(1 - EDGE, level)) - 1 + EDGE) / (4 + 2 * EDGE)) * (BOTTOM - TOP);
const line = (points: (readonly [number, number])[]) => points.map(([a, b], i) => (i ? "L" : "M") + x(a).toFixed(1) + " " + y(b).toFixed(1)).join("");

/** `hummed`, `said`: what has to play for the dot to move along each. */
export function ToneCurve({ tones, own, hummed, said, className }: { tones: DrawnTone[]; own?: OwnCurve; hummed: string; said: string; className?: string }) {
  const dot = useRef<SVGCircleElement>(null);
  const humming = usePlaying(hummed) === "sounding";
  const saying = usePlaying(said) === "sounding";
  const all = tones.reduce((sum, t) => sum + t.curve.seconds, 0);
  let before = 0;
  const parts = tones.map(({ key, curve }) => {
    const from = before / all;
    before += curve.seconds;
    const share = curve.seconds / all;
    // Between two tones there's a small gap.
    const width = share - (tones.length > 1 ? 0.03 : 0);
    const steps = Array.from({ length: 41 }, (_, i) => i / 40);
    const run = (some: number[]) => line(some.map((at) => [from + at * width, heightAt(curve.points, at)] as const));
    const [catchFrom, catchTo] = curve.squeezed ?? [2, 2];
    return { key, curve, from, width, runs: [run(steps.filter((s) => s <= catchFrom)), run(steps.filter((s) => s >= catchTo))].filter(Boolean), caught: curve.squeezed && run(steps.filter((s) => s >= catchFrom - 0.001 && s <= catchTo + 0.001)) };
  });
  useEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mark = dot.current!;
    const put = (at: number, level: number) => {
      mark.setAttribute("cx", String(x(at)));
      mark.setAttribute("cy", String(y(level)));
      mark.style.opacity = "1";
    };
    const hide = () => void (mark.style.opacity = "0");
    if (!humming && !(saying && own)) return hide();
    if (still) {
      const last = parts.at(-1)!;
      const end = own?.lines.at(-1)?.at(-1);
      if (humming) put(last.from + last.width, heightAt(last.curve.points, 1));
      else if (end) put(...end);
      return hide;
    }
    let frame = requestAnimationFrame(function move() {
      const now = playedTo();
      if (now === undefined) hide();
      else if (humming) {
        let left = now;
        const part = parts.find(({ curve }) => left <= curve.seconds || ((left -= curve.seconds + PAUSE_S), false)) ?? parts.at(-1)!;
        const at = Math.min(1, Math.max(0, left / part.curve.seconds));
        put(part.from + at * part.width, heightAt(part.curve.points, at));
      } else {
        const at = (now - own!.from) / (own!.to - own!.from);
        const near = own!.lines.flat().find(([a]) => Math.abs(a - at) < 0.03);
        if (near) put(at, near[1]);
        else hide();
      }
      frame = requestAnimationFrame(move);
    });
    return () => {
      cancelAnimationFrame(frame);
      hide();
    };
  }, [humming, saying, own, tones]);
  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width={WIDTH} height={HEIGHT} aria-hidden="true" className={cn("block text-[9.5px] select-none", className)}>
      <rect x={LEFT - 6} y={TOP - 6} width={RIGHT - LEFT + 12} height={BOTTOM - TOP + 12} rx="8" className="fill-foreground/[0.03] stroke-foreground/12" />
      {[1, 2, 3, 4, 5].map((level) => (
        <path key={level} d={`M${LEFT} ${y(level).toFixed(1)}H${RIGHT}`} className={level === 3 ? "stroke-foreground/18" : "stroke-foreground/8"} />
      ))}
      <g className="fill-faint">
        <text x="0" y={y(5) + 3}>
          high
        </text>
        <text x="0" y={y(1) + 3}>
          low
        </text>
      </g>
      {parts.map(({ key, curve, runs, caught, from, width }, i) => (
        <g key={key + i} className="fill-none stroke-brand" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round">
          {runs.map((d) => (
            <path key={d} d={d} />
          ))}
          {/* The voice nearly stops here. */}
          {caught && <path d={caught} strokeWidth="2" strokeDasharray="0.5 5" />}
          {curve.shut && <path d={`M${x(from + width).toFixed(1)} ${(y(curve.points.at(-1)![1]) - 8).toFixed(1)}v16`} strokeWidth="3" />}
        </g>
      ))}
      {own?.lines.map((points, i) => (
        <path key={i} data-own d={line(points)} className="fill-none stroke-foreground/80" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      ))}
      <circle ref={dot} data-dot r="6" className="fill-foreground stroke-raised opacity-0" strokeWidth="2" />
    </svg>
  );
}
