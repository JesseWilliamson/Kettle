"use client";

import { useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { List, Waypoints, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { VoiceIndicator } from "@/components/voice/voice-button";
import { progressText } from "@/lib/pathway";
import type { Pathway, Piece } from "@/lib/schema/pathway";
import { PathwayMap } from "./pathway-map";
import { PieceDetails, type PieceActions, type Related } from "./piece-details";
import { PieceList } from "./piece-list";

/** The large map or the list, with the chosen piece beside it, or under it in a sheet. */
export function PathwayBody({
  pathway,
  piece,
  sheet,
  title,
  close,
  relatedTo,
  onSelect,
  ...actions
}: PieceActions & {
  pathway: Pathway;
  piece?: Piece;
  sheet: boolean;
  title: ReactNode;
  close: ReactNode;
  relatedTo: (piece: Piece) => Related[];
  onSelect: (id?: string) => void;
}) {
  const map = useRef<HTMLDivElement>(null);
  const [asList, setAsList] = useState(false);
  const other = asList ? "Show as a map" : "Show as a list";
  return (
    <>
      <header className="flex flex-none items-center gap-0.5 border-b py-2.5 pr-2.5 pl-[18px]">
        <div className="min-w-0 flex-1">
          {title}
          <p className="text-[13px] text-muted-foreground">{progressText(pathway)}</p>
        </div>
        {/* The voice row is behind this. */}
        <VoiceIndicator covers className="mr-1" />
        <Button variant="ghost" size="icon" aria-label={other} title={other} onClick={() => setAsList(!asList)}>
          {asList ? <Waypoints /> : <List />}
        </Button>
        {close}
      </header>
      <div className={cn("flex min-h-0 flex-1", sheet && "flex-col")}>
        <div ref={map} className="min-h-[150px] min-w-0 flex-1 overflow-auto">
          {asList ? (
            <PieceList pathway={pathway} selected={piece?.id ?? null} onSelect={onSelect} />
          ) : (
            <PathwayMap pathway={pathway} narrow={sheet} selected={piece?.id} onSelect={onSelect} />
          )}
        </div>
        {piece && (
          <div className={cn("relative overflow-y-auto overscroll-contain bg-sidebar", sheet ? "max-h-[55%] flex-none border-t" : "w-[340px] flex-none border-l")}>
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
      </div>
    </>
  );
}
