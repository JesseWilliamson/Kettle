import type { ReactNode } from "react";
import { ArrowRight, Check, SkipForward, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { joined, leadsTo, missingFor, needsOf, statusOf, statusWords } from "@/lib/pathway";
import type { Mark, Pathway, Piece } from "@/lib/schema/pathway";
import { StatusIcon } from "./status-icon";

export type Related = { id: string; name: string; statement: string };
export type PieceActions = {
  /** A reply is on its way, so nothing can be sent yet. */
  busy: boolean;
  onGo: (piece: Piece) => void;
  onMark: (piece: Piece, mark: Mark | null) => void;
  onOpenProposition: (id: string) => void;
};

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mt-3">
      <dt className="mb-1.5 text-[12.5px] text-muted-foreground">{label}</dt>
      <dd className="flex flex-wrap gap-1.5">{children}</dd>
    </div>
  );
}
function Pieces({ label, pieces, onSelect }: { label: string; pieces: Piece[]; onSelect: (id: string) => void }) {
  if (!pieces.length) return null;
  return (
    <Fact label={label}>
      {pieces.map((p) => (
        <Button
          key={p.id}
          variant="chip"
          size="chip"
          className="h-auto min-h-7 py-1 text-left whitespace-normal pointer-coarse:min-h-9"
          onClick={() => onSelect(p.id)}
        >
          {p.title}
        </Button>
      ))}
    </Fact>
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
}: PieceActions & { pathway: Pathway; piece: Piece; related: Related[]; onSelect: (id: string) => void }) {
  const status = statusOf(piece, pathway);
  const missing = missingFor(piece, pathway);
  const note = "mt-2 text-[13px] text-pretty text-muted-foreground";
  return (
    <section className="flex-none px-[18px] pt-4 pb-[max(18px,env(safe-area-inset-bottom))]" aria-label={piece.title}>
      <p className="mb-1.5 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
        <StatusIcon status={status} />
        {statusWords[status]}
      </p>
      <h3 className="mb-1 text-lg font-semibold tracking-[-0.01em] wrap-anywhere">{piece.title}</h3>
      <p className="text-sm leading-normal text-pretty">{piece.goal}</p>
      {piece.because && <p className="mt-2.5 border-l-2 border-ok pl-2.5 text-sm text-muted-foreground">{piece.because}</p>}
      {status === "known" && <p className={note}>A quick question may come up later to check it.</p>}
      {!!missing.length && status !== "shown" && (
        <p className={note}>
          {status === "current" ? "This" : "You can start here, but it"} builds on {joined(missing.map((p) => p.title))}, which you haven’t shown yet.
        </p>
      )}
      <div className="mt-3.5 flex flex-wrap gap-2 pointer-coarse:*:min-h-11">
        {status !== "current" && (
          <Button disabled={busy} title={busy ? "Wait for the reply to finish" : undefined} onClick={() => onGo(piece)}>
            {status === "shown" ? "Go over this again" : "Work on this"} <ArrowRight />
          </Button>
        )}
        {status === "known" || status === "skipped" ? (
          <Button variant="outline" onClick={() => onMark(piece, null)}>
            <Undo2 /> {status === "known" ? "I’m not sure of it" : "Put it back"}
          </Button>
        ) : (
          status !== "shown" && (
            <>
              <Button variant="outline" onClick={() => onMark(piece, "known")}>
                <Check /> I know this already
              </Button>
              <Button variant="outline" onClick={() => onMark(piece, "skipped")}>
                <SkipForward /> Skip
              </Button>
            </>
          )
        )}
      </div>
      <dl>
        <Pieces label="Builds on" pieces={needsOf(piece, pathway)} onSelect={onSelect} />
        <Pieces label="Leads to" pieces={leadsTo(piece, pathway)} onSelect={onSelect} />
        {piece.partOfTitle && <Fact label="Part of">{piece.partOfTitle}</Fact>}
        {!!related.length && (
          <Fact label="In your graph">
            {related.map((n) => (
              <button key={n.id} className="fa-cite" title={n.statement} onClick={() => onOpenProposition(n.id)}>
                {n.name}
              </button>
            ))}
          </Fact>
        )}
      </dl>
    </section>
  );
}
