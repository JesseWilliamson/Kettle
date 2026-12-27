"use client";

import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { Check, ChevronDown, CornerDownRight, Mic } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import type { Answer, Question } from "@/lib/schema/chat";
import { chosen, chosenUnknown, inner, Letter, letter, OptionText, QuestionText, shell } from "./parts";

/** A question once it's answered, or replied to in the chat. */
export function QuestionSummary({
  question,
  answer,
  drawing,
  plot,
  files,
  said,
  root,
}: {
  question: Question;
  /** Missing when the user replied in the chat instead. */
  answer?: Answer;
  /** The drawing sent with it. */
  drawing?: ReactNode;
  /** The plot sent with it. */
  plot?: ReactNode;
  /** The files sent with it. */
  files?: ReactNode;
  /** What was said aloud with the answer. */
  said?: string;
  root: RefObject<HTMLElement | null>;
}) {
  const { choice, confidence, thinking, dictated } = answer ?? { questionId: question.id };
  const sure = typeof confidence === "number" && (
    <span className="ml-auto self-center text-[12.5px] font-semibold whitespace-nowrap text-muted-foreground tabular-nums">
      {confidence} % sure
    </span>
  );
  const micTag = dictated && (
    <span className="inline-flex items-center gap-1 rounded-full bg-secondary py-px pr-2 pl-1.5 text-[11.5px] font-medium text-muted-foreground">
      <Mic aria-hidden="true" className="size-[11px] [stroke-width:2.2]" />
      Dictated
    </span>
  );
  return (
    <section
      ref={root}
      data-question-card
      // It takes the focus after sending, so keyboard users stay in place.
      tabIndex={-1}
      className={cn(shell, answer && "animate-in duration-200 ease-app fade-in-40")}
      aria-label="Question"
    >
      <div className={cn(inner, "px-4 pt-3.5 pb-3.5 @max-[460px]/card:pt-[13px] @max-[460px]/card:pb-[13px]")}>
        {/* Beside the question's first line. */}
        <span className="float-right ml-4 inline-flex items-center gap-1.5 text-[12.5px] leading-[22.5px] font-[550] text-muted-foreground [&_svg]:size-[15px] [&_svg]:[stroke-width:2.1]">
          {answer ? <Check aria-hidden="true" /> : <CornerDownRight aria-hidden="true" />}
          {answer ? "Answered" : "Replied in chat"}
        </span>
        <QuestionText
          text={question.question}
          className="text-[14.5px] leading-[1.55] font-medium text-muted-foreground @max-[460px]/card:text-[14.5px]"
        />
        {!answer ? null : question.kind === "choice" ? (
          <div
            className={cn(
              "mt-3 flex flex-wrap items-start gap-x-3 gap-y-1.5 rounded-[12px] border border-brand-line bg-brand-soft px-3 py-2.5 text-[14.5px]",
              choice === "unknown" && "border-input bg-secondary text-muted-foreground",
            )}
          >
            <Letter className={cn("-my-px size-6", choice === "unknown" ? chosenUnknown : chosen)}>
              {typeof choice === "number" ? letter(choice) : "?"}
            </Letter>
            <span className="sr-only">Your answer: {typeof choice === "number" ? letter(choice) + ": " : ""}</span>
            {typeof choice === "number" ? (
              <OptionText text={question.options[choice] ?? ""} className="flex-[1_1_180px]" />
            ) : (
              <span className="min-w-0 flex-[1_1_180px]">{choice === "unknown" ? "I don't know" : "No answer"}</span>
            )}
            {sure}
          </div>
        ) : !answer.text ? (
          <div className="mt-2 flex empty:hidden">{sure}</div>
        ) : (
          <Said
            label="Your answer"
            about={
              <>
                {thinking ? null : micTag}
                {sure}
              </>
            }
          >
            <Expandable text={answer.text ?? ""} lines={4} />
          </Said>
        )}
        {drawing && (
          <Said label="Your drawing" about={null}>
            <div className="mt-1 w-fit max-w-full overflow-hidden rounded-[12px] bg-secondary">{drawing}</div>
          </Said>
        )}
        {plot && (
          <Said label="Your plot" about={null}>
            <div className="mt-1 w-fit max-w-full overflow-hidden rounded-[12px] bg-secondary">{plot}</div>
          </Said>
        )}
        {files && (
          <Said label="Attached" about={null}>
            {files}
          </Said>
        )}
        {thinking && (
          <Said label="Your thinking" about={micTag}>
            <Expandable text={thinking} lines={2} />
          </Said>
        )}
        {answer && said && (
          <Said label="Said aloud" icon={<Mic aria-hidden="true" className="size-3 text-muted-foreground" />}>
            <Expandable text={said} lines={2} quiet />
          </Said>
        )}
        {question.kind === "choice" && question.options.length > 0 && (
          <details className="group/all mt-2.5">
            <summary className="-ml-1.5 inline-flex cursor-pointer list-none items-center gap-1 rounded-sm px-1.5 py-[3px] text-[12.5px] font-[550] text-muted-foreground outline-offset-1 hover:bg-secondary hover:text-foreground [&::-webkit-details-marker]:hidden">
              All options
              <ChevronDown aria-hidden="true" className="size-3.5 transition-[rotate] duration-160 group-open/all:rotate-180" />
            </summary>
            <ol className="mt-1.5 mb-0.5 grid gap-[7px]">
              {question.options.map((option, i) => (
                <li
                  key={i}
                  className={cn("flex items-start gap-2.5 text-sm leading-normal text-muted-foreground", choice === i && "text-foreground")}
                >
                  <Letter className={cn("-my-px size-[22px] text-[11px] leading-none", choice === i && chosen)}>{letter(i)}</Letter>
                  <span className="sr-only">{letter(i)}: </span>
                  <OptionText text={option} />
                  {choice === i && <span className="sr-only"> (your answer)</span>}
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>
    </section>
  );
}

function Said({ label, icon, about, children }: { label: string; icon?: ReactNode; about?: ReactNode; children: ReactNode }) {
  return (
    <div className="mt-3">
      <div className="mb-[3px] flex items-center gap-2">
        <span className="flex items-center gap-1 text-xs leading-normal font-semibold text-muted-foreground">
          {icon}
          {label}
        </span>
        {about}
      </div>
      {children}
    </div>
  );
}

// Long text, clamped to a few lines with a toggle when it doesn't fit.
function Expandable({ text, lines, quiet }: { text: string; lines: number; quiet?: boolean }) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const check = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
    check();
    const watch = new ResizeObserver(check);
    watch.observe(el);
    return () => watch.disconnect();
  }, [text, expanded]);
  return (
    <>
      <p
        ref={ref}
        id={id}
        className={cn("text-[14.5px] wrap-anywhere whitespace-pre-wrap", quiet && "text-[13.5px] leading-normal text-muted-foreground", !expanded && "line-clamp-(--lines)")}
        style={{ "--lines": lines } as CSSProperties}
      >
        {text}
      </p>
      {(overflows || expanded) && (
        <Button
          type="button"
          variant="link"
          size="text"
          className="mt-0.5 -ml-1 rounded-[5px] px-1 py-0.5 text-[12.5px] font-semibold outline-offset-1"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Show less" : "Show more"}
        </Button>
      )}
    </>
  );
}
