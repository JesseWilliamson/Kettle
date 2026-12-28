"use client";

// Something to write in a language being learnt (lib/schema/words.ts): one task, one
// field, and Enter checks it. A lesson has dozens of these, so the next one takes the
// focus by itself. Once it is sent, written.tsx shows what came of it.
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { dirOf, ListenButton } from "@/components/speech/parts";
import type { Answer, Question } from "@/lib/schema/chat";
import { GAP } from "@/lib/schema/words";
import type { Along } from "@/lib/plot/drafts";
import { useSpeaks } from "@/lib/speech/player";
import { forgetUnsent, keepUnsent, unsentOf } from "@/lib/speech/unsent";
import { inner, layOutAnew, QuestionText, shell } from "./parts";
import { Written } from "./written";

export type Write = Extract<Question, { kind: "write" }>;
export type WriteQuestionProps = {
  question: Write;
  padKey: string;
  chatId?: string | null;
  answered?: Answer;
  drawing?: ReactNode;
  /** The reply is still coming. */
  disabled?: boolean;
  /** They wrote in the chat instead. */
  skipped?: boolean;
  onSubmit(answer: Answer, along: Along): void;
};
/** The longest answer the server compares, in characters. */
const MOST = 1000;
const onTouch = () => matchMedia("(pointer: coarse)").matches;
/** The same on every card, unlike a phrase to say: in a lesson the eye should know where to look. */
const sizeOf = (text: string) =>
  text.length > 70
    ? "text-[17px] leading-[1.5] font-[550] @max-[460px]/card:text-[16.5px]"
    : "text-[21px] leading-[1.4] font-[600] tracking-[-0.012em] @max-[460px]/card:text-[19px]";

/** Nobody is busy elsewhere: the message box has the focus whenever nothing else does. */
function idle() {
  const at = document.activeElement;
  if (getSelection()?.isCollapsed === false) return false;
  if (!at || at === document.body) return true;
  if (at instanceof HTMLTextAreaElement) return at.id.startsWith("message-") && !at.value;
  return !!at.closest("[data-question-card]") && !(at instanceof HTMLInputElement);
}

export function WriteQuestion({ question, answered, drawing, disabled = false, skipped = false, onSubmit }: WriteQuestionProps) {
  const id = useId();
  const pieces = question.task === "gap" ? (question.shown ?? "").split(GAP) : [];
  const [texts, setTexts] = useState(() => unsentOf(question.id) ?? Array.from({ length: Math.max(1, pieces.length - 1) }, () => ""));
  const [nudge, setNudge] = useState("");
  const [silent, setSilent] = useState<string>();
  const root = useRef<HTMLElement>(null);
  const fields = useRef<(HTMLInputElement | HTMLTextAreaElement | null)[]>([]);
  const lastSent = useRef(0);
  const refocus = useRef(false);
  const speaks = useSpeaks(question.lang);
  const over = !!answered || skipped;

  const write = (at: number, text: string) => {
    const next = texts.map((t, i) => (i === at ? text : t));
    setTexts(next);
    setNudge("");
    keepUnsent(question.id, next);
  };
  // Until the server has it, an answer can still come back.
  useEffect(() => {
    if (over && !disabled) forgetUnsent(question.id);
  }, [over, disabled]);
  // A second Enter before the chat has taken the answer is ignored.
  useEffect(() => {
    lastSent.current = 0;
  }, [answered, disabled]);

  useLayoutEffect(() => {
    if (!disabled) fields.current.forEach(layOutAnew);
  }, [disabled]);
  // After the message box, which takes the focus when a chat opens.
  useEffect(() => {
    if (disabled || over || onTouch()) return;
    const soon = requestAnimationFrame(() => idle() && fields.current[0]?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(soon);
  }, [disabled, over]);
  // After sending, keep keyboard focus on the card as it collapses.
  useLayoutEffect(() => {
    if (!over || !refocus.current) return;
    refocus.current = false;
    const focused = document.activeElement;
    if (!focused || focused === document.body || root.current?.contains(focused)) root.current?.focus({ preventScroll: true });
  }, [over]);

  const empty = texts.findIndex((t) => !t.trim());
  const several = question.task === "own";
  const send = (answer: Omit<Answer, "questionId">, along: Along = {}) => {
    if (disabled || over || Date.now() - lastSent.current < 1000) return;
    lastSent.current = Date.now();
    refocus.current = true;
    onSubmit({ questionId: question.id, ...answer }, along);
  };
  const check = () => {
    if (disabled || over) return;
    if (empty >= 0) {
      setNudge(pieces.length > 2 ? "Fill every gap first." : "Write something first.");
      fields.current[empty]?.focus();
      return;
    }
    const text = pieces.length ? pieces.map((piece, i) => piece + (texts[i]?.trim() ?? "")).join("") : texts[0].trim();
    send({ text });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== "Enter" || e.shiftKey || e.altKey || e.nativeEvent.isComposing) return;
    if ((e.target as HTMLElement).closest("button, a, [role=button]")) return;
    // Sentences of their own have several lines.
    if (several && !e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    check();
  };

  if (over) return <Written question={question} answer={answered} waiting={disabled} drawing={drawing} root={root} />;

  const headingId = id + "heading";
  const shownId = id + "shown";
  const quiet = disabled && "opacity-50";
  const { shown } = question;
  /** What goes into the field: an answer in their own language, or in the one they learn. */
  const lang = question.task === "understand" || question.task === "listen" ? undefined : question.lang;
  const bare = { lang, dir: "auto", autoCorrect: "off", autoCapitalize: "off", autoComplete: "off", spellCheck: false, enterKeyHint: several ? undefined : ("done" as const) };
  return (
    <form
      ref={root as RefObject<HTMLFormElement | null>}
      data-question-card
      className={shell}
      aria-label="Question"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        check();
      }}
      onKeyDown={onKeyDown}
    >
      <fieldset className={inner} disabled={disabled}>
        <QuestionText id={headingId} text={question.question} className={cn(!several && "text-[13px] leading-[1.45] font-semibold tracking-normal text-muted-foreground @max-[460px]/card:text-[13px]")} />
        {pieces.length > 0 ? (
          <div lang={lang} dir={dirOf(question.lang)} className={cn(sizeOf(shown!), "mt-2 text-pretty wrap-anywhere", quiet)} id={shownId}>
            {pieces.map((piece, i) => (
              <span key={i}>
                {piece}
                {i < pieces.length - 1 && (
                  <input
                    ref={(el) => void (fields.current[i] = el)}
                    {...bare}
                    className="mx-0.5 field-sizing-content min-w-[3.2em] max-w-full rounded-lg border border-input pointer-coarse:py-1 bg-[color-mix(in_srgb,var(--background)_70%,var(--raised))] px-2 py-0.5 text-center outline-none transition-[border-color,box-shadow] duration-120 focus-visible:border-brand focus-visible:shadow-[0_0_0_1px_var(--brand)]"
                    aria-label={pieces.length > 2 ? `Gap ${i + 1} of ${pieces.length - 1}` : "The missing word"}
                    aria-describedby={question.meaning && id + "meaning"}
                    maxLength={100}
                    value={texts[i]}
                    onChange={(e) => write(i, e.target.value)}
                  />
                )}
              </span>
            ))}
          </div>
        ) : (
          shown && (
            <div className="mt-1.5 flex items-start gap-3">
              <div id={shownId} lang={question.task === "translate" ? undefined : question.lang} dir="auto" className={cn(sizeOf(shown), "min-w-0 flex-1 text-start text-pretty wrap-anywhere")}>
                {shown}
              </div>
              {question.task === "understand" && speaks && (
                <ListenButton phrase={{ lang: question.lang, text: shown }} onFail={setSilent} className="-my-1 @max-[460px]/card:size-10 @max-[460px]/card:p-0 pointer-coarse:-my-2 @max-[460px]/card:pointer-coarse:size-11">
                  <span className="@max-[460px]/card:hidden">Listen</span>
                </ListenButton>
              )}
            </div>
          )
        )}
        {question.meaning && (
          <div id={id + "meaning"} className="mt-1.5 text-[14px] leading-normal text-muted-foreground">
            {question.meaning}
          </div>
        )}
        {!pieces.length && (
          <div
            className={cn(
              "mt-3.5 rounded-xl border border-input bg-[color-mix(in_srgb,var(--background)_70%,var(--raised))] px-3.5 py-2.5 transition-[border-color,box-shadow] duration-120 has-[textarea:focus-visible]:border-brand has-[textarea:focus-visible]:shadow-[0_0_0_1px_var(--brand)]",
              quiet,
            )}
          >
            <textarea
              ref={(el) => void (fields.current[0] = el)}
              {...bare}
              rows={1}
              className="block max-h-[40dvh] w-full resize-none field-sizing-content text-[18px] leading-[1.5] outline-none placeholder:text-faint"
              aria-label="Your answer"
              aria-required
              aria-describedby={headingId + (shown ? " " + shownId : "")}
              maxLength={MOST}
              value={texts[0]}
              onChange={(e) => write(0, several ? e.target.value : e.target.value.replace(/\n/g, " "))}
            />
          </div>
        )}
        {silent && (
          <p className="mt-2 text-[13px] leading-normal text-muted-foreground" role="status">
            {silent}
          </p>
        )}
        <div className="mt-3.5 flex items-center gap-2">
          <div className="mr-auto min-w-0 text-xs leading-[1.4]">
            <p className="font-[550] text-warn" role="status">
              {nudge}
            </p>
            {!nudge && (
              <p className={cn("text-faint @max-[460px]/card:hidden pointer-coarse:hidden [&_kbd]:font-sans [&_kbd]:text-xs [&_kbd]:text-muted-foreground", disabled && "invisible")}>
                <kbd>Enter</kbd> to check
              </p>
            )}
          </div>
          <Button type="button" variant="ghost" className="h-[38px] text-muted-foreground pointer-coarse:h-11" onClick={() => send({ pass: "show" })}>
            Show me
          </Button>
          <Button
            type="submit"
            className="h-[38px] border-0 px-[18px] font-semibold transition-[background-color,color,scale] active:not-aria-disabled:scale-97 disabled:bg-input disabled:text-faint disabled:opacity-100 aria-disabled:cursor-default aria-disabled:bg-input! aria-disabled:text-faint pointer-coarse:h-11 pointer-coarse:px-[22px]"
            aria-disabled={empty >= 0 || undefined}
          >
            Check
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
