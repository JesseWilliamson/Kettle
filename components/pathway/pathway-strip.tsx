import { cn } from "cn";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { progressText, statusOf, type Status } from "@/lib/pathway";
import type { Pathway, Piece } from "@/lib/schema/pathway";

const segment: Record<Status, string> = {
  new: "bg-input",
  working: "bg-faint",
  current: "-my-0.5 h-2.5 bg-brand",
  shown: "bg-ok",
  known: "bg-[repeating-linear-gradient(135deg,var(--faint)_0_2px,transparent_2px_4px)]",
  skipped: "my-0.5 h-0.5 bg-input",
};

/**
 * Where you are, always in sight under the chat's header. Opens the map. When
 * no piece is being worked on, it offers the next one.
 */
export function PathwayStrip({
  pathway,
  open,
  busy,
  onToggle,
  onGo,
}: {
  pathway: Pathway;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onGo: (piece: Piece) => void;
}) {
  const current = pathway.pieces.find((p) => p.id === pathway.current);
  const next = pathway.pieces.find((p) => p.id === pathway.next);
  const place = current ? ["Now", current.title] : next ? ["Next", next.title] : ["", "You’ve reached the end of this map"];
  return (
    <div className="flex flex-none items-center gap-2 border-y px-3 max-sm:px-1.5">
      <button
        className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-2 text-left text-sm focus-visible:-outline-offset-2 max-sm:gap-2"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="sr-only">{pathway.topic} pathway. </span>
        <span className="flex w-[clamp(56px,14%,120px)] flex-none items-center gap-0.5" aria-hidden="true">
          {pathway.pieces.map((p) => (
            <i key={p.id} className={cn("h-1.5 flex-1 rounded-xs transition-colors duration-[240ms]", segment[statusOf(p, pathway)])} />
          ))}
        </span>
        <span className="min-w-0 flex-1 truncate">
          {place[0] && <span className="mr-1 text-muted-foreground">{place[0]} </span>}
          <strong className="font-semibold">{place[1]} </strong>
        </span>
        <small className="text-[12.5px] whitespace-nowrap text-muted-foreground tabular-nums">{progressText(pathway)}</small>
        <span className="flex items-center gap-1 text-[13px] font-[550] whitespace-nowrap text-brand-ink">
          <span className="max-sm:sr-only"> {open ? "Hide map" : "Map"}</span>
          <ChevronRight className={cn("size-3.5 transition-transform duration-[160ms]", open && "rotate-180")} />
        </span>
      </button>
      {!current && next && (
        <Button variant="outline" size="sm" disabled={busy} onClick={() => onGo(next)}>
          Start
        </Button>
      )}
    </div>
  );
}
