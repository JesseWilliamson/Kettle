"use client";

// A question in the chat (cloud/TEACHER.md): pick an option or write an answer,
// say how sure you are, and think aloud. Once answered (or replied to in the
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
import { DraftDrawing, ThinkpadButton } from "@/components/thinkpad/thinkpad";
import { MicButton } from "@/components/voice/mic-button";
import { useVoiceBox } from "@/components/voice/use-voice-box";
import { VoiceControls, voiceRow } from "@/components/voice/voice-controls";
import { VoiceNote } from "@/components/voice/voice-note";
import { VoiceWords } from "@/components/voice/voice-words";
import { appendText, useDictation } from "@/lib/dictation";
import type { Answer, Question } from "@/lib/schema/chat";
import { finishDraft, padInUse, usePad, type PadDraft } from "@/lib/thinkpad/pads";
import { chosen, chosenUnknown, Head, inner, Letter, letter, OptionText, QuestionText, shell } from "./parts";
import { QuestionSummary } from "./question-summary";
import "./question-card.css";

export type QuestionCardProps = {
  question: Question;
  /** Where its drawing is kept until sent. */
  padKey: string;
  /** The answer once given: the card shows it in a compact summary. */
  answered?: Answer;
  /** The drawing sent with the answer. */
  drawing?: ReactNode;
  /** Read-only, e.g. while a reply streams. */
  disabled?: boolean;
  /** The user typed a message in the chat instead, which may or may not be an
   *  answer: show the question compactly. */
  skipped?: boolean;
  onSubmit(answer: Answer, drawn?: PadDraft): void;
};

/** Longest answer or thinking the server accepts, in characters. */
const MAX_ANSWER_TEXT = 10_000;

// As in the composer: on touch screens Return adds a line and the button sends.
const onTouch = () => matchMedia("(pointer: coarse)").matches;

export function QuestionCard({
  question,
  padKey,
  answered,
  drawing,
  disabled = false,
  skipped = false,
  onSubmit,
}: QuestionCardProps) {
  const id = useId();
  const [choice, setChoice] = useState<number | "unknown" | null>(null);
  const [confidence, setConfidence] = useState(50);
  // The thinking for a choice question, the answer itself for an open one.
  const [text, setText] = useState("");
  const [dictated, setDictated] = useState(false);
  const [nudge, setNudge] = useState("");
  const root = useRef<HTMLElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const tools = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const lastSent = useRef(0);
  const refocus = useRef(false);

  const dictation = useDictation({
    onText(words) {
      setText((t) => appendText(t, words, MAX_ANSWER_TEXT));
      setDictated(true);
      setNudge("");
    },
    room: () => MAX_ANSWER_TEXT - text.length,
  });
  const { take, active: recording, words } = dictation;
  const focusBox = useVoiceBox(dictation, root, box, disabled);
  useEffect(() => {
    if (answered || skipped) take();
  }, [answered, skipped, take]);
  // Starting, and as the words grow the box, keep its controls on screen,
  // unless you scrolled away from them, say to reread the question.
  useLayoutEffect(() => {
    const scroller = tools.current?.closest("[data-scroller]");
    if (!recording || !tools.current || !scroller) {
      follow.current = true;
      return;
    }
    const edge = scroller.getBoundingClientRect().bottom - 12;
    const over = tools.current.getBoundingClientRect().bottom - edge;
    if (over > 0 && follow.current) scroller.scrollTop += over;
    follow.current = tools.current.getBoundingClientRect().bottom <= edge + 1;
  }, [recording, words]);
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
  // Words still being recognised count: they're sent with the answer.
  const { draft, marked } = usePad(padKey);
  const drawn = !!draft || !!marked;
  const valid = open ? !!(text.trim() || words || drawn) : choice !== null;
  const unknown = choice === "unknown";

  const choose = (to: number | "unknown") => {
    setChoice(to);
    setNudge("");
  };

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (disabled || answered || skipped || Date.now() - lastSent.current < 1000) return;
    if (!valid) {
      setNudge(open ? "Write or draw an answer first." : "Choose an answer first.");
      const first = open ? box.current : root.current?.querySelector<HTMLInputElement>("input[type=radio]");
      first?.focus();
      return;
    }
    lastSent.current = Date.now();
    const sketch = padInUse(padKey) ? await finishDraft(padKey) : undefined;
    const spoken = take();
    const said = appendText(text, spoken, MAX_ANSWER_TEXT).trim();
    const fromMic = dictated || !!spoken;
    // Kept here too, in case the answer isn't taken and the card reopens.
    if (spoken) {
      setText(said);
      setDictated(true);
    }
    const answer: Answer = { questionId: question.id };
    if (question.kind === "choice") {
      answer.choice = choice!;
      if (question.confidence && !unknown) answer.confidence = confidence;
      if (said) answer.thinking = said;
      if (said && fromMic) answer.dictated = true;
    } else {
      if (said) answer.text = said;
      if (question.confidence) answer.confidence = confidence;
      if (fromMic) answer.dictated = true;
    }
    refocus.current = true;
    onSubmit(answer, sketch);
  }

  function onKeyDown(e: KeyboardEvent<HTMLFormElement>) {
    if (e.key !== "Enter" || e.shiftKey || e.altKey || e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement;
    // Buttons, links and disclosure toggles keep their own Enter.
    if (target.closest("button, a, summary")) return;
    if (target instanceof HTMLTextAreaElement && onTouch() && !e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    void submit();
  }

  if (answered || skipped) return <QuestionSummary question={question} answer={answered} drawing={drawing} root={root} />;

  const labelId = id + "label";
  const questionId = id + "question";
  const textId = id + "text";
  const sliderId = id + "confidence";
  const placeholder = open
    ? (question.placeholder ?? "What do you think, and why?")
    : unknown
      ? "What do you know so far?"
      : "How did you get there?";

  const label = "text-[13px] leading-[1.4] font-semibold";
  const quiet = disabled && "opacity-50";
  const textBox = (
    <div className={cn("mt-5", quiet)}>
      <div className="mb-2 flex items-baseline gap-2">
        <label htmlFor={textId} className={label}>
          {open ? "Your answer" : "Your thinking"}
        </label>
        {!open && <span className="text-xs leading-normal text-faint">Optional</span>}
        {question.sketch && (
          <span className="ml-auto text-[13px] leading-normal text-muted-foreground">A drawing would help here.</span>
        )}
      </div>
      <div
        className={cn(
          "rounded-xl border border-input bg-[color-mix(in_srgb,var(--background)_70%,var(--raised))] pt-[9px] pr-2 pb-2 pl-3 transition-[border-color,box-shadow] duration-120 has-[textarea:focus-visible]:border-brand has-[textarea:focus-visible]:shadow-[0_0_0_1px_var(--brand)]",
          recording && "border-brand-line shadow-[0_0_0_3px_var(--brand-soft)]",
        )}
      >
        {recording && <VoiceWords dictation={dictation} text={text} className={writing} />}
        <textarea
          ref={box}
          hidden={recording}
          id={textId}
          className={cn(writing, "resize-none placeholder:text-faint")}
          rows={3}
          maxLength={MAX_ANSWER_TEXT}
          value={text}
          placeholder={placeholder}
          aria-required={open || undefined}
          aria-describedby={open ? questionId : undefined}
          onChange={(e) => {
            setText(e.target.value);
            if (!e.target.value) setDictated(false);
            setNudge("");
          }}
        />
        <DraftDrawing padKey={padKey} className="my-1 -ml-1" />
        <div className={cn(voiceRow, "mt-1 -ml-1 min-h-10 pointer-coarse:min-h-[46px]")} ref={tools}>
          {recording ? (
            <VoiceControls dictation={dictation} className="mr-0 @max-[440px]/voice:mr-0" />
          ) : (
            <>
              <MicButton dictation={dictation} disabled={disabled} label="Think aloud" />
              <ThinkpadButton
                padKey={padKey}
                disabled={disabled}
                className={cn(
                  "ml-1.5 h-10 gap-2 border-input pr-4 pl-3.5 text-sm font-semibold first:ml-0 hover:not-disabled:bg-accent aria-expanded:bg-accent pointer-coarse:h-[46px] pointer-coarse:text-[15px]",
                  question.sketch && "border-brand-line bg-brand-soft [&_svg]:text-brand-ink",
                )}
              />
              <span className="ml-3 min-w-0 text-[13px] text-faint @max-[540px]/voice:hidden">
                {text || drawn ? "to add more" : "or type. Half-formed thoughts are fine."}
              </span>
            </>
          )}
        </div>
      </div>
      <VoiceNote dictation={dictation} refocus={focusBox} className="mt-2" />
    </div>
  );

  return (
    <form
      ref={root as RefObject<HTMLFormElement | null>}
      data-question-card
      className={shell}
      aria-labelledby={labelId}
      noValidate
      onSubmit={submit}
      onKeyDown={onKeyDown}
    >
      <fieldset className={inner} disabled={disabled}>
        <Head id={labelId} />
        <QuestionText id={questionId} text={question.question} />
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
                className="min-w-[4.5ch] text-right text-sm leading-normal font-[650] tabular-nums"
                aria-hidden="true"
              >
                {confidence} %
              </output>
            </div>
            <input
              id={sliderId}
              className={cn("confidence mt-0.5 block h-[30px] w-full bg-transparent", !disabled && "cursor-pointer")}
              type="range"
              min={0}
              max={100}
              step={5}
              value={confidence}
              aria-valuetext={confidence + " %"}
              style={{ "--value": confidence / 100 } as CSSProperties}
              onChange={(e) => setConfidence(Number(e.target.value))}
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
                <kbd>Enter</kbd> to submit · <kbd>Shift</kbd>+<kbd>Enter</kbd> for a new line
              </p>
            )}
          </div>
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

/** The text area, and the words that stand in for it while recording. */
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
