"use client";

// The question on screen, waiting for an answer: the first, or a second try.
import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { OverPad } from "@/components/draw/panel";
import { QuestionText } from "@/components/questions/parts";
import { QuestionCard } from "@/components/questions/question-card";
import { SketchFigure } from "@/components/sketch/sketch";
import { Spinner } from "@/components/spinner";
import { VoiceNotes } from "@/components/voice/voice-notes";
import { chatPad } from "@/lib/draw/pads";
import type { Along } from "@/lib/plot/drafts";
import { usePlace } from "@/lib/practice/place";
import { answerPractice, askInstead, draftOf, keepDraft, tryAgain, type Live } from "@/lib/practice/session";
import { demandName, whyAsked } from "@/lib/practice/words";
import type { Question } from "@/lib/schema/chat";
import type { PracticeAnswer, PracticeItem, PracticeQuestion } from "@/lib/schema/practice";
import { Options } from "./given";
import { OrderCard } from "./order-card";

export const Caption = ({ item, className }: { item: PracticeItem; className?: string }) => (
  <p className={cn("mb-3 text-[13px] leading-normal text-muted-foreground", className)}>
    <span className="font-semibold text-foreground">{demandName[item.demand]}</span> · {whyAsked[item.reason.why]}
  </p>
);
export const Figure = ({ item }: { item: PracticeItem }) => item.figure && <div className="mt-4"><SketchFigure data={item.figure} /></div>;

/** A question as the card is to put it. The second time round, a choice asks for the reason. */
function put(question: Exclude<PracticeQuestion, { kind: "order" }>, { form, answer }: PracticeItem, again: boolean): Question {
  const { id, question: text } = question;
  if (again && question.kind === "choice")
    return { id, kind: "open", question: text, confidence: false, placeholder: answer?.choice === "unknown" ? "Why is that one right, and none of the others?" : "Why is that one right, and what is wrong with the one you chose?" };
  if (question.kind === "choice") return question;
  return { ...question, ...(again ? { confidence: false } : {}), ...(form === "draw" ? { sketch: true, placeholder: "Draw it. Add words where they help." } : {}) };
}

export function Asked({ id, item, live, again = false }: { id: string; item: PracticeItem; live: Live; again?: boolean }) {
  const { question, form } = item;
  const root = useRef<HTMLDivElement>(null);
  const place = usePlace();
  // The turn that wrote this question may still be ending. It doesn't close the
  // card: Chromium leaves a box that began disabled read-only once it is enabled.
  const [arriving, setArriving] = useState(!!live.doing);
  useEffect(() => {
    if (!live.doing) setArriving(false);
  }, [live.doing]);
  const sending = !!live.doing && !arriving;
  const draft = question.id + (again ? ":again" : "");
  const code = question.kind === "open" ? question.code : undefined;
  const long = form === "solve" || !!code;
  const send = (answer: PracticeAnswer, along?: Along) => void (again ? tryAgain : answerPractice)(id, answer, along);
  const unknown = () => {
    const thinking = draftOf(draft)?.trim();
    send({ questionId: question.id, choice: "unknown", ...(thinking ? { thinking } : {}) });
  };
  // Where there is a keyboard, one can go on typing. A phone's would cover the question.
  useEffect(() => {
    const field = matchMedia("(pointer: fine)").matches && root.current?.querySelector<HTMLElement>("textarea, input[type=radio], [data-first-field]");
    (field || root.current)?.focus({ preventScroll: true });
  }, []);
  const figure = <Figure item={item} />;
  return (
    <div ref={root} tabIndex={-1} className="outline-none" aria-label={again ? "The question again" : undefined} role={again ? "group" : undefined}>
      <Caption item={item} />
      {question.kind === "order" ? (
        <OrderCard question={question} disabled={sending} figure={figure} onSubmit={send} onUnknown={unknown} />
      ) : (
        <QuestionCard
          question={put(question, item, again)}
          padKey={chatPad(id)}
          chatId={id}
          disabled={sending}
          onSubmit={send}
          page={{
            figure: (
              <>
                {figure}
                {again && question.kind === "choice" && <Options question={question} choice={item.answer?.choice} right={item.key as number} />}
              </>
            ),
            code,
            long,
            // Longer work is put right rather than written again.
            text: draftOf(draft) ?? (again && long ? item.answer?.text : undefined),
            onText: (text) => keepDraft(draft, text),
            onUnknown: again ? undefined : unknown,
          }}
        />
      )}
      <OverPad>
        <QuestionText text={question.question} />
      </OverPad>
      <div className="mt-3 empty:hidden">
        <VoiceNotes />
      </div>
      {sending ? (
        <p className="mt-3 flex items-center justify-end gap-2 text-[13px] text-muted-foreground" role="status">
          <Spinner /> Sending…
        </p>
      ) : (
        live.error && (
          <p className="mt-3 text-[13.5px] text-danger" role="alert">
            {live.error} What you wrote is still here.
          </p>
        )
      )}
      {place === "touch" && !again && !sending && (form === "solve" || code) && (
        <p className="mt-5 border-t pt-3 text-[13px] leading-[1.5] text-muted-foreground">
          This one was asked for a keyboard.{" "}
          <button type="button" className="text-brand-ink underline-offset-2 hover:underline" onClick={() => void askInstead(id, question.id)}>
            Ask something shorter instead
          </button>
        </p>
      )}
    </div>
  );
}
