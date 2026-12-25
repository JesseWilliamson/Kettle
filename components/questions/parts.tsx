import type { ReactNode } from "react";
import { CircleHelp } from "lucide-react";
import { cn } from "cn";
import { renderInline, renderMarkdown } from "./question-markdown";

// What an open question and its summary share.

export const shell =
  "group/card @container/card block rounded-2xl border bg-raised text-left text-sm leading-normal focus-visible:outline-brand-line";
export const inner = "min-w-0 px-5 pt-[18px] pb-4 @max-[460px]/card:px-3.5 @max-[460px]/card:pt-[15px] @max-[460px]/card:pb-3.5";

export function Head({ id, className, children }: { id: string; className?: string; children?: ReactNode }) {
  return (
    <div
      className={cn(
        "mb-2.5 flex items-center justify-between gap-2.5 [&_svg]:size-[15px] [&_svg]:[stroke-width:2.1]",
        className,
      )}
    >
      <span
        className="inline-flex items-center gap-1.5 text-[11.5px] font-[650] tracking-[0.07em] text-brand-ink uppercase"
        id={id}
      >
        <CircleHelp aria-hidden="true" />
        Question
      </span>
      {children}
    </div>
  );
}

export function QuestionText({ id, text, className }: { id?: string; text: string; className?: string }) {
  return (
    <div
      id={id}
      className={cn(
        "question-md text-[15.5px] leading-[1.55] font-[550] tracking-[-0.008em] text-pretty wrap-anywhere @max-[460px]/card:text-[15px]",
        className,
      )}
      dangerouslySetInnerHTML={{ __html: renderMarkdown(text) }}
    />
  );
}

export const letter = (i: number) => String.fromCharCode(65 + i);

/** An option's letter in a circle. */
export function Letter({ className, children }: { className?: string; children: string }) {
  return (
    <span
      className={cn(
        "-my-0.5 inline-flex size-[26px] flex-none items-center justify-center rounded-full border-[1.5px] border-input text-xs leading-none font-[650] text-muted-foreground transition-[background-color,border-color,color] duration-120",
        className,
      )}
      aria-hidden="true"
    >
      {children}
    </span>
  );
}

/** Every accent on offer is light enough for dark ink, in both themes. */
export const chosen = "border-brand bg-brand text-[#10151b]";
export const chosenUnknown = "border-muted-foreground bg-muted-foreground text-raised";

export function OptionText({ text, className }: { text: string; className?: string }) {
  return (
    <span
      className={cn("question-md min-w-0 wrap-anywhere", className)}
      dangerouslySetInnerHTML={{ __html: renderInline(text) }}
    />
  );
}
