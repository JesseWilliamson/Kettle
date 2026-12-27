"use client";

// A question in the chat (cloud/TEACHER.md): pick an option or write an answer,
// say how sure you are, and type or dictate your thinking. Once answered (or replied to in the
// chat) it collapses into a compact summary.
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { DrawButton, PlotButton } from "@/components/draw/panel";
import { GoingOut, padRow } from "@/components/draw/picture";
import { SayQuestion } from "@/components/speech/say-question";
import { dictationKey, MicButton, Recording, useBox, useDictating } from "@/components/voice/dictate";
import { voice } from "@/lib/voice";
import { insert } from "@/lib/voice/words";
import { mod } from "@/lib/keys";
import { languageName } from "@/lib/practice/code";
import type { Answer, Question } from "@/lib/schema/chat";
import { goesAlong, usePad } from "@/lib/draw/pads";
import { plots, takeAlong, type Along } from "@/lib/plot/drafts";
import { codeBox, codeKeys } from "./code-keys";
import { chosen, chosenUnknown, inner, Letter, letter, OptionText, QuestionText, shell } from "./parts";
import { QuestionSummary } from "./question-summary";
import "./question-card.css";

export type QuestionCardProps = {
  question: Question;
  /** The chat's pad: what is on it goes with the answer. */
  padKey: string;
  /** The chat it is in, once that has an id. */
  chatId?: string | null;
  /** The answer once given: the card shows it in a compact summary. */
  answered?: Answer;
  /** The drawing sent with the answer. */
  drawing?: ReactNode;
  /** The plot sent with it. */
  plot?: ReactNode;
  /** The files sent with it. */
  files?: ReactNode;
  /** How many files wait in the message box to go with the answer. */
  waiting?: number;
  /** What was said aloud with the answer (older chats). */
  said?: string;
  /** Read-only, e.g. while a reply streams. */
  disabled?: boolean;
  /** The user typed a message in the chat instead, which may or may not be an
   *  answer: show the question compactly. */
  skipped?: boolean;
  onSubmit(answer: Answer, along: Along): void;
  /** On a page of its own (components/practice): larger, without a frame. */
  page?: QuestionPage;
};
export type QuestionPage = {
  /** Belongs to the question: a picture. */
  figure?: ReactNode;
  /** The answer is code in this language. */
  code?: string;
  /** The answer may be long, so Enter adds a line and Ctrl+Enter submits. */
  long?: boolean;
  /** What stands in the box at first, and where what is written is kept. */
  text?: string;
  onText?(text: string): void;
  /** An open question can be answered so too. */
  onUnknown?(): void;
};

/** Longest answer or thinking the server accepts, in characters. */
const MAX_ANSWER_TEXT = 10_000;

// As in the composer: on touch screens Return adds a line and the button sends.
const onTouch = () => matchMedia("(pointer: coarse)").matches;

export function QuestionCard({ question, ...rest }: QuestionCardProps) {
  if (question.kind !== "say") return <Asked question={question} {...rest} />;
  // Nothing drawn goes with something said.
  return <SayQuestion {...rest} question={question} onSubmit={(answer) => rest.onSubmit(answer, {})} />;
}
function Asked({
  question,
  padKey,
  chatId,
  answered,
  drawing,
  plot,
  files,
  waiting = 0,
  said,
  disabled = false,
  skipped = false,
  onSubmit,
  page,
}: QuestionCardProps & { question: Exclude<Question, { kind: "say" }> }) {
  const id = useId();
  const [choice, setChoice] = useState<number | "unknown" | null>(null);
  // Unset until they set it, so the middle is only sent when it was meant.
  const [confidence, setConfidence] = useState<number | null>(null);
  // The thinking for a choice question, the answer itself for an open one.
  const [text, setText] = useState(page?.text ?? "");
  useEffect(() => void page?.onText?.(text), [text]);
  const [dictated, setDictated] = useState(false);
  const [nudge, setNudge] = useState("");
  const root = useRef<HTMLElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const lastSent = useRef(0);
  const refocus = useRef(false);

  // A second Enter before the chat has taken the answer is ignored; once the
  // card is answered, reopened or re-enabled, sending works again.
  useEffect(() => {
    lastSent.current = 0;
  }, [answered, disabled]);

  // After sending, keep keyboard focus on the card as it collapses.
  useLayoutEffect(() => {
    if (!answered || !refocus.current) return;
    refocus.current = false;
    const focused = document.activeElement;
    if (!focused || focused === document.body || root.current?.contains(focused)) root.current?.focus();
  }, [answered]);

  const open = question.kind === "open";
  const drawn = goesAlong(usePad(padKey));
  const plotted = plots.goesAlong(plots.use(padKey));
  const unknown = choice === "unknown";
  const answeredIt = open ? !!text.trim() || drawn || plotted : choice !== null;
  const unrated = question.confidence && !unknown && confidence === null;
  const valid = answeredIt && !unrated;

  const rate = (to: number) => {
    setConfidence(to);
    setNudge("");
  };
  const choose = (to: number | "unknown") => {
    setChoice(to);
    setNudge("");
  };

  const place = useRef<number>(undefined);
  /** Submit was pressed while words were still on their way. */
  const early = useRef(false);
  const dictation = {
    id: id + "text",
    root: () => root.current,
    enabled: () => !disabled && !answered && !skipped,
    chat: () => chatId ?? undefined,
    put: (said: string) => {
      const el = box.current;
      if (!el) return;
      const next = insert(el.value, el.selectionStart, el.selectionEnd, said);
      place.current = next.caret;
      setText(next.text.slice(0, MAX_ANSWER_TEXT));
      setDictated(true);
      setNudge(early.current ? "Read what you said, then submit." : "");
      early.current = false;
      if (!onTouch()) el.focus();
    },
  };
  useBox(dictation);
  const dictating = useDictating(dictation.id);
  useLayoutEffect(() => {
    if (place.current === undefined) return;
    box.current?.setSelectionRange(place.current, place.current);
    place.current = undefined;
  }, [text]);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (disabled || answered || skipped || Date.now() - lastSent.current < 1000) return;
    // Its words are read before they are sent.
    if (dictating) {
      early.current = true;
      return voice.finish();
    }
    if (answeredIt && unrated) {
      setNudge("Set how sure you are first.");
      root.current?.querySelector<HTMLInputElement>("input[type=range]")?.focus();
      return;
    }
    if (!answeredIt) {
      setNudge(!open ? "Choose an answer first." : voice.canDictate ? "Write, say or draw an answer first." : "Write or draw an answer first.");
      const first = open ? box.current : root.current?.querySelector<HTMLInputElement>("input[type=radio]");
      first?.focus();
      return;
    }
    lastSent.current = Date.now();
    const along = drawn || plotted ? await takeAlong(padKey) : {};
    const written = text.trim();
    const answer: Answer = { questionId: question.id };
    if (question.kind === "choice") {
      answer.choice = choice!;
      if (confidence !== null && question.confidence && !unknown) answer.confidence = confidence;
      if (written) answer.thinking = written;
    } else {
      if (written) answer.text = written;
      if (confidence !== null && question.confidence) answer.confidence = confidence;
    }
    if (written && dictated) answer.dictated = true;
    refocus.current = true;
    onSubmit(answer, along);
  }

  function onKeyDown(e: KeyboardEvent<HTMLFormElement>) {
    if (dictating && e.target === box.current && dictationKey(e)) return;
    if (e.key !== "Enter" || e.shiftKey || e.altKey || e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement;
    // Buttons, links and disclosure toggles keep their own Enter.
    if (target.closest("button, a, summary")) return;
    if (target instanceof HTMLTextAreaElement && (onTouch() || page?.long) && !e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    void submit();
  }

  if (answered || skipped)
    return <QuestionSummary question={question} answer={answered} drawing={drawing} plot={plot} files={files} said={said} root={root} />;

  const questionId = id + "question";
  const textId = id + "text";
  const sliderId = id + "confidence";
  const placeholder = open
    ? (question.placeholder ?? "What do you think, and why?")
    : unknown
      ? "What do you know so far?"
      : "How did you get there?";

  const going = [...(drawn ? ["drawing"] : []), ...(plotted ? ["plot"] : []), ...(waiting ? [waiting === 1 ? "file" : "files"] : [])];
  const goes = !going.length ? "" : drawn && plotted && !waiting ? "Both go with it." : `Your ${going.join(" and ")} ${going.length > 1 || waiting > 1 ? "go" : "goes"} with it.`;
  const label = "text-[13px] leading-[1.4] font-semibold";
  const quiet = disabled && "opacity-50";
  const textBox = (
    <div className={cn("mt-5", quiet)}>
      <div className="mb-2 flex items-baseline gap-2">
        <label htmlFor={textId} className={label}>
          {open ? "Your answer" : "Your thinking"}
          {page?.code && <span className="font-normal text-muted-foreground"> in {languageName(page.code)}</span>}
        </label>
        {!open && <span className="text-xs leading-normal text-faint">Optional</span>}
        {question.sketch && (
          <span className="ml-auto text-[13px] leading-normal text-muted-foreground">A drawing would help here.</span>
        )}
      </div>
      <div
        className={cn(
          "@container/pads rounded-xl border border-input bg-[color-mix(in_srgb,var(--background)_70%,var(--raised))] pt-[9px] pr-2 pb-2 pl-3 transition-[border-color,box-shadow] duration-120 has-[textarea:focus-visible]:border-brand has-[textarea:focus-visible]:shadow-[0_0_0_1px_var(--brand)]",
        )}
      >
        <textarea
          ref={box}
          id={textId}
          className={cn(writing, "resize-none placeholder:text-faint", page && "text-[15.5px]", page?.long && "max-h-[46dvh] min-h-[132px]", page?.code && codeBox)}
          {...(page?.code ? codeKeys(page.code) : {})}
          rows={3}
          maxLength={MAX_ANSWER_TEXT}
          value={text}
          placeholder={placeholder}
          aria-required={open || undefined}
          aria-describedby={open ? questionId : undefined}
          onChange={(e) => {
            setText(e.target.value);
            if (!e.target.value.trim()) setDictated(false);
            setNudge("");
          }}
        />
        <div className={cn("@container mt-1 -ml-1 flex min-h-10 items-center gap-1.5 pointer-coarse:min-h-[46px]", padRow)}>
          <DrawButton
            disabled={disabled}
            className={cn(
              "size-10 border-input hover:not-disabled:bg-accent aria-expanded:bg-accent pointer-coarse:size-[46px]",
              question.sketch && "border-brand-line bg-brand-soft aria-expanded:bg-brand-soft [&_svg]:text-brand-ink",
            )}
          />
          <PlotButton disabled={disabled} className="size-10 border-input hover:not-disabled:bg-accent aria-expanded:bg-accent pointer-coarse:size-[46px]" />
          <GoingOut padKey={padKey} />
          {dictating ? (
            <Recording id={dictation.id} />
          ) : (
            <>
              <span className="ml-1.5 min-w-0 flex-1 truncate text-[13px] text-faint">
                <span className="@max-[300px]:hidden">{goes || (text || page ? "" : "Half-formed thoughts are fine.")}</span>
              </span>
              {!page?.code && <MicButton box={dictation} disabled={disabled} focus={() => box.current} />}
            </>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <form
      ref={root as RefObject<HTMLFormElement | null>}
      data-question-card
      className={page ? "@container/card block text-left text-sm leading-normal" : shell}
      aria-label="Question"
      noValidate
      onSubmit={submit}
      onKeyDown={onKeyDown}
    >
      <fieldset className={page ? "min-w-0" : inner} disabled={disabled}>
        <QuestionText id={questionId} text={question.question} className={page && onItsPage} />
        {page?.figure}
        {question.kind === "choice" && (
          <div className={cn("mt-4 grid gap-2", quiet)} role="radiogroup" aria-labelledby={questionId}>
            {question.options.map((option, i) => (
              <Option
                key={i}
                name={id + "choice"}
                checked={choice === i}
                disabled={disabled}
                mark={letter(i)}
                onChoose={() => choose(i)}
              >
                <span className="sr-only">{letter(i)}: </span>
                <OptionText text={option} className="flex-1" />
              </Option>
            ))}
            <Option
              name={id + "choice"}
              checked={unknown}
              disabled={disabled}
              mark="?"
              unknown
              onChoose={() => choose("unknown")}
            >
              <span className="min-w-0 flex-1">I don't know</span>
            </Option>
          </div>
        )}
        {open && textBox}
        {question.confidence && !unknown && (
          <div className={cn("mt-5", quiet)}>
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor={sliderId} className={label}>
                How sure are you?
              </label>
              <output
                htmlFor={sliderId}
                className={cn(
                  "min-w-[4.5ch] text-right leading-normal tabular-nums",
                  confidence === null ? "text-xs text-faint" : "text-sm font-[650]",
                )}
                aria-hidden="true"
              >
                {confidence === null ? "Not set" : confidence + " %"}
              </output>
            </div>
            <input
              id={sliderId}
              className={cn("confidence mt-0.5 block h-[30px] w-full bg-transparent", !disabled && "cursor-pointer")}
              type="range"
              min={0}
              max={100}
              step={5}
              value={confidence ?? 50}
              data-unset={confidence === null || undefined}
              aria-valuetext={confidence === null ? "Not set" : confidence + " %"}
              style={{ "--value": confidence === null ? 0 : confidence / 100 } as CSSProperties}
              onChange={(e) => rate(Number(e.target.value))}
              // Choosing the middle, where it already is, changes nothing.
              onPointerUp={(e) => rate(Number(e.currentTarget.value))}
              onKeyDown={(e) => {
                if (e.key !== " ") return;
                e.preventDefault();
                rate(Number(e.currentTarget.value));
              }}
            />
            <div className="-mt-0.5 flex justify-between gap-3 text-[11.5px] text-faint" aria-hidden="true">
              <span>Guessing</span>
              <span>Certain</span>
            </div>
          </div>
        )}
        {!open && textBox}
        <div className="mt-4 flex items-center gap-3">
          <div className="min-w-0 flex-1 text-xs leading-[1.4]">
            <p className="font-[550] text-warn" role="status">
              {nudge}
            </p>
            {!nudge && (
              <p
                className={cn(
                  "text-faint @max-[460px]/card:hidden pointer-coarse:hidden [&_kbd]:font-sans [&_kbd]:text-xs [&_kbd]:text-muted-foreground",
                  disabled && "invisible",
                )}
              >
                {page?.long ? (
                  <>
                    <kbd>{mod}</kbd>+<kbd>Enter</kbd> to submit
                    {page.code && (
                      <>
                        {" "}
                        · <kbd>Tab</kbd> indents<span className="sr-only">. Press Escape first to leave the box with Tab.</span>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <kbd>Enter</kbd> to submit · <kbd>Shift</kbd>+<kbd>Enter</kbd> for a new line
                  </>
                )}
              </p>
            )}
          </div>
          {page?.onUnknown && open && (
            <Button type="button" variant="ghost" className="h-[38px] pointer-coarse:h-11" disabled={disabled} onClick={page.onUnknown}>
              I don’t know
            </Button>
          )}
          <Button
            type="submit"
            className="h-[38px] border-0 px-[18px] font-semibold transition-[background-color,color,scale] active:not-aria-disabled:scale-97 disabled:bg-input disabled:text-faint disabled:opacity-100 aria-disabled:cursor-default aria-disabled:bg-input! aria-disabled:text-faint pointer-coarse:h-11 pointer-coarse:px-[22px]"
            aria-disabled={!valid || undefined}
          >
            Submit answer
          </Button>
        </div>
      </fieldset>
    </form>
  );
}

/** A question that has the page to itself. */
export const onItsPage = "text-[18px] leading-[1.55] font-[550] @max-[460px]/card:text-[17px]";
const writing =
  "block max-h-[min(280px,40dvh)] min-h-[66px] w-full field-sizing-content py-[3px] pr-1.5 text-[14.5px] leading-normal outline-none";

function Option({
  name,
  checked,
  disabled,
  mark,
  unknown,
  onChoose,
  children,
}: {
  name: string;
  checked: boolean;
  disabled: boolean;
  /** What the circle shows. */
  mark: string;
  /** "I don't know" is an honest non-answer: quieter, and neutral when chosen. */
  unknown?: boolean;
  onChoose: () => void;
  children: ReactNode;
}) {
  return (
    <label
      className={cn(
        "group/option relative flex min-h-12 items-start gap-3 rounded-[12px] border border-input bg-[color-mix(in_srgb,var(--foreground)_2%,var(--raised))] px-3.5 py-3 text-[14.5px] leading-normal font-[450] transition-[background-color,border-color,box-shadow] duration-120 outline-offset-2 has-focus-visible:outline-2 has-focus-visible:outline-brand @max-[460px]/card:gap-[11px] @max-[460px]/card:px-3 @max-[460px]/card:py-[11px]",
        unknown && "min-h-[46px] border-dashed bg-transparent text-muted-foreground",
        !disabled && "cursor-pointer hover:border-foreground/30 hover:bg-secondary",
        checked &&
          (unknown
            ? "border-solid border-muted-foreground bg-secondary text-foreground shadow-[inset_0_0_0_1px_var(--muted-foreground)] hover:border-muted-foreground"
            : "border-brand bg-[color-mix(in_srgb,var(--brand)_13%,var(--raised))] shadow-[inset_0_0_0_1px_var(--brand)] hover:border-brand hover:bg-[color-mix(in_srgb,var(--brand)_13%,var(--raised))]"),
      )}
    >
      <input
        type="radio"
        className="pointer-events-none absolute top-1/2 left-[27px] size-px opacity-0"
        name={name}
        value={mark}
        checked={checked}
        onChange={onChoose}
      />
      <Letter
        className={cn(
          unknown && !checked && "border-dashed",
          checked
            ? unknown
              ? chosenUnknown
              : chosen
            : "group-hover/option:border-foreground/40 group-hover/option:text-foreground",
        )}
      >
        {mark}
      </Letter>
      {children}
    </label>
  );
}
