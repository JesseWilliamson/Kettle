// A question in the chat (cloud/TEACHER.md): pick an option or
// write an answer, say how sure you are, and think aloud. Once answered (or
// replied to in the chat) it collapses into a compact summary.
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { Check, ChevronDown, CircleHelp, CornerDownRight, Mic } from "lucide-react";
import type { Answer, Question } from "./types";
import { renderInline, renderMarkdown } from "./markdown";
import { appendText, useDictation } from "./dictation";
import { MicButton, useVoiceBox, VoiceControls, VoiceNote, VoiceWords } from "./Voice";
import "./question-card.css";

export type QuestionCardProps = {
  question: Question;
  /** The answer once given: the card shows it in a compact summary. */
  answered?: Answer;
  /** Read-only, e.g. while a reply streams. */
  disabled?: boolean;
  /** The user typed a message in the chat instead, which may or may not be an
   *  answer: show the question compactly. */
  skipped?: boolean;
  onSubmit(answer: Answer): void;
};

/** Longest answer or thinking the server accepts, in characters. */
export const MAX_ANSWER_TEXT = 10_000;

const letter = (i: number) => String.fromCharCode(65 + i);
// As in the composer: on touch screens Return adds a line and the button sends.
const coarse = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

export function QuestionCard({ question, answered, disabled = false, skipped = false, onSubmit }: QuestionCardProps) {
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
    const scroller = tools.current?.closest(".fa-scroll");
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
  const valid = open ? !!(text.trim() || words) : choice !== null;
  const unknown = choice === "unknown";

  function submit(e?: FormEvent) {
    e?.preventDefault();
    if (disabled || answered || skipped || Date.now() - lastSent.current < 1000) return;
    if (!valid) {
      setNudge(open ? "Write an answer first." : "Choose an answer first.");
      const first = open ? box.current : root.current?.querySelector<HTMLInputElement>(".qc-radio");
      first?.focus();
      return;
    }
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
      answer.text = said;
      if (question.confidence) answer.confidence = confidence;
      if (fromMic) answer.dictated = true;
    }
    lastSent.current = Date.now();
    refocus.current = true;
    onSubmit(answer);
  }

  function onKeyDown(e: KeyboardEvent<HTMLFormElement>) {
    if (e.key !== "Enter" || e.shiftKey || e.altKey || e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement;
    // Buttons, links and disclosure toggles keep their own Enter.
    if (target.closest("button, a, summary")) return;
    if (target instanceof HTMLTextAreaElement && coarse() && !e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    submit();
  }

  if (answered || skipped) return <Summary question={question} answer={answered} root={root} />;

  const labelId = id + "label";
  const questionId = id + "question";
  const textId = id + "text";
  const sliderId = id + "confidence";
  const placeholder = open
    ? (question.placeholder ?? "What do you think, and why?")
    : unknown
      ? "What do you know so far?"
      : "How did you get there?";

  const textBox = (
    <div className="qc-field">
      <div className="qc-field-head">
        <label htmlFor={textId} className="qc-label">
          {open ? "Your answer" : "Your thinking"}
        </label>
        {!open && <span className="qc-optional">Optional</span>}
      </div>
      <div className="qc-box" data-recording={recording || undefined}>
        {recording && <VoiceWords dictation={dictation} text={text} className="qc-textarea" />}
        <textarea
          ref={box}
          hidden={recording}
          id={textId}
          className="qc-textarea"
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
        {dictation.supported && (
          <div className="qc-box-tools voice-row" ref={tools}>
            {recording ? (
              <VoiceControls dictation={dictation} />
            ) : (
              <>
                <MicButton dictation={dictation} disabled={disabled} label="Think aloud" />
                <span className="qc-aloud-hint">{text ? "to add more" : "or type. Half-formed thoughts are fine."}</span>
              </>
            )}
          </div>
        )}
      </div>
      <VoiceNote dictation={dictation} refocus={focusBox} />
    </div>
  );

  return (
    <form
      ref={root as RefObject<HTMLFormElement | null>}
      className="qc"
      data-state="open"
      data-kind={question.kind}
      data-disabled={disabled || undefined}
      aria-labelledby={labelId}
      noValidate
      onSubmit={submit}
      onKeyDown={onKeyDown}
    >
      <fieldset className="qc-inner" disabled={disabled}>
        <div className="qc-head">
          <span className="qc-eyebrow" id={labelId}>
            <CircleHelp aria-hidden="true" />
            Question
          </span>
        </div>
        <div
          className="qc-question qc-md"
          id={questionId}
          dangerouslySetInnerHTML={{ __html: renderMarkdown(question.question) }}
        />
        {question.kind === "choice" && (
          <div className="qc-options" role="radiogroup" aria-labelledby={questionId}>
            {question.options.map((option, i) => (
              <label key={i} className="qc-option" data-checked={choice === i || undefined}>
                <input
                  type="radio"
                  className="qc-radio"
                  name={id + "choice"}
                  value={i}
                  checked={choice === i}
                  onChange={() => {
                    setChoice(i);
                    setNudge("");
                  }}
                />
                <span className="qc-letter" aria-hidden="true">
                  {letter(i)}
                </span>
                <span className="qc-sr">{letter(i)}: </span>
                <span className="qc-option-text qc-md" dangerouslySetInnerHTML={{ __html: renderInline(option) }} />
              </label>
            ))}
            <label className="qc-option qc-unknown" data-checked={unknown || undefined}>
              <input
                type="radio"
                className="qc-radio"
                name={id + "choice"}
                value="unknown"
                checked={unknown}
                onChange={() => {
                  setChoice("unknown");
                  setNudge("");
                }}
              />
              <span className="qc-letter" aria-hidden="true">
                ?
              </span>
              <span className="qc-option-text">I don't know</span>
            </label>
          </div>
        )}
        {open && textBox}
        {question.confidence && !unknown && (
          <div className="qc-confidence">
            <div className="qc-confidence-head">
              <label htmlFor={sliderId} className="qc-label">
                How sure are you?
              </label>
              <output htmlFor={sliderId} className="qc-percent" aria-hidden="true">
                {confidence} %
              </output>
            </div>
            <input
              id={sliderId}
              className="qc-range"
              type="range"
              min={0}
              max={100}
              step={5}
              value={confidence}
              aria-valuetext={confidence + " %"}
              style={{ "--qc-value": confidence / 100 } as CSSProperties}
              onChange={(e) => setConfidence(Number(e.target.value))}
            />
            <div className="qc-scale" aria-hidden="true">
              <span>Guessing</span>
              <span>Certain</span>
            </div>
          </div>
        )}
        {!open && textBox}
        <div className="qc-foot">
          <div className="qc-foot-text">
            <p className="qc-nudge" role="status">
              {nudge}
            </p>
            {!nudge && (
              <p className="qc-hint">
                <kbd>Enter</kbd> to submit · <kbd>Shift</kbd>+<kbd>Enter</kbd> for a new line
              </p>
            )}
          </div>
          <button type="submit" className="qc-submit" aria-disabled={!valid || undefined}>
            Submit answer
          </button>
        </div>
      </fieldset>
    </form>
  );
}

function Summary({
  question,
  answer,
  root,
}: {
  question: Question;
  /** Missing when the user replied in the chat instead. */
  answer?: Answer;
  root: RefObject<HTMLElement | null>;
}) {
  const id = useId();
  const { choice, confidence, thinking, dictated } = answer ?? { questionId: question.id };
  const sure = typeof confidence === "number" && <span className="qc-sure">{confidence} % sure</span>;
  const micTag = dictated && (
    <span className="qc-tag">
      <Mic aria-hidden="true" />
      Dictated
    </span>
  );
  return (
    <section
      ref={root}
      className="qc"
      data-state={answer ? "answered" : "skipped"}
      data-kind={question.kind}
      aria-labelledby={id + "label"}
      tabIndex={-1}
    >
      <div className="qc-inner">
        <div className="qc-head">
          <span className="qc-eyebrow" id={id + "label"}>
            <CircleHelp aria-hidden="true" />
            Question
          </span>
          {answer ? (
            <span className="qc-done">
              <Check aria-hidden="true" />
              Answered
            </span>
          ) : (
            <span className="qc-done">
              <CornerDownRight aria-hidden="true" />
              Replied in chat
            </span>
          )}
        </div>
        <div className="qc-question qc-md" dangerouslySetInnerHTML={{ __html: renderMarkdown(question.question) }} />
        {!answer ? null : question.kind === "choice" ? (
          <div className="qc-picked" data-unknown={choice === "unknown" || undefined}>
            <span className="qc-letter" aria-hidden="true">
              {typeof choice === "number" ? letter(choice) : "?"}
            </span>
            <span className="qc-sr">Your answer: {typeof choice === "number" ? letter(choice) + ": " : ""}</span>
            {typeof choice === "number" ? (
              <span
                className="qc-option-text qc-md"
                dangerouslySetInnerHTML={{ __html: renderInline(question.options[choice] ?? "") }}
              />
            ) : (
              <span className="qc-option-text">{choice === "unknown" ? "I don't know" : "No answer"}</span>
            )}
            {sure}
          </div>
        ) : (
          <div className="qc-said">
            <div className="qc-said-head">
              <span className="qc-small-label">Your answer</span>
              {thinking ? null : micTag}
              {sure}
            </div>
            <Expandable text={answer.text ?? ""} lines={4} />
          </div>
        )}
        {thinking && (
          <div className="qc-said">
            <div className="qc-said-head">
              <span className="qc-small-label">Your thinking</span>
              {micTag}
            </div>
            <Expandable text={thinking} lines={2} />
          </div>
        )}
        {question.kind === "choice" && question.options.length > 0 && (
          <details className="qc-all">
            <summary>
              All options
              <ChevronDown aria-hidden="true" />
            </summary>
            <ol className="qc-all-list">
              {question.options.map((option, i) => (
                <li key={i} data-picked={choice === i || undefined}>
                  <span className="qc-letter" aria-hidden="true">
                    {letter(i)}
                  </span>
                  <span className="qc-sr">{letter(i)}: </span>
                  <span className="qc-md" dangerouslySetInnerHTML={{ __html: renderInline(option) }} />
                  {choice === i && <span className="qc-sr"> (your answer)</span>}
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>
    </section>
  );
}

// Long text, clamped to a few lines with a toggle when it doesn't fit.
function Expandable({ text, lines }: { text: string; lines: number }) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const check = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
    check();
    const watch = new ResizeObserver(check);
    watch.observe(el);
    return () => watch.disconnect();
  }, [text, expanded]);
  return (
    <>
      <p
        ref={ref}
        id={id}
        className="qc-clamp"
        data-expanded={expanded || undefined}
        style={{ "--qc-lines": lines } as CSSProperties}
      >
        {text}
      </p>
      {(overflows || expanded) && (
        <button
          type="button"
          className="qc-more"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </>
  );
}
