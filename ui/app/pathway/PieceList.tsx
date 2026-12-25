import { StatusIcon } from "./StatusIcon";
import { joined, needsOf, statusOf, statusWords } from "./status";
import type { Pathway } from "./types";

/**
 * The map as a list: the same pieces, states and prerequisites. It stands in
 * for the map while Mermaid loads or if it can't.
 */
export function PieceList({ pathway, selected, onSelect }: { pathway: Pathway; selected?: string | null; onSelect: (id: string) => void }) {
  return (
    <ol className="pw-list" aria-label={"Pieces of " + pathway.topic}>
      {pathway.pieces.map((piece) => {
        const status = statusOf(piece, pathway);
        const needs = needsOf(piece, pathway);
        return (
          <li key={piece.id}>
            <button
              data-status={status}
              aria-pressed={selected === undefined ? undefined : selected === piece.id}
              aria-current={status === "current" ? "step" : undefined}
              onClick={() => onSelect(piece.id)}
            >
              <StatusIcon status={status} />
              <span>
                <strong>{piece.title}</strong>
                <small>
                  {statusWords[status]}
                  {needs.length > 0 && " · builds on " + joined(needs.map((n) => n.title))}
                </small>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
