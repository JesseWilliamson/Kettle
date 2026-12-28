"use client";

// Something to say aloud as the question that ends a reply, and how it was once
// it is sent. "Not now" is an answer too, which is neither right nor wrong.
import { useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Check, Clock, CornerDownRight } from "lucide-react";
import { cn } from "cn";
import { KeepsEnd } from "@/components/keeps-end";
import { inner, QuestionText, shell } from "@/components/questions/parts";
import type { Answer, Question } from "@/lib/schema/chat";
import { usePractice } from "@/lib/speech/practice";
import { isOther, percent, SHORT, verdict } from "@/lib/speech/scores";
import { NewBefore, NewWords, useAppearing } from "./new-words";
import { ScoreDetails, Sounds, Words } from "./parts";
import { PhraseMark } from "./phrase";
import { SayView } from "./say-card";

export type SayQuestionProps = {
  question: Extract<Question, { kind: "say" }>;
  answered?: Answer;
  /** The reply is still coming. */
  disabled?: boolean;
  /** They wrote in the chat instead. */
  skipped?: boolean;
  /** They said in this chat that they can't listen now. */
  hushed?: boolean;
  onSubmit: (answer: Answer) => void;
};

export function SayQuestion({ question, answered, disabled, skipped, hushed, onSubmit }: SayQuestionProps) {
  // Kept here: an answer that wasn't taken opens the card again as it was.
  const practice = usePractice(question.phrase);
  const root = useRef<HTMLElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);
  const over = !!answered || !!skipped;
  const { fresh } = question;
  useAppearing({ id: question.id, lang: question.phrase.lang, fresh, when: !hushed && !disabled && !over && practice.stage === "before" });
  useLayoutEffect(() => {
    if (!over) return;
    practice.cancel();
    if (!refocus.current) return;
    refocus.current = false;
    const focused = document.activeElement;
    if (!focused || focused === document.body || root.current?.contains(focused)) root.current?.focus({ preventScroll: true });
  }, [over]);
  const submit = (answer: Omit<Answer, "questionId">) => {
    refocus.current = true;
    onSubmit({ questionId: question.id, ...answer });
  };
  if (over) return <Said question={question} answer={answered} root={root} />;
  return (
    // A result taller than the window starts at its words.
    <KeepsEnd head={head}>
      <section ref={root} role="form" data-question-card aria-label="Question" className={shell}>
        {!!fresh?.length && <NewWords lang={question.phrase.lang} words={fresh} />}
        <SayView
          practice={practice}
          head={head}
          phrase={question.phrase}
          disabled={disabled}
          title={<QuestionText text={question.question} />}
          onSend={(reading, tries) => submit({ reading, tries })}
          onLater={() => submit({})}
        />
      </section>
    </KeepsEnd>
  );
}

function Said({ question: { question, phrase, fresh }, answer, root }: { question: SayQuestionProps["question"]; answer?: Answer; root: RefObject<HTMLElement | null> }) {
  const reading = answer?.reading;
  const [word, choose] = useState<number>();
  const [details, setDetails] = useState(false);
  const id = useId();
  const [Icon, label] = !answer ? [CornerDownRight, "Replied in chat"] : reading ? [Check, "Said"] : [Clock, "Not now"];
  const chosen = word === undefined ? undefined : reading?.words[word];
  return (
    <section ref={root} data-question-card tabIndex={-1} aria-label="Question" className={cn(shell, answer && "animate-in duration-200 ease-app fade-in-40")}>
      <div className={cn(inner, "px-4 pt-3.5 pb-3.5 @max-[460px]/card:pt-[13px] @max-[460px]/card:pb-[13px]")}>
        <span className="float-right ml-4 inline-flex items-center gap-1.5 text-[12.5px] leading-[22.5px] font-[550] text-muted-foreground [&_svg]:size-[15px] [&_svg]:[stroke-width:2.1]">
          <Icon aria-hidden="true" />
          {label}
        </span>
        <QuestionText text={question} className="text-[14.5px] leading-[1.55] font-medium text-muted-foreground @max-[460px]/card:text-[14.5px]" />
        {reading && !isOther(reading) ? (
          <>
            <div className="mt-2">
              <Words reading={reading} lang={phrase.lang} chosen={word} onChoose={choose} size="text-[16px] leading-[1.45] font-[550]" />
            </div>
            {chosen && !chosen.omitted && (
              <div className="mt-2">
                <Sounds word={chosen} from={Math.max(0, Math.min(...reading.words.filter((w) => !w.omitted).map((w) => w.start)) - 0.25)} />
              </div>
            )}
            <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[13px] leading-normal text-muted-foreground">
              <span className="mr-auto">{verdict(phrase.lang, reading)}</span>
              <span className="tabular-nums">
                {reading.words.length > SHORT && "Phrase " + percent(reading.prob)}
                {reading.words.length > SHORT && !!answer.tries && answer.tries > 1 && " · "}
                {!!answer.tries && answer.tries > 1 && answer.tries + " tries"}
              </span>
              <button
                type="button"
                aria-expanded={details}
                aria-controls={id}
                className="-mx-1.5 rounded-sm px-1.5 py-[3px] text-[12.5px] font-[550] outline-offset-1 hover:bg-secondary hover:text-foreground pointer-coarse:-my-2 pointer-coarse:min-h-11"
                onClick={() => setDetails(!details)}
              >
                Score details
              </button>
            </div>
            {details && <ScoreDetails id={id} lang={phrase.lang} reading={reading} />}
          </>
        ) : (
          <div className="mt-1.5 text-[15px] leading-[1.6]">
            <PhraseMark phrase={phrase} />
            {reading && <div className="text-[13px] leading-normal text-muted-foreground">{verdict(phrase.lang, reading)}</div>}
          </div>
        )}
        {!!fresh?.length && <NewBefore lang={phrase.lang} words={fresh} />}
      </div>
    </section>
  );
}
