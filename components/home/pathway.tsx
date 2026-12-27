"use client";

// A pathway on the app's own map, with the details of the chosen piece. Its
// buttons work, on this copy only.
import { useState } from "react";
import { cn } from "cn";
import { PathwayMap } from "@/components/pathway/pathway-map";
import { PieceDetails } from "@/components/pathway/piece-details";
import { PieceList } from "@/components/pathway/piece-list";
import { isDone, missingFor } from "@/lib/pathway";
import type { Pathway as Data, Piece } from "@/lib/schema/pathway";
import { Near } from "./live";

const example: Data = {
  topic: "Why music sounds in tune",
  shown: 2,
  total: 8,
  current: "parts",
  next: "parts",
  pieces: [
    {
      id: "sound", title: "What a sound is", needs: [], state: "shown",
      goal: "Say what reaches your ear when a string is plucked, and what makes a note high or low.",
      because: "You said that the string pushes the air to and fro, and that a faster one sounds higher.",
    },
    {
      id: "octave", title: "Octaves", needs: ["sound"], state: "shown",
      goal: "Explain what makes one note an octave above another.",
      because: "You worked out that half a string swings twice as fast, and what that sounds like.",
    },
    { id: "parts", title: "Many notes in one string", needs: ["sound"], state: "working", goal: "Say which higher notes are hidden in a single plucked string." },
    { id: "fit", title: "Notes that fit together", needs: ["octave", "parts"], state: "new", goal: "Explain why two notes fit when one swings three times while the other swings twice." },
    { id: "beats", title: "When two strings disagree", needs: ["parts"], state: "new", goal: "Tune two strings by listening for the beats between them." },
    { id: "scale", title: "A scale made of fifths", needs: ["fit"], state: "new", goal: "Build a whole scale by going up in fifths." },
    { id: "gap", title: "The gap that won’t close", needs: ["scale"], state: "new", goal: "Show that twelve fifths overshoot seven octaves by a little." },
    { id: "piano", title: "How a piano is tuned", needs: ["gap", "beats"], state: "new", goal: "Explain what a piano tuner does with that gap, and what it costs." },
  ],
};

export function Pathway({ map, details }: { /** Classes that place the two. */ map: string; details: string }) {
  const [pathway, setPathway] = useState(example);
  const [chosen, choose] = useState("octave");
  const piece = pathway.pieces.find((p) => p.id === chosen)!;
  const change = (id: string, patch: Partial<Piece>) => {
    const next = { ...pathway, pieces: pathway.pieces.map((p) => (p.id === id ? { ...p, ...patch } : p)) };
    // Done with the one being worked on: go on to the first that is open.
    if (id === pathway.current && patch.mark) next.current = next.pieces.find((p) => !isDone(p) && !missingFor(p, next).length)?.id ?? null;
    setPathway(next);
  };
  return (
    <>
      <div className={map}>
        <i className="map" aria-hidden="true" />
        <Near
          until={
            <div className="absolute inset-0 overflow-hidden noscript:overflow-y-auto">
              <PieceList pathway={pathway} selected={chosen} onSelect={choose} />
            </div>
          }
        >
          <PathwayMap pathway={pathway} narrow={false} still selected={chosen} onSelect={choose} />
        </Near>
      </div>
      {/* It is a part of the page here, so there is nothing to close. */}
      <div className={cn(details, "[&_[aria-label='Close_details']]:invisible")}>
        <PieceDetails
          key={chosen}
          pathway={pathway}
          piece={piece}
          related={[]}
          busy={false}
          onClose={() => {}}
          onGo={({ id }) => setPathway({ ...pathway, current: id })}
          onMark={({ id }, mark) => change(id, { mark: mark ?? undefined })}
          onOpenProposition={() => {}}
        />
      </div>
    </>
  );
}
