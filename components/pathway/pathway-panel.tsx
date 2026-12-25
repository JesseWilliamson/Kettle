"use client";

import { useState } from "react";
import { List, Waypoints, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { progressText, statusOf, statusWords, type Status } from "@/lib/pathway";
import type { Pathway, Piece } from "@/lib/schema/pathway";
import { PathwayMap } from "./pathway-map";
import { PieceDetails, type PieceActions, type Related } from "./piece-details";
import { PieceList } from "./piece-list";
import { StatusIcon } from "./status-icon";

const legendOrder: Status[] = ["current", "shown", "working", "new", "known", "skipped"];

/** The full map with the chosen piece under it. */
export function PathwayPanel({
  pathway,
  selected,
  relatedTo,
  onSelect,
  onClose,
  ...actions
}: PieceActions & {
  pathway: Pathway;
  /** The piece whose details are open; the current or next piece if it is gone or unset. */
  selected?: string;
  relatedTo: (piece: Piece) => Related[];
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const [asList, setAsList] = useState(false);
  const find = (id?: string | null) => pathway.pieces.find((p) => p.id === id);
  const piece = find(selected) ?? find(pathway.current ?? pathway.next) ?? pathway.pieces[0];
  const present = new Set(pathway.pieces.map((p) => statusOf(p, pathway)));
  const other = asList ? "Show as a map" : "Show as a list";
  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto overscroll-contain bg-background">
      <header className="flex flex-none items-center gap-0.5 py-2.5 pr-2.5 pl-[18px]">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold wrap-anywhere">{pathway.topic}</h2>
          <p className="text-[13px] text-muted-foreground">{progressText(pathway)}</p>
        </div>
        <Button variant="ghost" size="icon" aria-label={other} title={other} onClick={() => setAsList(!asList)}>
          {asList ? <Waypoints /> : <List />}
        </Button>
        <Button variant="ghost" size="icon" aria-label="Close map" title="Close map" onClick={onClose}>
          <X />
        </Button>
      </header>
      <div className="mx-3 min-h-[280px] flex-[1_0_280px] overflow-auto rounded-xl border bg-sidebar/60">
        {asList ? (
          <PieceList pathway={pathway} selected={piece.id} onSelect={onSelect} />
        ) : (
          <PathwayMap pathway={pathway} narrow selected={piece.id} onSelect={onSelect} />
        )}
      </div>
      {!asList && (
        <ul className="mx-[18px] mt-2.5 flex flex-none flex-wrap gap-x-3.5 gap-y-1 text-xs text-muted-foreground" aria-hidden="true">
          {legendOrder
            .filter((s) => present.has(s))
            .map((s) => (
              <li key={s} className="flex items-center gap-[5px]">
                <StatusIcon status={s} className="size-[13px]" /> {s === "known" ? "You know this" : statusWords[s]}
              </li>
            ))}
        </ul>
      )}
      <PieceDetails key={piece.id} pathway={pathway} piece={piece} related={relatedTo(piece)} onSelect={onSelect} {...actions} />
    </div>
  );
}
