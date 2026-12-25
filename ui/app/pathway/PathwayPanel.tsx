"use client";
import { useState, type ComponentProps } from "react";
import { List, Waypoints, X } from "lucide-react";
import type { Mermaid } from "./diagram";
import { PathwayMap } from "./PathwayMap";
import { PieceDetails, type Related } from "./PieceDetails";
import { PieceList } from "./PieceList";
import { StatusIcon } from "./StatusIcon";
import { progressText, statusOf, statusWords, type Status } from "./status";
import type { Pathway, Piece } from "./types";

const legendOrder: Status[] = ["current", "shown", "working", "new", "known", "skipped"];

/**
 * The full map with the chosen piece beside it. The caller decides where it
 * goes: a side panel on wide screens, a dialog on narrow ones.
 */
export function PathwayPanel({
  pathway,
  load,
  selected,
  relatedTo,
  onSelect,
  onClose,
  ...actions
}: {
  pathway: Pathway;
  load?: () => Promise<Mermaid>;
  /** The piece whose details are open; the current or next piece if it is gone or unset. */
  selected: string | null;
  relatedTo: (piece: Piece) => Related[];
  onSelect: (id: string) => void;
  onClose: () => void;
} & Pick<ComponentProps<typeof PieceDetails>, "busy" | "onGo" | "onMark" | "onOpenProposition">) {
  const [asList, setAsList] = useState(false);
  const piece =
    pathway.pieces.find((p) => p.id === selected) ??
    pathway.pieces.find((p) => p.id === (pathway.current ?? pathway.next)) ??
    pathway.pieces[0];
  const present = new Set(pathway.pieces.map((p) => statusOf(p, pathway)));
  return (
    <div className="pw-panel">
      <header>
        <div>
          <h2>{pathway.topic}</h2>
          <p>{progressText(pathway)}</p>
        </div>
        <button className="fa-icon-btn" aria-label={asList ? "Show as a map" : "Show as a list"} title={asList ? "Show as a map" : "Show as a list"} onClick={() => setAsList(!asList)}>
          {asList ? <Waypoints /> : <List />}
        </button>
        <button className="fa-icon-btn" aria-label="Close map" title="Close map" onClick={onClose}>
          <X />
        </button>
      </header>
      <div className="pw-panel-map">
        {asList ? (
          <PieceList pathway={pathway} selected={piece.id} onSelect={onSelect} />
        ) : (
          <PathwayMap pathway={pathway} load={load} narrow selected={piece.id} onSelect={onSelect} />
        )}
      </div>
      {!asList && (
        <ul className="pw-legend" aria-hidden="true">
          {legendOrder
            .filter((s) => present.has(s))
            .map((s) => (
              <li key={s}>
                <StatusIcon status={s} /> {s === "known" ? "You know this" : statusWords[s]}
              </li>
            ))}
        </ul>
      )}
      <PieceDetails key={piece.id} pathway={pathway} piece={piece} related={relatedTo(piece)} onSelect={onSelect} {...actions} />
    </div>
  );
}
