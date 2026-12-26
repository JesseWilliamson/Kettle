"use client";

import { useId, useState } from "react";
import { ChevronDown, Mic } from "lucide-react";
import { cn } from "cn";

/** What was said along with a message, apart from what was typed: a line that
    opens. On its own (`alone`) it shows a little more. */
export function SaidAloud({ text, alone, className }: { text: string; alone?: boolean; className?: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className={cn("max-w-full min-w-0 rounded-[14px] border text-[13.5px] leading-normal text-muted-foreground", className)}>
      <button
        type="button"
        className="flex w-full items-start gap-2 rounded-[13px] px-3 py-1.5 text-left hover:text-foreground"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <Mic className="mt-[3px] size-3.5" aria-hidden="true" />
        <span className="flex-none font-[550]">Said aloud</span>
        <span className={cn("min-w-0 flex-1", open ? "invisible h-5" : alone ? "line-clamp-3" : "truncate")} aria-hidden={open || undefined}>
          {text}
        </span>
        <ChevronDown className={cn("mt-[3px] size-3.5 transition-[rotate] duration-150", open && "rotate-180")} aria-hidden="true" />
      </button>
      <p id={id} hidden={!open} className="max-h-[50dvh] overflow-y-auto px-3 pt-0.5 pb-2.5 wrap-anywhere whitespace-pre-wrap text-foreground/85">
        {text}
      </p>
    </div>
  );
}
