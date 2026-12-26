"use client";

import { useRef } from "react";
import { List, Waypoints, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Pathway, Piece } from "@/lib/schema/pathway";
import type { Size } from "@/lib/pathway-window";
import { PathwayMap } from "./pathway-map";
import { PieceDetails, type PieceActions, type Related } from "./piece-details";
import { PieceList } from "./piece-list";

export function ListButton({ asList, onChange }: { asList: boolean; onChange: (asList: boolean) => void }) {
  const other = asList ? "Show as a map" : "Show as a list";
  return (
    <Button variant="ghost" size="icon" aria-label={other} title={other} onClick={() => onChange(!asList)}>
      {asList ? <Waypoints /> : <List />}
    </Button>
  );
}

/** The map or the list, with the chosen piece under it. The map keeps part of the height. */
export function PathwayBody({
  pathway,
  piece,
  asList,
  height,
  relatedTo,
  onSelect,
  onDrawn,
  ...actions
}: PieceActions & {
  pathway: Pathway;
  piece?: Piece;
  asList: boolean;
  /** What the whole map needs. */
  height: number;
  relatedTo: (piece: Piece) => Related[];
  onSelect: (id?: string) => void;
  onDrawn?: (size: Size) => void;
}) {
  const map = useRef<HTMLDivElement>(null);
  return (
    <>
      <div ref={map} className="min-h-[150px] overflow-auto border-t bg-background" style={{ flex: `1 1 ${height}px` }}>
        {asList ? (
          <PieceList pathway={pathway} selected={piece?.id ?? null} onSelect={onSelect} />
        ) : (
          <PathwayMap pathway={pathway} selected={piece?.id} onSelect={onSelect} onDrawn={onDrawn} />
        )}
      </div>
      {piece && (
        <div className="relative max-h-[290px] min-h-0 flex-initial overflow-y-auto overscroll-contain border-t">
          <Button
            variant="ghost"
            size="icon"
            className="absolute top-2 right-2 size-7 pointer-coarse:size-11"
            aria-label="Close details"
            title="Close details"
            onClick={() => {
              // Back to the piece it was opened from.
              map.current?.querySelector<SVGElement | HTMLElement>("[data-selected], [aria-pressed=true]")?.focus({ preventScroll: true });
              onSelect(undefined);
            }}
          >
            <X />
          </Button>
          <PieceDetails key={piece.id} pathway={pathway} piece={piece} related={relatedTo(piece)} onSelect={onSelect} {...actions} />
        </div>
      )}
    </>
  );
}
