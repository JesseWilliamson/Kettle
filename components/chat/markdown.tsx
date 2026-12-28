"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { usePhrases } from "@/components/speech/phrase";
import { toast } from "@/components/toaster";
import { render } from "@/lib/markdown";
import { morph } from "@/lib/morph";
import { navigate } from "@/lib/route";
import type { Question } from "@/lib/schema/chat";
import type { Source } from "@/lib/schema/lookup";
import { useVocabulary } from "@/lib/speech/words";
import { lookup, requestNodes, useApp } from "@/lib/store";
import "katex/dist/katex.min.css";
import "./markdown.css";

type Props = {
  text: string;
  streaming: boolean;
  /** The web pages it can cite, as in lib/markdown.ts. */
  listed?: Source[];
  earlier?: Source[];
  /** The languages its chat teaches, "vi" or "vi es", and the card under it. */
  taught?: string;
  question?: Question;
};
/** Markdown with live citation chips, and phrases to hear and practise. Clicks on chips open the graph. */
export const Markdown = memo(function Markdown({ text, streaming, listed, earlier, taught = "", question }: Props) {
  // Re-render when cited propositions arrive.
  const version = useApp((s) => s.cacheVersion);
  const index = useApp((s) => s.index);
  const known = useVocabulary(taught, question);
  const { html, cited } = useMemo(() => render(text, lookup, streaming, { listed, earlier }, known), [text, streaming, version, index, listed, earlier, known]);
  useEffect(() => {
    if (cited.length) requestNodes(cited);
  }, [cited.join()]);
  const root = useRef<HTMLDivElement>(null);
  // Only what is new changes, so that a reply can be used while it arrives.
  useLayoutEffect(() => {
    const next = document.createElement("template");
    next.innerHTML = html;
    morph(root.current!, next.content);
  }, [html]);
  const phrases = usePhrases(root, html);
  return (
    <>
    <div
      ref={root}
      className="fa-md"
      data-streaming={streaming || undefined}
      onKeyDown={phrases.onKeyDown}
      onClick={(e) => {
        if (phrases.onClick(e)) return;
        const target = e.target as HTMLElement;
        const chip = target.closest<HTMLElement>("[data-node]");
        if (chip?.dataset.node) {
          e.preventDefault();
          navigate({ view: "graph", nodeId: chip.dataset.node });
          return;
        }
        const copy = target.closest<HTMLButtonElement>(".fa-code-copy");
        if (copy) {
          const code = copy.closest(".fa-code")?.querySelector("code")?.textContent || "";
          navigator.clipboard.writeText(code).then(
            () => {
              copy.textContent = "Copied";
              setTimeout(() => (copy.textContent = "Copy"), 1600);
            },
            () => toast("Couldn’t copy. Select the code to copy it instead.", { tone: "error" }),
          );
        }
      }}
    />
    {phrases.shown}
    </>
  );
});
