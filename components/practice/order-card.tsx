"use client";

// Steps to put in order, by tapping them one after another. A placed one can be
// taken out again, and the next one tapped goes where it was.
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { X } from "lucide-react";
import { chosen, Letter, OptionText, QuestionText } from "@/components/questions/parts";
import { onItsPage } from "@/components/questions/question-card";
import { Button } from "@/components/ui/button";
import type { PracticeAnswer, PracticeQuestion } from "@/lib/schema/practice";

const step =
  "flex w-full items-start gap-3 rounded-[12px] border border-input bg-[color-mix(in_srgb,var(--foreground)_2%,var(--raised))] px-3.5 py-3 text-left text-[14.5px] leading-normal font-[450] outline-offset-2 transition-[background-color,border-color] duration-120 hover:not-disabled:border-foreground/30 hover:not-disabled:bg-secondary focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50 max-sm:px-3";

export function OrderCard({
  question,
  disabled,
  figure,
  onSubmit,
  onUnknown,
}: {
  question: Extract<PracticeQuestion, { kind: "order" }>;
  disabled: boolean;
  figure?: ReactNode;
  onSubmit(answer: PracticeAnswer): void;
  onUnknown(): void;
}) {
  const id = useId();
  const { steps } = question;
  const [slots, setSlots] = useState<(number | undefined)[]>(() => steps.map(() => undefined));
  const [nudge, setNudge] = useState(false);
  const left = steps.map((_, i) => i).filter((i) => !slots.includes(i));
  const next = slots.indexOf(undefined);
  const root = useRef<HTMLFormElement>(null);
  /** What takes the focus once the steps have moved. */
  const goes = useRef<string>(undefined);
  useLayoutEffect(() => {
    if (!goes.current) return;
    root.current?.querySelector<HTMLElement>(`[data-goes="${goes.current}"]`)?.focus({ preventScroll: true });
    goes.current = undefined;
  }, [slots]);

  const place = (i: number) => {
    const rest = left.filter((s) => s !== i);
    goes.current = rest.length ? "step" + rest[Math.min(left.indexOf(i), rest.length - 1)] : "submit";
    setSlots(slots.map((s, at) => (at === next ? i : s)));
    setNudge(false);
  };
  const takeOut = (at: number) => {
    goes.current = "step" + slots[at];
    setSlots(slots.map((s, i) => (i === at ? undefined : s)));
  };
  // Up to the last one placed, and the place where the next one goes.
  const shown = Math.min(steps.length, Math.max(next < 0 ? steps.length : next + 1, slots.findLastIndex((s) => s !== undefined) + 1));
  return (
    <form
      ref={root}
      className="@container/card"
      aria-label="Question"
      onSubmit={(e) => {
        e.preventDefault();
        if (left.length) return setNudge(true);
        onSubmit({ questionId: question.id, order: slots as number[] });
      }}
    >
      <QuestionText id={id} text={question.question} className={onItsPage} />
      {figure}
      <ol className="mt-5 grid gap-2" aria-label="Your order">
        {slots.slice(0, shown).map((s, at) => (
          <li key={at}>
            {s === undefined ? (
              <div className="flex min-h-[50px] items-center gap-3 rounded-[12px] border border-dashed border-input px-3.5 text-[14px] text-faint max-sm:px-3">
                <Letter className="border-dashed">{String(at + 1)}</Letter>
                {at === next && (at ? "Then?" : "What comes first?")}
              </div>
            ) : (
              <button type="button" className={cn(step, "group/step animate-in fade-in-0 duration-150")} disabled={disabled} onClick={() => takeOut(at)}>
                <Letter className={chosen}>{String(at + 1)}</Letter>
                <span className="sr-only">Take out: </span>
                <OptionText text={steps[s]} className="flex-1" />
                <X className="mt-[3px] size-3.5 flex-none text-faint group-hover/step:text-foreground" aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ol>
      {left.length > 0 && (
        <ul className="mt-4 grid gap-2 border-t pt-4" aria-label="Steps to place">
          {left.map((i) => (
            <li key={i}>
              <button type="button" data-goes={"step" + i} data-first-field className={step} disabled={disabled} onClick={() => place(i)}>
                <span className="sr-only">Put at {next + 1}: </span>
                <OptionText text={steps[i]} className="flex-1" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex items-center gap-3">
        <p className="min-w-0 flex-1 text-xs leading-[1.4] font-[550] text-warn" role="status">
          {nudge && "Place every step first."}
        </p>
        <Button type="button" variant="ghost" className="h-[38px] pointer-coarse:h-11" disabled={disabled} onClick={onUnknown}>
          I don’t know
        </Button>
        <Button
          type="submit"
          data-goes="submit"
          className="h-[38px] border-0 px-[18px] font-semibold disabled:bg-input disabled:text-faint disabled:opacity-100 aria-disabled:cursor-default aria-disabled:bg-input! aria-disabled:text-faint pointer-coarse:h-11 pointer-coarse:px-[22px]"
          aria-disabled={!!left.length || undefined}
          disabled={disabled}
        >
          Submit answer
        </Button>
      </div>
    </form>
  );
}
