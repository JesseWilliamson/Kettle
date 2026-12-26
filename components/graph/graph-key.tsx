import { cn } from "cn";
import { bands, greys, type GraphSettings } from "@/lib/graph-data";

/** What the dots' colours, or their lightness, say about recall. `compact` is inside a sheet. */
export function GraphKey({ o, theme, compact }: { o: GraphSettings; theme: "light" | "dark"; compact: boolean }) {
  const mark = "size-[9px] flex-none rounded-full";
  const label = "How well you know it";
  if (o.recall)
    return (
      <ul
        aria-label={label}
        className={cn("text-(--graph-muted)", compact ? "mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px]" : "grid gap-[5px]")}
      >
        {bands.map(({ band, color, label }) => (
          <li key={band} className="flex items-center gap-2">
            <i className={cn(mark, "bg-(--graph-node)")} style={{ background: color }} />
            {label}
          </li>
        ))}
      </ul>
    );
  const steps = greys(theme).filter((_, i) => i % 10 === 0);
  return (
    <ul
      aria-label={label}
      className={cn("grid text-(--graph-muted)", compact ? "mt-1 mb-2 gap-2.5 text-[13px]" : "w-[176px] gap-2")}
    >
      <li className="grid gap-[5px]">
        <i className="h-[7px] rounded-full" style={{ background: `linear-gradient(to right, ${steps})` }} />
        <span className="flex justify-between">
          <span>Hardly known</span> <span>Well known</span>
        </span>
      </li>
      <li className="flex items-center gap-2">
        <i className={cn(mark, "border-[1.5px] border-(--graph-node)")} />
        Not tested yet
      </li>
    </ul>
  );
}
