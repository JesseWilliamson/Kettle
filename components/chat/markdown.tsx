"use client";

import { memo, useEffect, useMemo } from "react";
import { toast } from "@/components/toaster";
import { render } from "@/lib/markdown";
import { navigate } from "@/lib/route";
import { lookup, requestNodes, useApp } from "@/lib/store";
import "katex/dist/katex.min.css";
import "./markdown.css";

/** Markdown with live citation chips. Clicks on chips open the graph. */
export const Markdown = memo(function Markdown({ text, streaming }: { text: string; streaming: boolean }) {
  // Re-render when cited propositions arrive.
  const version = useApp((s) => s.cacheVersion);
  const index = useApp((s) => s.index);
  const { html, cited } = useMemo(() => render(text, lookup, streaming), [text, streaming, version, index]);
  useEffect(() => {
    if (cited.length) requestNodes(cited);
  }, [cited.join()]);
  return (
    <div
      className="fa-md"
      data-streaming={streaming || undefined}
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={(e) => {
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
  );
});
