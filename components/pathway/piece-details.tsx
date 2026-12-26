import type { ReactNode } from "react";
import { ArrowRight, Check, SkipForward, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { joined, missingFor, statusOf, statusWords } from "@/lib/pathway";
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

/** The person's own word on a piece. The button that gives it also takes it back, so the pointer and the focus stay on it. */
const marks = [
  { mark: "known", Icon: Check, label: "I know this already", undo: "I’m not sure of it", span: "col-span-2" },
  { mark: "skipped", Icon: SkipForward, label: "Skip", undo: "Put it back", span: "col-span-1" },
] as const;

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mt-4">
      <dt className="mb-1.5 text-[12.5px] text-muted-foreground">{label}</dt>
      <dd className="flex flex-wrap gap-1.5">{children}</dd>
    </div>
  );
}

/**
 * What a piece is about, and at the foot what can be done with it. Only the text
 * scrolls, so the buttons are always in reach and at one place for every piece.
 * In a window too low for its title and a line of text, the panel scrolls too.
 */
export function PieceDetails({
  pathway,
  piece,
  related,
  busy,
  onClose,
  onGo,
  onMark,
  onOpenProposition,
}: PieceActions & { pathway: Pathway; piece: Piece; related: Related[]; onClose: () => void }) {
  const status = statusOf(piece, pathway);
  const missing = missingFor(piece, pathway);
  const note = "mt-2.5 text-[13px] text-pretty text-muted-foreground";
  return (
    <section className="flex min-h-0 flex-auto flex-col overflow-y-auto overscroll-contain" aria-label={piece.title}>
      {/* The × is in line with the one that closes the map. */}
      <div className="flex items-center justify-between pt-[9px] pr-[13px] pl-[18px] max-sm:pr-2.5 pointer-coarse:pt-1 pointer-coarse:pr-1.5">
        <p className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
          <StatusIcon status={status} />
          {statusWords[status]}
        </p>
        <Button variant="ghost" size="icon" className="size-7 pointer-coarse:size-11" aria-label="Close details" title="Close details" onClick={onClose}>
          <X />
        </Button>
      </div>
      {/* In the sheet, text that goes on fades out above the buttons. */}
      <div className="min-h-17 flex-auto scroll-pb-5 overflow-y-auto px-[18px] pb-5 -outline-offset-2 wrap-anywhere max-md:[mask-image:linear-gradient(#000_calc(100%-20px),transparent)]">
        <h3 className="mb-1 text-lg font-semibold tracking-[-0.01em]">{piece.title}</h3>
        <p className="text-sm leading-normal text-pretty">{piece.goal}</p>
        {piece.because && <p className="mt-3 border-l-2 border-ok pl-2.5 text-sm text-muted-foreground">{piece.because}</p>}
        {status === "known" && <p className={note}>A quick question may come up later to check it.</p>}
        {!!missing.length && status !== "shown" && (
          <p className={note}>
            {status === "current" ? "This" : "You can start here, but it"} builds on {joined(missing.map((p) => p.title))}, which you haven’t shown yet.
          </p>
        )}
        <dl>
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
      </div>
      <div className="grid grid-cols-3 gap-2 px-[18px] pt-1 pb-[max(18px,env(safe-area-inset-bottom))] md:border-t md:pt-[18px] pointer-coarse:*:min-h-11">
        {status !== "current" && (
          <Button
            // Nothing is left to do on a shown piece, so nothing stands out.
            variant={status === "shown" ? "outline" : "default"}
            className="col-span-full"
            disabled={busy}
            title={busy ? "Wait for the reply to finish" : undefined}
            onClick={() => onGo(piece)}
          >
            {status === "shown" ? "Go over this again" : "Work on this"} <ArrowRight />
          </Button>
        )}
        {status !== "shown" &&
          marks.map(
            ({ mark, Icon, label, undo, span }) =>
              (!piece.mark || piece.mark === mark) && (
                <Button key={mark} variant="outline" className={piece.mark ? "col-span-full" : span} onClick={() => onMark(piece, piece.mark ? null : mark)}>
                  {piece.mark ? <Undo2 /> : <Icon />} {piece.mark ? undo : label}
                </Button>
              ),
          )}
      </div>
    </section>
  );
}
