"use client";

// A number that is moved: its line, its ends, and how it plays.
import { useRef } from "react";
import { Pause, Play } from "lucide-react";
import { minus, written } from "@/lib/plot/numbers";
import type { Maths, Slider } from "@/lib/plot/state";
import { sliderOf, stepped } from "@/lib/plot/pad";
import { cn } from "cn";
import { Switch } from "@/components/ui/switch";
import { Entry, numberOf, Pop, Tap, usePadState, usePlot } from "./parts";

const shown = (v: number) => minus(written(v));

export function PlayButton({ id }: { id: string }) {
  const { pad } = usePlot();
  const on = usePadState((s) => s.playing.has(id));
  return (
    <Tap
      className="size-7 rounded-full text-muted-foreground aria-pressed:bg-transparent! pointer-coarse:size-11"
      aria-label={on ? "Pause" : "Play"}
      aria-pressed={on}
      title={on ? "Pause" : "Play"}
      onClick={() => pad.play(id)}
    >
      {on ? <Pause className="size-3.5! fill-current" strokeWidth={0} /> : <Play className="size-3.5! fill-current" strokeWidth={0} />}
    </Tap>
  );
}

export function SliderLine({ row, value, name }: { row: Maths; value: number; name: string }) {
  const { pad } = usePlot();
  const slider = sliderOf(row, value, usePadState((s) => s.reach[row.id]));
  const { min, max, step } = slider;
  const by = step ?? 10 ** Math.floor(Math.log10((max - min) / 100));
  const at = Math.min(max, Math.max(min, value));
  /** The finger that is on it turned out to scroll the list. */
  const scrolls = useRef(false);
  const end = (which: "min" | "max") => (
    <Pop
      name={`Slider for ${name}`}
      align={which === "min" ? "start" : "end"}
      trigger={
        <button
          type="button"
          aria-label={which === "min" ? `From ${shown(min)}` : `To ${shown(max)}`}
          title="Change the slider"
          className="min-w-7 flex-none rounded-[6px] px-1 py-0.5 text-center text-xs text-muted-foreground tabular-nums transition-colors hover:bg-accent hover:text-foreground aria-expanded:bg-accent pointer-coarse:h-11 pointer-coarse:min-w-11 pointer-coarse:text-[13px]"
        >
          {shown(which === "min" ? min : max)}
        </button>
      }
    >
      {() => <Ends slider={slider} onChange={(next) => pad.setSlider(row.id, next)} first={which} />}
    </Pop>
  );
  return (
    <div className="-ml-1 flex items-center gap-1.5 pb-0.5">
      {end("min")}
      <input
        type="range"
        className="plot-slider min-w-0 flex-1 rounded-full outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand"
        style={{ "--share": (at - min) / (max - min), "--line": "var(--brand)" } as React.CSSProperties}
        aria-label={name}
        aria-valuetext={shown(value)}
        min={min}
        max={max}
        step={by}
        value={at}
        onPointerDown={() => ((scrolls.current = false), pad.settle(), pad.play(row.id, false), pad.lead(row.id))}
        onPointerUp={() => pad.settle()}
        onPointerCancel={() => ((scrolls.current = true), pad.unslide(row.id))}
        onTouchEnd={() => (scrolls.current = false)}
        onTouchCancel={() => (scrolls.current = false)}
        onChange={(e) => scrolls.current || pad.slide(row.id, stepped(Number(e.target.value), slider))}
      />
      {end("max")}
    </div>
  );
}

function Ends({ slider, onChange, first }: { slider: Slider; onChange: (slider: Slider) => void; first: "min" | "max" }) {
  const { min, max, step, time = 4, once } = slider;
  const line = "flex items-center justify-between gap-4 text-[13px] whitespace-nowrap";
  const number = (label: string, value: number | undefined, valid: (v: number) => boolean, set: (v?: number) => void, more: { focus?: boolean; placeholder?: string; unit?: string } = {}) => (
    <label className={line}>
      {label}
      <span className="flex items-center gap-1.5">
        <Entry
          label={label}
          className="w-20 text-right tabular-nums"
          inputMode="decimal"
          autoFocus={more.focus}
          placeholder={more.placeholder}
          value={value === undefined ? "" : shown(value)}
          valid={(text) => (!text.trim() && !!more.placeholder) || (numberOf(text) !== undefined && valid(numberOf(text)!))}
          onChange={(text) => set(numberOf(text))}
        />
        <span className={cn("w-4 text-muted-foreground", !more.unit && "hidden")}>{more.unit}</span>
      </span>
    </label>
  );
  return (
    <div className="flex w-[214px] flex-col gap-2">
      {number("From", min, (v) => v < max, (v) => onChange({ ...slider, min: v! }), { focus: first === "min" })}
      {number("To", max, (v) => v > min, (v) => onChange({ ...slider, max: v! }), { focus: first === "max" })}
      {number("Step", step, (v) => v > 0 && v <= max - min, (v) => onChange({ ...slider, step: v }), { placeholder: "Any" })}
      <div className="-mx-3 border-t" />
      {number("One way takes", time, (v) => v >= 0.2 && v <= 120, (v) => onChange({ ...slider, time: v }), { unit: "s" })}
      <label className={cn(line, "min-h-8 pointer-coarse:min-h-11")}>
        Play once
        <Switch checked={!!once} onCheckedChange={(on) => onChange({ ...slider, once: on || undefined })} />
      </label>
    </div>
  );
}
