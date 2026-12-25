import { ArrowRight, Check, SkipForward, Undo2 } from "lucide-react";
import { StatusIcon } from "./StatusIcon";
import { joined, leadsTo, missingFor, needsOf, statusOf, statusWords } from "./status";
import type { Mark, Pathway, Piece } from "./types";

export type Related = { id: string; name: string; statement: string };

function Links({ label, pieces, onSelect }: { label: string; pieces: Piece[]; onSelect: (id: string) => void }) {
  if (!pieces.length) return null;
  return (
    <div className="pw-fact">
      <dt>{label}</dt>
      <dd>
        {pieces.map((p) => (
          <button key={p.id} className="fa-chip-btn" onClick={() => onSelect(p.id)}>
            {p.title}
          </button>
        ))}
      </dd>
    </div>
  );
}

export function PieceDetails({
  pathway,
  piece,
  related,
  busy,
  onSelect,
  onGo,
  onMark,
  onOpenProposition,
}: {
  pathway: Pathway;
  piece: Piece;
  related: Related[];
  /** A reply is on its way, so nothing can be sent yet. */
  busy?: boolean;
  onSelect: (id: string) => void;
  onGo: (piece: Piece) => void;
  onMark: (piece: Piece, mark: Mark | null) => void;
  onOpenProposition: (id: string) => void;
}) {
  const status = statusOf(piece, pathway);
  const missing = missingFor(piece, pathway);
  return (
    <section className="pw-piece" aria-label={piece.title}>
      <p className="pw-piece-status" data-status={status}>
        <StatusIcon status={status} />
        {statusWords[status]}
      </p>
      <h3>{piece.title}</h3>
      <p className="pw-goal">{piece.goal}</p>
      {piece.because && <p className="pw-because">{piece.because}</p>}
      {status === "known" && <p className="pw-note">A quick question may come up later to check it.</p>}
      {!!missing.length && status !== "shown" && (
        <p className="pw-note">
          {status === "current" ? "This" : "You can start here, but it"} builds on {joined(missing.map((p) => p.title))}, which you haven’t shown yet.
        </p>
      )}
      <div className="pw-actions">
        {status !== "current" && (
          <button className="fa-btn fa-btn-primary" disabled={busy} title={busy ? "Wait for the reply to finish" : undefined} onClick={() => onGo(piece)}>
            {status === "shown" ? "Go over this again" : "Work on this"} <ArrowRight />
          </button>
        )}
        {status === "known" || status === "skipped" ? (
          <button className="fa-btn" onClick={() => onMark(piece, null)}>
            <Undo2 /> {status === "known" ? "I’m not sure of it" : "Put it back"}
          </button>
        ) : (
          status !== "shown" && (
            <>
              <button className="fa-btn" onClick={() => onMark(piece, "known")}>
                <Check /> I know this already
              </button>
              <button className="fa-btn" onClick={() => onMark(piece, "skipped")}>
                <SkipForward /> Skip
              </button>
            </>
          )
        )}
      </div>
      <dl>
        <Links label="Builds on" pieces={needsOf(piece, pathway)} onSelect={onSelect} />
        <Links label="Leads to" pieces={leadsTo(piece, pathway)} onSelect={onSelect} />
        {piece.partOfTitle && (
          <div className="pw-fact">
            <dt>Part of</dt>
            <dd>{piece.partOfTitle}</dd>
          </div>
        )}
        {!!related.length && (
          <div className="pw-fact">
            <dt>In your graph</dt>
            <dd>
              {related.map((n) => (
                <button key={n.id} className="fa-cite" title={n.statement} onClick={() => onOpenProposition(n.id)}>
                  {n.name}
                </button>
              ))}
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}
