"use client";

// Something written in a language being learnt, once it is sent: what the app made
// of it, before the teacher has read it, and so it stays in the chat.
import { useState, type ReactNode, type RefObject } from "react";
import { ArrowDownUp, Check, Clock, CornerDownRight, EqualApproximately, Eye, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/spinner";
import { NewBefore } from "@/components/speech/new-words";
import { dirOf, ListenButton } from "@/components/speech/parts";
import { PhraseMark } from "@/components/speech/phrase";
import type { Answer } from "@/lib/schema/chat";
import type { Checked, CheckedPart } from "@/lib/schema/words";
import { useSpeaks } from "@/lib/speech/player";
import { inner, QuestionText, shell } from "./parts";
import type { Write } from "./write-question";

type How = Checked["how"];
/** What the app says of it. Where it can't tell, it shows both and leaves the verdict to the teacher. */
const VERDICTS: Record<How, { says: string; icon: LucideIcon; look: string }> = {
  right: { says: "Right", icon: Check, look: "text-ok" },
  marks: { says: "Right letters, look at the marks", icon: EqualApproximately, look: "[&_svg]:text-warn" },
  letters: { says: "Nearly", icon: EqualApproximately, look: "[&_svg]:text-warn" },
  order: { says: "Right words, another order", icon: EqualApproximately, look: "[&_svg]:text-warn" },
  other: { says: "Compare", icon: ArrowDownUp, look: "text-muted-foreground" },
  hand: { says: "Compare", icon: ArrowDownUp, look: "text-muted-foreground" },
  shown: { says: "Here it is", icon: Eye, look: "text-muted-foreground" },
};
/** What the right one is called beside theirs, where there is only one. */
const RIGHT: Partial<Record<Write["task"], string>> = { copy: "In print", listen: "What you heard", dictation: "What you heard" };
const text = "text-[17.5px] leading-[1.5] tracking-[-0.005em] @max-[460px]/card:text-[17px]";
const label = "text-[12.5px] leading-[1.45] font-[550] text-muted-foreground";

export function Written({
  question,
  answer,
  left,
  onMove,
  waiting,
  drawing,
  root,
}: {
  question: Write;
  /** Missing when they wrote in the chat instead. */
  answer?: Answer;
  /** What they had written by then. */
  left?: string;
  /** Takes that into the message box. */
  onMove?(): void;
  /** The reply is still coming, and what the app makes of it before that. */
  waiting?: boolean;
  drawing?: ReactNode;
  root: RefObject<HTMLElement | null>;
}) {
  const { task, lang, shown } = question;
  const check = answer?.check;
  const verdict = check && VERDICTS[check.how];
  const checking = !!waiting && !!answer && !check && task !== "own" && answer.pass !== "later";
  const [Badge, badge] = !answer ? [CornerDownRight, "Replied in chat"] : answer.pass === "later" ? [Clock, "Not now"] : !check && !checking ? [Check, "Answered"] : [];
  // Asked what something means, they answer in their own language.
  const theirs = task === "understand" || task === "listen" ? undefined : lang;
  const wrote = !!answer?.text && (
    <div lang={theirs} dir="auto" className={cn(text, "text-start wrap-anywhere whitespace-pre-wrap")}>
      {answer.text}
    </div>
  );
  const drawn = drawing && <div className="my-1 w-fit max-w-full overflow-hidden rounded-[12px] bg-secondary">{drawing}</div>;
  const right = check && <Right check={check} task={task} />;
  return (
    <section ref={root} data-question-card tabIndex={-1} aria-label="Question" className={cn(shell, answer && "animate-in duration-200 ease-app fade-in-40")}>
      <div className={cn(inner, "px-4 pt-3.5 pb-3.5 @max-[460px]/card:pt-[13px] @max-[460px]/card:pb-[13px]")}>
        {Badge && (
          <span className="float-right ml-4 inline-flex items-center gap-1.5 text-[12.5px] leading-[18px] font-[550] text-muted-foreground [&_svg]:size-[15px] [&_svg]:[stroke-width:2.1]">
            <Badge aria-hidden="true" />
            {badge}
          </span>
        )}
        <QuestionText
          text={question.question}
          className={cn(
            "text-[12.5px] leading-[18px] font-semibold tracking-normal text-muted-foreground @max-[460px]/card:text-[12.5px]",
            task === "own" && "text-[14.5px] leading-[1.55] font-medium @max-[460px]/card:text-[14.5px]",
          )}
        />
        {shown && (task === "translate" || task === "understand") && (
          <div lang={task === "translate" ? undefined : lang} dir="auto" className="mt-0.5 text-start text-[15px] leading-[1.5] wrap-anywhere text-muted-foreground">
            {task === "understand" ? <PhraseMark phrase={check?.phrase ?? { lang, text: shown }} /> : shown}
          </div>
        )}
        {left && (
          <div className="mt-2.5">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <span className={label}>Not sent</span>
              {onMove && (
                <Button type="button" variant="link" size="text" className="text-[12.5px] pointer-coarse:min-h-10" onClick={onMove}>
                  Move to the message box
                </Button>
              )}
            </div>
            <div lang={theirs} dir="auto" className="text-start text-[15px] leading-[1.5] wrap-anywhere whitespace-pre-wrap">
              {left}
            </div>
          </div>
        )}
        {(check || checking) && (
          <div
            role="status"
            className={cn("mt-2.5 flex h-[21px] items-center gap-1.5 text-[14px] leading-[21px] font-semibold [&_svg]:size-4 [&_svg]:flex-none [&_svg]:[stroke-width:2.3]", verdict?.look)}
          >
            {verdict ? (
              <>
                <verdict.icon aria-hidden="true" />
                {verdict.says}
              </>
            ) : (
              // It is mostly there at once, and then this isn't seen.
              <span className="flex animate-in items-center gap-2 font-[550] text-muted-foreground delay-300 duration-200 fade-in-0 fill-mode-backwards">
                <Spinner /> Checking
              </span>
            )}
          </div>
        )}
        {!check ? (
          <div className="mt-1.5 empty:hidden">
            {wrote}
            {drawn}
          </div>
        ) : check.how === "marks" || check.how === "letters" ? (
          <>
            {check.parts && <Marked parts={check.parts} lang={theirs} />}
            <div className="mt-2">{right}</div>
          </>
        ) : check.how === "right" || check.how === "shown" ? (
          <div className="mt-1.5">{right}</div>
        ) : (
          <div className="mt-1.5 grid grid-cols-[max-content_minmax(0,1fr)] items-baseline gap-x-5 gap-y-1 @max-[460px]/card:grid-cols-1 @max-[460px]/card:gap-y-0">
            <div className={cn(label, !wrote && "self-start pt-2.5 @max-[460px]/card:pt-0")}>You wrote</div>
            <div>
              {wrote}
              {drawn}
            </div>
            <div className={cn(label, "@max-[460px]/card:mt-1.5")}>{check.how === "order" ? "In order" : (RIGHT[task] ?? "One right answer")}</div>
            {right}
          </div>
        )}
        {!!question.fresh?.length && <NewBefore lang={lang} words={question.fresh} />}
      </div>
    </section>
  );
}

/** The right sentence, to hear and to practise, or what it means where that was asked. */
function Right({ check: { phrase, right }, task }: { check: Checked; task: Write["task"] }) {
  const speaks = useSpeaks(phrase.lang);
  const [silent, setSilent] = useState<string>();
  if (task === "understand") return <div className={cn(text, "font-semibold")}>{right}</div>;
  return (
    <div className="min-w-0">
      <div className="flex items-start gap-2">
        <div className={cn(text, "min-w-0 font-semibold")}>
          <PhraseMark phrase={phrase} />
        </div>
        {speaks && (
          <ListenButton
            phrase={phrase}
            onFail={setSilent}
            className="relative -my-0.5 size-[30px] border-0 bg-secondary p-0 hover:not-disabled:bg-accent pointer-coarse:size-[34px] pointer-coarse:after:absolute pointer-coarse:after:-inset-[5px] [&_svg]:size-[15px]"
          />
        )}
      </div>
      {/* What to translate was the meaning. */}
      {phrase.meaning && task !== "translate" && <div className="text-[14px] leading-normal text-muted-foreground">{phrase.meaning}</div>}
      {silent && (
        <div role="status" className="text-[13px] leading-normal text-muted-foreground">
          {silent}
        </div>
      )}
    </div>
  );
}
/** Chinese, Japanese and Thai have no spaces, and their parts are characters. */
const UNSPACED = /^(zh|ja|th)$/;
/** Their words, with a line under each wrong one and what belongs there above it. */
function Marked({ parts, lang }: { parts: CheckedPart[]; lang?: string }) {
  return (
    <>
      <div aria-hidden="true" lang={lang} dir={dirOf(lang ?? "")} className={cn(text, "mt-2 flex flex-wrap items-end gap-y-1.5", !UNSPACED.test(lang ?? "") && "gap-x-[0.28em]")}>
        {parts.map((part, i) => (
          <span key={i} className="flex flex-col items-center">
            {part.why && part.for && <Fixed right={part.for} wrote={part.text} />}
            <span
              className={cn(
                "border-b-2 border-transparent leading-[1.4]",
                part.why && "border-warn",
                part.why === "missing" && "w-full min-w-[1.6em] border-dashed",
                part.why === "extra" && "border-transparent line-through decoration-warn decoration-2",
              )}
            >
              {part.text || "\u00a0"}
            </span>
          </span>
        ))}
      </div>
      <span className="sr-only">
        {parts
          .filter((p) => p.why)
          .map((p) => (p.why === "missing" ? `“${p.for}” is missing.` : p.why === "extra" ? `“${p.text}” is too much.` : `You wrote “${p.text}”, it is “${p.for}”.`))
          .join(" ")}
      </span>
    </>
  );
}
/** The right form, in which the letters that differ stand out. */
function Fixed({ right, wrote }: { right: string; wrote: string }) {
  const [a, b] = [right, wrote].map((word) => [...word.normalize("NFC")]);
  const same = (x?: string, y?: string) => x?.toLowerCase() === y?.toLowerCase();
  const most = Math.min(a.length, b.length);
  let from = 0;
  while (from < most && same(a[from], b[from])) from++;
  let end = 0;
  while (end < most - from && same(a.at(-1 - end), b.at(-1 - end))) end++;
  return (
    <span className="text-[14px] leading-[1.35] font-semibold text-muted-foreground">
      {a.slice(0, from)}
      <span className="text-ok">{a.slice(from, a.length - end)}</span>
      {a.slice(a.length - end)}
    </span>
  );
}
