"use client";

// What somebody answered, in full, and what would have been right once that is
// known.
import type { ReactNode } from "react";
import { cn } from "cn";
import { Check, X } from "lucide-react";
import { SentDrawing } from "@/components/draw/picture";
import { chosen as chosenLetter, Letter, letter, OptionText } from "@/components/questions/parts";
import type { Along } from "@/lib/plot/drafts";
import { partsOf } from "@/lib/schema/chat";
import type { PracticeAnswer, PracticeItem, PracticeQuestion } from "@/lib/schema/practice";

const label = "mb-1.5 flex items-baseline justify-between gap-3 text-[12.5px] font-semibold text-muted-foreground";
const good = "border-ok/55 bg-[color-mix(in_srgb,var(--ok)_9%,transparent)]";
const bad = "border-danger/45 bg-[color-mix(in_srgb,var(--danger)_7%,transparent)]";
const Mark = ({ right }: { right: boolean }) =>
  right ? <Check className="mt-[3px] size-4 flex-none text-ok" aria-hidden="true" /> : <X className="mt-[3px] size-4 flex-none text-danger" aria-hidden="true" />;
const optionRow = "flex items-start gap-3 rounded-[12px] border px-3.5 py-2.5 text-[14.5px] leading-normal max-sm:px-3";

/** The options as they were, with the one chosen and, once it is known, the right one. */
export function Options({ question, choice, right }: { question: Extract<PracticeQuestion, { kind: "choice" }>; choice?: number | "unknown"; right?: number }) {
  return (
    <ul className="mt-4 grid gap-2" aria-label="Options">
      {question.options.map((option, i) => {
        const mine = choice === i;
        const known = right !== undefined;
        return (
          <li
            key={i}
            className={cn(optionRow, "border-transparent text-muted-foreground", mine && !known && "border-brand bg-[color-mix(in_srgb,var(--brand)_13%,var(--raised))] text-foreground", known && right === i && cn(good, "text-foreground"), known && mine && right !== i && cn(bad, "text-foreground"))}
          >
            <Letter className={cn(mine && !known && chosenLetter, known && (mine || right === i) && "border-current text-foreground")}>{letter(i)}</Letter>
            <OptionText text={option} className="flex-1" />
            {(mine || (known && right === i)) && <span className="sr-only">{mine ? (known ? (right === i ? "Your answer, and right" : "Your answer") : "Your answer") : "The right one"}</span>}
            {known && (right === i || mine) && <Mark right={right === i} />}
          </li>
        );
      })}
    </ul>
  );
}

const ordinal = (n: number) => n + (["st", "nd", "rd"][n - 1] ?? "th");
/** The steps in the right order once that is known, with where each had been put. */
function Steps({ steps, order, right }: { steps: string[]; order?: number[]; right?: number[] }) {
  return (
    <ol className="grid gap-1.5">
      {(right ?? order ?? []).map((s, i) => {
        const put = right && order ? order.indexOf(s) : undefined;
        return (
          <li key={s} className={cn(optionRow, "border-border", put !== undefined && (put === i ? good : bad))}>
            <Letter>{String(i + 1)}</Letter>
            <OptionText text={steps[s]} className="flex-1" />
            {put === i ? (
              <>
                <span className="sr-only">In its place</span>
                <Mark right />
              </>
            ) : (
              put !== undefined && (
                <span className="mt-px flex-none text-[12.5px] leading-[1.7] font-medium text-danger">
                  <span className="sr-only">You put it </span>
                  <span aria-hidden="true">you: </span>
                  {ordinal(put + 1)}
                </span>
              )
            )}
          </li>
        );
      })}
    </ol>
  );
}

const Said = ({ title, about, children }: { title: string; about?: ReactNode; children: ReactNode }) => (
  <div className="mt-5">
    <div className={label}>
      <span>{title}</span>
      {about}
    </div>
    {children}
  </div>
);
/** Words as they were written; code in its own letters. */
const Words = ({ text, code }: { text: string; code?: boolean }) =>
  code ? (
    <pre className="max-h-[46dvh] overflow-auto rounded-xl border bg-[color-mix(in_srgb,var(--background)_55%,var(--raised))] px-3.5 py-3 font-mono text-[13px] leading-[1.6] [tab-size:4]">{text}</pre>
  ) : (
    <p className="max-h-[46dvh] overflow-y-auto rounded-xl bg-secondary/60 px-3.5 py-2.5 text-[15px] leading-[1.6] wrap-anywhere whitespace-pre-wrap">{text}</p>
  );

export function Given({
  item: { question, key },
  answer,
  drawing,
  sent,
  chatId,
  title = "Your answer",
}: {
  item: PracticeItem;
  answer: PracticeAnswer;
  drawing?: PracticeItem["drawing"];
  /** The drawing and the plot themselves, when they were sent from here. */
  sent?: Along;
  chatId: string;
  title?: string;
}) {
  const { choice, text, thinking, confidence, order } = answer;
  const unknown = choice === "unknown";
  const sure = confidence !== undefined && <span className="font-medium tabular-nums">{confidence} % sure</span>;
  const parts = partsOf(drawing);
  const picture =
    drawing &&
    [
      { what: parts.drawing, from: sent?.drawn },
      { what: parts.plot, from: sent?.plotted },
    ].map(
      ({ what, from }, i) =>
        what && (
          <div key={i} className="mt-2 w-fit max-w-full overflow-hidden rounded-xl bg-secondary first:mt-0">
            <SentDrawing drawing={what} sent={from} chatId={chatId} />
          </div>
        ),
    );
  const right = key as number[] | undefined;
  return (
    <>
      {question.kind === "choice" && !text && <Options question={question} choice={choice} right={key as number | undefined} />}
      {question.kind === "choice" && sure && <p className="mt-2 text-right text-[12.5px] text-muted-foreground">{sure}</p>}
      {question.kind === "order" && (order || right) && (
        <Said title={right && !right.every((s, i) => order?.[i] === s) ? "The right order" : title}>
          <Steps steps={question.steps} order={order} right={right} />
        </Said>
      )}
      {(text || (drawing && question.kind !== "choice")) && (
        <Said title={title} about={question.kind === "open" && sure}>
          {text && <Words text={text} code={question.kind === "open" && !!question.code} />}
          {picture}
        </Said>
      )}
      {unknown && question.kind === "open" && (
        <Said title={title}>
          <p className="text-[15px] text-muted-foreground">I don’t know</p>
        </Said>
      )}
      {thinking && (
        <Said title="Your thinking">
          <Words text={thinking} />
          {question.kind === "choice" && picture}
        </Said>
      )}
      {question.kind === "choice" && !thinking && picture && <Said title={parts.drawing ? "Your drawing" : "Your plot"}>{picture}</Said>}
    </>
  );
}
