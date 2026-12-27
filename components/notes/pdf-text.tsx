// The text of an imported PDF, page by page, and links to its pages.
import { useEffect, useMemo } from "react";
import { cn } from "cn";
import { Markdown } from "@/components/chat/markdown";
import type { Source } from "@/lib/api";
import { pagesOf } from "@/lib/pdf/pages";

const idOf = (page: number) => "page-" + page;
const show = (page: number) => document.getElementById(idOf(page))?.scrollIntoView({ block: "start" });

/** "p. 12", which leads there. For a note that is open; from elsewhere its address does the same. */
export const PageLink = ({ page, className }: { page: number; className?: string }) => (
  <a
    href={"#" + idOf(page)}
    aria-label={"Page " + page}
    className={cn("flex-none text-[12.5px] whitespace-nowrap text-muted-foreground tabular-nums underline decoration-border underline-offset-2 hover:text-foreground", className)}
    onClick={(e) => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      history.replaceState(null, "", "#" + idOf(page));
      show(page);
    }}
  >
    p. {page}
  </a>
);

export function PdfText({ text, formatted, pdf }: { text: string; formatted: boolean; pdf: NonNullable<Source["pdf"]> }) {
  const pages = useMemo(() => pagesOf(text), [text]);
  useEffect(() => {
    const page = /^#page-(\d+)$/.exec(location.hash);
    if (page) show(Number(page[1]));
  }, []);
  return pages.map(({ page, fromPicture, start, end }) => {
    const words = text.slice(start, end).trim();
    return (
      <section key={page} id={idOf(page)} aria-label={"Page " + page} className="mt-7 scroll-mt-4 first:mt-0">
        <p className="mb-3 flex items-center gap-3 text-xs text-faint tabular-nums after:h-px after:flex-1 after:bg-border">
          Page {page}
          {fromPicture && " · written down from its picture"}
          {pdf.lost?.includes(page) && " · without its formulas or pictures"}
        </p>
        {formatted ? <Markdown text={words} streaming={false} /> : <pre className="font-sans text-[15px] leading-[1.7] break-words whitespace-pre-wrap">{words}</pre>}
      </section>
    );
  });
}
