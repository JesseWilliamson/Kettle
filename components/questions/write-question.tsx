"use client";

// Something to write in a language being learnt (lib/schema/words.ts): one task, one
// field, and Enter checks it. A lesson has dozens of these, so the next one takes the
// focus by itself. Once it is sent, written.tsx shows what came of it.
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { CornerDownLeft, Keyboard, PenLine } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { NewWords, useAppearing } from "@/components/speech/new-words";
import { dirOf, ListenButton, SoundIcon, voiceTrouble } from "@/components/speech/parts";
import { device } from "@/lib/account";
import { composing } from "@/lib/composing";
import type { Answer, Question } from "@/lib/schema/chat";
import { GAP } from "@/lib/schema/words";
import { goesAlong, leaveOut, takeDrawing, usePad } from "@/lib/draw/pads";
import { openPad, panelNow } from "@/lib/draw/panel";
import type { Along } from "@/lib/plot/drafts";
import { wasSaid } from "@/lib/speech/by-itself";
import { languageName } from "@/lib/speech/languages";
import { playQuestion, questionKey, stopPlaying, usePlaying, useSpeaks } from "@/lib/speech/player";
import { forgetUnsent, keepUnsent, unsentOf } from "@/lib/speech/unsent";
import { ByHand, usedSheet } from "./by-hand";
import { KeyboardHint, Letters, typedMark } from "./letters";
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
  /** They said in this chat that they can't listen now: nothing is said by itself. */
  hushed?: boolean;
  /** Puts a text into the message box. */
  toMessage?(text: string): void;
  onSubmit(answer: Answer, along: Along): void;
};
/** The longest answer the server compares, in characters. */
const MOST = 1000;
const onTouch = () => matchMedia("(pointer: coarse)").matches;
const onMac = () => /Mac|iPhone|iPad/.test(navigator.platform);

/** What is read: the same size on every card, unlike a phrase to say, so that the eye
    knows where to look. A word to copy is as large as a model has to be. */
const sizeOf = (text: string, copied = false) =>
  copied && text.length <= 12
    ? /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Devanagari}\p{Script=Arabic}\p{Script=Hebrew}]/u.test(text)
      ? "text-[52px] leading-[1.3] font-[450]"
      : "text-[38px] leading-[1.25] font-[550] tracking-[-0.015em]"
    : text.length > 70
      ? "text-[17px] leading-[1.5] font-[550] @max-[460px]/card:text-[16.5px]"
      : "text-[21px] leading-[1.4] font-[600] tracking-[-0.012em] @max-[460px]/card:text-[19px]";
const heading = "text-[13px] leading-[1.45] font-semibold tracking-normal text-muted-foreground @max-[460px]/card:text-[13px]";
const toHear = (task: Write["task"]) => task === "listen" || task === "dictation";
const quietButton = "h-[38px] px-2.5 text-[13px] font-[550] text-muted-foreground pointer-coarse:h-11";

/** Nobody is busy elsewhere: the message box has the focus whenever nothing else does. */
function idle() {
  const at = document.activeElement;
  if (getSelection()?.isCollapsed === false) return false;
  if (!at || at === document.body) return true;
  if (at instanceof HTMLTextAreaElement) return at.id.startsWith("message-") && !at.value;
  return !!at.closest("[data-question-card]") && !(at instanceof HTMLInputElement);
}

export function WriteQuestion({ question, padKey, chatId, answered, drawing, disabled = false, skipped = false, hushed = false, toMessage, onSubmit }: WriteQuestionProps) {
  const { task, lang, shown } = question;
  const id = useId();
  const pieces = task === "gap" ? (shown ?? "").split(GAP) : [];
  const [texts, setTexts] = useState(() => unsentOf(question.id) ?? Array.from({ length: Math.max(1, pieces.length - 1) }, () => ""));
  const [byHand, setByHand] = useState(question.by === "hand" && !texts[0]);
  const [nudge, setNudge] = useState("");
  const [silent, setSilent] = useState<string>();
  const root = useRef<HTMLElement>(null);
  const fields = useRef<(HTMLInputElement | HTMLTextAreaElement | null)[]>([]);
  /** Which of them was written in last. */
  const at = useRef(0);
  const board = useRef<HTMLButtonElement>(null);
  const lastSent = useRef(0);
  const refocus = useRef(false);
  const speaks = useSpeaks(lang);
  const pad = usePad(padKey);
  const drawn = goesAlong(pad);
  const over = !!answered || skipped;
  const hears = toHear(task);
  /** Without a voice there is nothing to listen to. The page has its words only where the browser has to say them. */
  const mute = hears && !!question.say && !speaks;
  const several = task === "own";
  /** Asked what something means, they answer in their own language. */
  const own = task === "understand" || task === "listen";

  const write = (at: number, text: string) => {
    const next = texts.map((t, i) => (i === at ? text : t));
    setTexts(next);
    setNudge("");
    keepUnsent(question.id, next);
  };
  // Until the server has it, an answer can still come back. And who asks something in
  // the chat meanwhile finds what they had written in the closed card.
  useEffect(() => {
    if (answered && !disabled) forgetUnsent(question.id);
  }, [answered, disabled]);
  const left = skipped && !answered && texts.some((t) => t.trim()) ? (pieces.length ? pieces.map((piece, i) => piece + (i < pieces.length - 1 ? texts[i]?.trim() || "…" : "")).join("") : texts[0].trim()) : "";
  const move = () => {
    toMessage?.(left);
    setTexts([""]);
    forgetUnsent(question.id);
  };
  // A second Enter before the chat has taken the answer is ignored.
  useEffect(() => {
    lastSent.current = 0;
  }, [answered, disabled]);
  // Who begins to draw now answers by hand, unless there are words already.
  const drew = useRef<boolean>(undefined);
  useEffect(() => {
    if (!pad.ready) return;
    if (drawn && drew.current === false && !over && question.by !== "keyboard" && !texts[0]) setByHand(true);
    if (drawn) setNudge("");
    drew.current = drawn;
  }, [pad.ready, drawn]);

  useLayoutEffect(() => {
    if (!disabled) fields.current.forEach((field) => field && layOutAnew(field));
  }, [disabled, byHand]);
  const focus = () => (byHand ? board.current : fields.current[0])?.focus({ preventScroll: true });
  // After the message box, which takes the focus when a chat opens.
  useEffect(() => {
    if (disabled || over || onTouch()) return;
    const soon = requestAnimationFrame(() => idle() && focus());
    return () => cancelAnimationFrame(soon);
  }, [disabled, over]);
  const chosen = useRef(false);
  useEffect(() => {
    if (chosen.current && !byHand) focus();
  }, [byHand]);
  // After sending, keep keyboard focus on the card as it collapses.
  useLayoutEffect(() => {
    if (!over || !refocus.current) return;
    refocus.current = false;
    const focused = document.activeElement;
    if (!focused || focused === document.body || root.current?.contains(focused)) root.current?.focus({ preventScroll: true });
  }, [over]);

  const listen = async (inTurn = false) => {
    setSilent(undefined);
    await playQuestion(chatId!, question, inTurn).catch((e) => setSilent(voiceTrouble(e)));
  };
  // New words first. What is to be listened to asks itself as well.
  useAppearing({ id: question.id, lang, fresh: question.fresh, hushed, when: !disabled && !over, then: hears && !mute && chatId ? () => listen(true) : undefined });

  const empty = texts.findIndex((t) => !t.trim());
  const ready = byHand ? drawn : empty < 0;
  /** Nothing is written yet: what they need is to hear it once more. */
  const enterListens = hears && !byHand && !ready && !!chatId;
  const send = (answer: Omit<Answer, "questionId">, along: Along = {}) => {
    lastSent.current = Date.now();
    refocus.current = true;
    stopPlaying();
    onSubmit({ questionId: question.id, ...answer }, along);
  };
  const waits = () => disabled || over || Date.now() - lastSent.current < 1000;
  const check = async () => {
    if (waits()) return;
    if (!ready) {
      setNudge(byHand ? "Write it on the whiteboard first." : pieces.length > 2 ? "Fill every gap first." : "Write something first.");
      if (!byHand) fields.current[empty]?.focus();
      return;
    }
    lastSent.current = Date.now();
    if (!byHand) return send({ text: pieces.length ? pieces.map((piece, i) => piece + (texts[i]?.trim() ?? "")).join("") : texts[0].trim() });
    // With its last strokes in.
    const drawn = await takeDrawing(padKey);
    if (!drawn) return;
    usedSheet(drawn);
    send({}, { drawn });
  };
  const pass = (why: Answer["pass"]) => !waits() && send({ pass: why });
  const swap = () => {
    chosen.current = true;
    setNudge("");
    setByHand(!byHand);
    if (byHand) return;
    if (pad.out) leaveOut(padKey, false);
    // Beside the chat it may be there already.
    const { open, tool } = panelNow();
    if (!open || tool !== "draw") openPad("draw");
  };
  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (!own && (e.target as HTMLElement).matches("input, textarea") && typedMark(lang, e)) return e.preventDefault();
    if (e.key !== "Enter" || e.shiftKey || e.altKey || composing(e)) return;
    if ((e.target as HTMLElement).closest("button, a, [role=button]")) return;
    // Sentences of their own have several lines.
    if (several && !e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    if (enterListens) {
      wasSaid(question.id);
      return void listen();
    }
    void check();
  };

  if (over) return <Written question={question} answer={answered} left={left} onMove={toMessage && move} waiting={disabled} drawing={drawing} root={root} />;

  const headingId = id + "heading";
  const shownId = id + "shown";
  const quiet = disabled && "opacity-50";
  // Nothing may put marks in for them. Their own language is written with every help there is.
  const field = { ...(!own && { lang, autoCorrect: "off", autoCapitalize: "off", spellCheck: false }), dir: "auto", autoComplete: "off", enterKeyHint: several ? undefined : ("done" as const) };
  const later = (
    <Button type="button" variant={mute ? "default" : "ghost"} className={mute ? "h-[38px] px-[18px] font-semibold pointer-coarse:h-11" : cn(quietButton, "-mr-2.5")} onClick={() => pass("later")}>
      Can’t listen now
    </Button>
  );
  return (
    <form
      ref={root as RefObject<HTMLFormElement | null>}
      data-question-card
      className={shell}
      aria-label="Question"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void check();
      }}
      onKeyDown={onKeyDown}
      // Who listens again, or puts in a letter, goes on writing where they were.
      onMouseDown={(e) => (e.target as HTMLElement).closest("button") && e.preventDefault()}
    >
      {!!question.fresh?.length && <NewWords lang={lang} words={question.fresh} />}
      <fieldset className={inner} disabled={disabled}>
        <QuestionText id={headingId} text={question.question} className={cn(!several && heading)} />
        {mute ? (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[14px] leading-normal text-muted-foreground">This {device} has no voice for {languageName(lang)}, so there’s nothing to listen to.</p>
            <div className="ml-auto">{later}</div>
          </div>
        ) : (
          <>
            {hears && (
              <div className={cn("mt-2.5 flex items-center justify-between gap-3", quiet)}>
                <Hear id={question.id} disabled={!chatId} enter={enterListens} onListen={() => (wasSaid(question.id), void listen())} />
                {later}
              </div>
            )}
            {pieces.length > 0 ? (
              <div id={shownId} lang={lang} dir={dirOf(lang)} className={cn(sizeOf(shown!), "mt-2 text-pretty wrap-anywhere", quiet)}>
                {pieces.map((piece, i) => (
                  <span key={i}>
                    {piece}
                    {i < pieces.length - 1 && (
                      <input
                        ref={(el) => void (fields.current[i] = el)}
                        onFocus={() => (at.current = i)}
                        {...field}
                        className="mx-0.5 field-sizing-content min-w-[3.2em] max-w-full rounded-lg border border-input bg-[color-mix(in_srgb,var(--background)_70%,var(--raised))] px-2 py-0.5 text-center outline-none transition-[border-color,box-shadow] duration-120 focus-visible:border-brand focus-visible:shadow-[0_0_0_1px_var(--brand)] pointer-coarse:py-1"
                        aria-label={pieces.length > 2 ? `Gap ${i + 1} of ${pieces.length - 1}` : "The missing word"}
                        aria-describedby={shownId + (question.meaning ? " " + id + "meaning" : "")}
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
                <div className={cn("mt-1.5 flex items-start gap-3", quiet)}>
                  <div id={shownId} lang={task === "translate" ? undefined : lang} dir="auto" className={cn(sizeOf(shown, task === "copy"), "min-w-0 flex-1 text-start text-pretty wrap-anywhere")}>
                    {shown}
                  </div>
                  {task !== "translate" && speaks && (
                    <ListenButton phrase={{ lang, text: shown }} onFail={setSilent} className="-my-1 @max-[460px]/card:size-10 @max-[460px]/card:p-0 pointer-coarse:-my-2 @max-[460px]/card:pointer-coarse:size-11">
                      <span className="@max-[460px]/card:hidden">Listen</span>
                    </ListenButton>
                  )}
                </div>
              )
            )}
            {question.meaning && (
              <div id={id + "meaning"} className={cn("mt-1.5 text-[14px] leading-normal text-muted-foreground", quiet)}>
                {question.meaning}
              </div>
            )}
            {pieces.length > 0 && <Letters lang={lang} field={() => fields.current[at.current]} disabled={disabled} className="mt-2.5" />}
            {silent && (
              <p className="mt-2 text-[13px] leading-normal text-muted-foreground" role="status">
                {silent}
              </p>
            )}
            {byHand ? (
              <ByHand padKey={padKey} ref={board} disabled={disabled} />
            ) : (
              !pieces.length && (
                <div
                  className={cn(
                    "mt-3.5 rounded-xl border border-input bg-[color-mix(in_srgb,var(--background)_70%,var(--raised))] px-3.5 py-2.5 transition-[border-color,box-shadow] duration-120 has-[textarea:focus-visible]:border-brand has-[textarea:focus-visible]:shadow-[0_0_0_1px_var(--brand)]",
                    quiet,
                  )}
                >
                  <textarea
                    ref={(el) => void (fields.current[0] = el)}
                    {...field}
                    rows={several ? 3 : 1}
                    className={cn("block max-h-[40dvh] w-full resize-none field-sizing-content text-[18px] leading-[1.5] outline-none placeholder:text-faint", several && "min-h-[3lh]")}
                    aria-label="Your answer"
                    aria-required
                    aria-describedby={headingId + (shown ? " " + shownId : "")}
                    placeholder={task === "copy" ? "Type it here" : "In " + (own ? "English" : languageName(lang))}
                    maxLength={MOST}
                    value={texts[0]}
                    onChange={(e) => write(0, several ? e.target.value : e.target.value.replace(/\n/g, " "))}
                  />
                  {!own && <Letters lang={lang} field={() => fields.current[0]} disabled={disabled} className="mt-1.5 -mb-1" />}
                </div>
              )
            )}
            {!own && !byHand && <KeyboardHint lang={lang} text={texts.join("")} byHand={question.by !== "keyboard"} className="mt-2" />}
            <div className="mt-3.5 flex items-center gap-1.5">
              <div className="mr-auto min-w-0">
                <p className="text-xs leading-[1.4] font-[550] text-warn" role="status">
                  {nudge}
                </p>
                {!nudge && question.by !== "keyboard" && (
                  <Button type="button" variant="ghost" className={cn(quietButton, "-ml-2.5")} onClick={swap}>
                    {byHand ? <Keyboard aria-hidden="true" /> : <PenLine aria-hidden="true" />}
                    <span className="@max-[340px]/card:sr-only">{byHand ? "Type instead" : "Write by hand"}</span>
                  </Button>
                )}
              </div>
              {task !== "own" && task !== "copy" && (
                <Button type="button" variant="ghost" className="h-[38px] text-muted-foreground pointer-coarse:h-11 @max-[460px]/card:px-2.5" onClick={() => pass("show")}>
                  Show answer
                </Button>
              )}
              <Button
                type="submit"
                className="h-[38px] border-0 px-[18px] font-semibold transition-[background-color,color,scale] active:not-aria-disabled:scale-97 disabled:bg-input disabled:text-faint disabled:opacity-100 aria-disabled:cursor-default aria-disabled:bg-input! aria-disabled:text-faint pointer-coarse:h-11 pointer-coarse:px-[22px]"
                aria-disabled={!ready || undefined}
              >
                Check
                {!byHand && !enterListens && <Enter ctrl={several} />}
              </Button>
            </div>
          </>
        )}
      </fieldset>
    </form>
  );
}

/** What the Enter key does, on the button that does the same. */
const Enter = ({ ctrl }: { ctrl?: boolean }) => (
  <span aria-hidden="true" className="-mr-1 flex items-center gap-0.5 text-[12px] font-medium opacity-55 pointer-coarse:hidden">
    {ctrl && (onMac() ? "⌘" : "Ctrl")}
    <CornerDownLeft className="size-3.5" />
  </span>
);

/** Plays what the question is about, or stops it. */
function Hear({ id, disabled, enter, onListen }: { id: string; disabled?: boolean; enter: boolean; onListen: () => void }) {
  const at = usePlaying(questionKey(id));
  return (
    <Button
      type="button"
      variant="outline"
      disabled={disabled}
      title={at ? "Stop" : "Listen"}
      className="h-11 rounded-full bg-transparent pr-5 pl-4 text-[15px] font-semibold hover:not-disabled:bg-accent [&_svg:not([class*='size-'])]:size-5"
      onClick={() => (at ? stopPlaying() : onListen())}
    >
      <SoundIcon at={at} className="size-5" /> Listen {enter && <Enter />}
    </Button>
  );
}

/** What a card asks, over the whiteboard on a phone, which covers the card. */
export function WriteTask({ question, chatId }: { question: Write; chatId?: string | null }) {
  const { task, shown, lang, meaning } = question;
  if (task === "own") return <QuestionText text={question.question} />;
  return (
    <div>
      <QuestionText text={question.question} className={cn(heading, "leading-[1.3]!")} />
      {toHear(task) ? (
        <Button type="button" variant="link" size="text" className="text-[14px]" onClick={() => void playQuestion(chatId!, question).catch(() => {})}>
          Listen
        </Button>
      ) : (
        <div lang={task === "translate" ? undefined : lang} dir="auto" className="text-start text-[17px] leading-[1.4] font-semibold">
          {shown?.replaceAll(GAP, "…")}
          {meaning && <span className="text-[14px] font-normal text-muted-foreground"> {meaning}</span>}
        </div>
      )}
    </div>
  );
}
