"use client";

// A question with its answer: how it came out, why, and what that does to how
// sure one can be of the piece. A second try stands under the first.
import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "cn";
import { ArrowRight, CircleCheck, CircleOff, CircleX, Contrast, Lightbulb, RotateCw, TrendingDown, TrendingUp } from "lucide-react";
import { Markdown } from "@/components/chat/markdown";
import { shimmer } from "@/components/chat/steps";
import { QuestionText } from "@/components/questions/parts";
import { onItsPage } from "@/components/questions/question-card";
import { Button } from "@/components/ui/button";
import { ViewLink } from "@/components/view-link";
import { plain } from "@/lib/markdown";
import { goOn, type Live } from "@/lib/practice/session";
import { restsOn } from "@/lib/practice/words";
import type { Change, Outcome, PracticeAnswer, PracticeItem } from "@/lib/schema/practice";
import { lookup } from "@/lib/store";
import { Caption, Figure } from "./asked";
import { Given } from "./given";

const verdicts: Record<Outcome, { title: string; icon: ReactNode }> = {
  right: { title: "Right", icon: <CircleCheck className="text-ok" /> },
  // Half of its circle is filled.
  half: { title: "Half right", icon: <Contrast className="text-warn" /> },
  wrong: { title: "Wrong", icon: <CircleX className="text-danger" /> },
  void: { title: "The question was at fault", icon: <CircleOff className="text-muted-foreground" /> },
};
/** Nobody has to be told that they don't know. */
const explained = { title: "How it goes", icon: <Lightbulb className="text-muted-foreground" /> };
export const verdict = (outcome: Outcome, unknown?: boolean) => (unknown && outcome === "wrong" ? explained : verdicts[outcome]);

function Judgement({ outcome, feedback, busy, unknown, error, onAgain }: { outcome?: Outcome; feedback: string; busy: boolean; unknown?: boolean; error?: string; onAgain(): void }) {
  const root = useRef<HTMLDivElement>(null);
  // In sight, with room for the explanation below it.
  useEffect(() => {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (busy || outcome) root.current?.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" });
  }, [!outcome]);
  const { title, icon } = outcome ? verdict(outcome, unknown) : { title: "", icon: null };
  return (
    <div ref={root} className="mt-6 scroll-mb-[42dvh]">
      {outcome ? (
        <>
          <h3 className="mb-2 flex animate-in items-center gap-2 text-[16.5px] leading-snug font-[640] duration-200 fade-in-0 [&_svg]:size-[19px]">
            {icon} {title}
          </h3>
          {outcome === "void" && <p className="mb-2 text-[13.5px] text-muted-foreground">Your answer counts for nothing, either way.</p>}
          {feedback ? <Markdown text={feedback} streaming={busy} /> : busy && <p className={cn("w-fit text-[14.5px]", shimmer)}>Explaining…</p>}
        </>
      ) : error && !busy ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2" role="alert">
          <p className="text-[14px] text-danger">{error} Your answer is saved.</p>
          <Button variant="outline" onClick={onAgain}>
            <RotateCw /> Try again
          </Button>
        </div>
      ) : (
        <p className={cn("w-fit text-[14.5px]", shimmer)}>Looking at your answer…</p>
      )}
      {/* Read out as a whole, and not word by word as it arrives. */}
      <p className="sr-only" role="status">
        {outcome ? title + ". " + (busy ? "" : plain(feedback, lookup)) : busy ? "Looking at your answer" : ""}
      </p>
    </div>
  );
}

const percent = (chance: number) => Math.round(chance * 100) + " %";
/** How sure one could be of a piece before and after, and on what that rests. */
export function ChangeRow({ change: { id, name, from, to, basis } }: { change: Change }) {
  // As the numbers read: "0 % → 0 %" has no direction.
  const moved = from === undefined ? 0 : Math.round(to * 100) - Math.round(from * 100);
  const rests = restsOn({ basis });
  return (
    <li className="flex items-start gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <ViewLink to={{ view: "graph", nodeId: id }} className="text-[14.5px] leading-snug font-[530] hover:underline">
          {name}
        </ViewLink>
        {(rests || from === undefined) && (
          <span className="block text-[12.5px] text-muted-foreground">{[from === undefined && "Asked for the first time", rests && (from === undefined ? rests : rests[0].toUpperCase() + rests.slice(1))].filter(Boolean).join(", ")}</span>
        )}
      </div>
      <span className="flex flex-none items-center gap-1.5 text-[13.5px] leading-[1.6] text-muted-foreground tabular-nums">
        {!!moved && (
          <>
            <span className="sr-only">From </span>
            {percent(from!)} <ArrowRight className="size-3.5 text-faint" aria-hidden="true" />
            <span className="sr-only">to </span>
          </>
        )}
        <span className="font-semibold text-foreground">{percent(to)}</span>
        {moved > 0 ? <TrendingUp className="size-4 text-ok" aria-hidden="true" /> : moved < 0 ? <TrendingDown className="size-4 text-warn" aria-hidden="true" /> : from !== undefined && <span className="sr-only">as before</span>}
      </span>
    </li>
  );
}

export function Answered({ id, item, live }: { id: string; item: PracticeItem; live: Live }) {
  const { question, answer, drawing, retry, changes = [], piece } = item;
  const { doing } = live;
  const drawn = live.drawn[question.id];
  const working = !!doing || !!live.session?.busy;
  // The card with the focus is gone; the button for the next question takes it once there is one.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => root.current?.focus({ preventScroll: true }), []);
  const first = (
    <>
      <Given item={item} answer={answer as PracticeAnswer} drawing={drawing} sent={drawn?.first} chatId={id} />
      <Judgement
        outcome={item.outcome ?? (doing !== "again" ? live.outcome : undefined)}
        feedback={item.outcome ? (item.feedback ?? "") : live.said}
        busy={!item.outcome && working}
        unknown={answer?.choice === "unknown"}
        error={item.error ?? live.error}
        onAgain={() => goOn(id, true)}
      />
    </>
  );
  return (
    <div ref={root} tabIndex={-1} className="@container/card outline-none">
      <Caption item={item} />
      <QuestionText text={question.question} className={onItsPage} />
      <Figure item={item} />
      {retry ? (
        <>
          <details className="group mt-4">
            <summary className="w-fit cursor-pointer text-[13px] text-muted-foreground hover:text-foreground">Your first answer and the explanation</summary>
            {first}
          </details>
          <Given item={question.kind === "choice" ? { ...item, key: undefined } : item} answer={retry.answer as PracticeAnswer} drawing={retry.drawing} sent={drawn?.again} chatId={id} title="Your second try" />
          <Judgement
            outcome={retry.outcome ?? (doing === "again" ? live.outcome : undefined)}
            feedback={retry.outcome ? (retry.feedback ?? "") : doing === "again" ? live.said : ""}
            busy={!retry.outcome && !retry.error && working}
            unknown={retry.answer.choice === "unknown"}
            error={retry.error}
            onAgain={() => {}}
          />
        </>
      ) : (
        first
      )}
      {item.outcome && (changes.length > 0 || piece) && (
        <section className="mt-6 border-t pt-2.5" aria-label="What it was about">
          {changes.length ? (
            <>
              <p className="text-[12.5px] text-faint">Likely to recall</p>
              <ul className="divide-y">
                {changes.map((c) => (
                  <ChangeRow key={c.id} change={c} />
                ))}
              </ul>
            </>
          ) : (
            <p className="py-1.5 text-[13.5px] text-muted-foreground">
              It was about{" "}
              <ViewLink to={{ view: "graph", nodeId: piece!.id }} className="text-foreground hover:underline">
                {piece!.name}
              </ViewLink>
              .
            </p>
          )}
        </section>
      )}
    </div>
  );
}
