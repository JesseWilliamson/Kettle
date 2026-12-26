import { cn } from "cn";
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
 * Where you are, always in sight under the chat's header. The bar and the piece's
 * title are one button that opens the map. When no piece is being worked on, it
 * offers the next one.
 */
export function PathwayStrip({
  pathway,
  busy,
  onOpen,
  onGo,
}: {
  pathway: Pathway;
  busy: boolean;
  onOpen: () => void;
  onGo: (piece: Piece) => void;
}) {
  const current = pathway.pieces.find((p) => p.id === pathway.current);
  const next = pathway.pieces.find((p) => p.id === pathway.next);
  const place = current ? ["Now", current.title] : next ? ["Next", next.title] : ["", "You’ve reached the end of this map"];
  return (
    <div className="flex h-[46px] flex-none items-center gap-2 border-y px-3 max-sm:gap-0 max-sm:px-1.5">
      <button
        className="flex h-9 min-w-0 items-center gap-3 rounded-lg px-2 text-left text-sm transition-colors duration-120 hover:bg-accent max-sm:gap-2 pointer-coarse:h-11"
        aria-haspopup="dialog"
        title="Open the map"
        onClick={onOpen}
      >
        <span className="sr-only">Open the map of {pathway.topic}. </span>
        <span className="flex w-[120px] flex-none max-sm:w-14 items-center gap-0.5" aria-hidden="true">
          {pathway.pieces.map((p) => (
            <i key={p.id} className={cn("h-1.5 flex-1 rounded-xs transition-colors duration-[240ms]", segment[statusOf(p, pathway)])} />
          ))}
        </span>
        <span className="min-w-0 truncate">
          {place[0] && <span className="mr-1 text-muted-foreground">{place[0]} </span>}
          <strong className="font-semibold">{place[1]} </strong>
        </span>
      </button>
      <small className="ml-auto px-2 text-[12.5px] whitespace-nowrap text-muted-foreground tabular-nums">{progressText(pathway)}</small>
      {!current && next && (
        <Button variant="outline" size="sm" disabled={busy} onClick={() => onGo(next)}>
          Start
        </Button>
      )}
    </div>
  );
}
