"use client";

import type { ReactNode } from "react";
import type { NoteEditor } from "./engine";
import { Float } from "./float";
import { useUI } from "./overlays";

/** Beside the words that are disputed, once they are pressed. */
export default function ClaimCard({ editor, children }: { editor: NoteEditor; children: (id: string) => ReactNode }) {
  const claim = useUI(editor, (s) => s.claim);
  useUI(editor, (s) => (s.claim ? s.version : 0));
  const inside = claim && claim.at() && children(claim.id);
  if (!inside) return null;
  return (
    <Float key={claim.id} at={claim.at} onLeave={() => editor.ui.setState({ claim: null })} role="dialog" aria-label="Disputed claim">
      <div className="w-[min(360px,calc(100vw-18px))] p-3.5">{inside}</div>
    </Float>
  );
}
