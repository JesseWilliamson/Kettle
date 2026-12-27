import { cn } from "cn";
import { bands, greys } from "@/lib/graph-data";

/** What the dots' lightness, or their colours, say about recall. `compact` is inside a sheet. */
export function GraphKey({ by, theme, compact }: { by: "lightness" | "colour"; theme: "light" | "dark"; compact: boolean }) {
  // From one grey to the next, or from one band to the next without a transition.
  const scale =
    by === "lightness"
      ? greys(theme).filter((_, i) => i % 10 === 0)
      : bands.map(({ color }, i) => `${color} 0 ${((i + 1) * 100) / bands.length}%`);
  return (
    <div
      role="img"
      aria-label="How well you know it, from hardly known to well known"
      className={cn(
        "flex items-center gap-2 whitespace-nowrap text-(--graph-dim)",
        compact ? "mt-1 mb-3 text-[13px]" : "graph-veil h-[22px] rounded-lg px-[5px] text-[11.5px] tracking-[0.005em]",
      )}
    >
      Hardly known
      <i
        className={cn("h-[5px] rounded-full", compact ? "flex-1" : "w-16")}
        style={{ background: `linear-gradient(to right, ${scale})` }}
      />
      Well known
    </div>
  );
}
