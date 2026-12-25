import { ChevronRight } from "lucide-react";
import { progressText, statusOf } from "./status";
import type { Pathway, Piece } from "./types";

/** One segment per piece, in the map's order. */
export function ProgressBar({ pathway }: { pathway: Pathway }) {
  return (
    <span className="pw-bar" aria-hidden="true">
      {pathway.pieces.map((p) => (
        <i key={p.id} data-status={statusOf(p, pathway)} />
      ))}
    </span>
  );
}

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
  busy?: boolean;
  onToggle: () => void;
  onGo: (piece: Piece) => void;
}) {
  const current = pathway.pieces.find((p) => p.id === pathway.current);
  const next = pathway.pieces.find((p) => p.id === pathway.next);
  const place = current ? ["Now", current.title] : next ? ["Next", next.title] : ["", "You’ve reached the end of this map"];
  return (
    <div className="pw-strip">
      <button className="pw-strip-main" aria-expanded={open} onClick={onToggle}>
        <span className="fa-sr">{pathway.topic + " pathway. "}</span>
        <ProgressBar pathway={pathway} />
        <span className="pw-strip-place">
          {place[0] && <em>{place[0]}</em>} <strong>{place[1]}</strong>
        </span>
        <small>{progressText(pathway)}</small>
        <span className="pw-strip-open">{open ? "Hide map" : "Map"}</span>
        <ChevronRight />
      </button>
      {!current && next && (
        <button className="fa-btn fa-btn-small" disabled={busy} onClick={() => onGo(next)}>
          Start
        </button>
      )}
    </div>
  );
}

/** What is left in the conversation where an earlier map was drawn. */
export function PathwayNote({ text, onOpen }: { text: string; onOpen: () => void }) {
  return (
    <button className="pw-note-line" onClick={onOpen}>
      {text} <ChevronRight />
    </button>
  );
}
