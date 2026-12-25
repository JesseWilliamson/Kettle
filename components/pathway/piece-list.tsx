import { joined, needsOf, statusOf, statusWords } from "@/lib/pathway";
import type { Pathway } from "@/lib/schema/pathway";
import { StatusIcon } from "./status-icon";

/**
 * The map as a list: the same pieces, states and prerequisites. It stands in
 * for the map while Mermaid loads or if it can't.
 */
export function PieceList({ pathway, selected, onSelect }: { pathway: Pathway; selected?: string | null; onSelect: (id: string) => void }) {
  return (
    <ol className="p-1.5" aria-label={"Pieces of " + pathway.topic}>
      {pathway.pieces.map((piece) => {
        const status = statusOf(piece, pathway);
        const needs = needsOf(piece, pathway);
        return (
          <li key={piece.id}>
            <button
              className="flex min-h-11 w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-accent aria-pressed:bg-secondary"
              aria-pressed={selected === undefined ? undefined : selected === piece.id}
              aria-current={status === "current" ? "step" : undefined}
              onClick={() => onSelect(piece.id)}
            >
              <StatusIcon status={status} className="mt-0.5" />
              <span className="min-w-0 text-[12.5px] text-muted-foreground">
                <strong
                  className={
                    "block text-[13.5px] font-[550] wrap-anywhere " + (status === "skipped" ? "line-through" : "text-foreground")
                  }
                >
                  {piece.title}
                </strong>
                {statusWords[status]}
                {needs.length > 0 && " · builds on " + joined(needs.map((n) => n.title))}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
