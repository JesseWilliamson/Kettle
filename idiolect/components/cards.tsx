"use client";

// A round of cards (lib/engine/session.ts). The answer is always looked for
// before it is shown, and to find a word means to write it.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { next, plan, type Step } from "@/lib/engine/session";
import { bare, LETTERS, match, sameMeaning, toned } from "@/lib/engine/text";
import { playPhrase } from "@/lib/speech/player";
import { useSettings } from "@/lib/settings";
import { known, log } from "@/lib/store";
import { TYPE_NAMES, type Grade, type Word } from "@/lib/types";
import { colourOf, Hear, VoiceNote } from "./bits";
import { useStrand, useToday } from "./hooks";
import { SayIt } from "./say";

const of = (w: Word) => known(w.id);

export function Cards() {
  const { words, fresh, now } = useToday();
  const [queue, setQueue] = useState<Step[]>(() => plan(words, of, fresh, now));
  const [done, setDone] = useState<{ word: Word; grade: Grade }[]>([]);
  const [turn, setTurn] = useState(0);
  const step = queue[0];
  useStrand("study", !!step);
  // A second quick press would answer the same card twice.
  const answered = useRef(-1);
  async function answer(grade: Grade) {
    if (answered.current === turn) return;
    answered.current = turn;
    await log([{ word: step.word.id, skill: step.do === "recall" ? "recall" : "recognise", grade: step.do === "meet" ? 1 : grade, from: step.do === "meet" ? "met" : "cards" }]);
    if (step.do !== "meet") setDone((d) => [...d, { word: step.word, grade }]);
    setQueue(next(queue, grade, of));
    setTurn(turn + 1);
  }
  if (!step) return <Finished done={done} onMore={() => (setDone([]), setTurn(turn + 1), setQueue(plan(words, of, fresh, Date.now())))} more={plan(words, of, fresh, now).length} />;
  return (
    <div className="mx-auto flex w-full max-w-[600px] flex-1 flex-col">
      <div className="mb-10 flex items-center gap-4">
        <div aria-hidden className="h-px flex-1 bg-rule">
          <div className="h-px bg-ink transition-[width] duration-300" style={{ width: (turn / (turn + queue.length)) * 100 + "%" }} />
        </div>
        <p className="label" aria-label={`${queue.length} cards left`}>
          {queue.length} left
        </p>
      </div>
      <Card key={turn} step={step} words={words} onAnswer={answer} />
    </div>
  );
}

function Finished({ done, onMore, more }: { done: { word: Word; grade: Grade }[]; onMore: () => void; more: number }) {
  const missed = [...new Map(done.filter((d) => d.grade === 1).map((d) => [d.word.id, d.word])).values()];
  const seen = new Set(done.map((d) => d.word.id)).size;
  return (
    <div className="max-w-[640px]">
      <h1 className="text-[42px] sm:text-[56px]">{seen ? `${seen} ${seen === 1 ? "word" : "words"}, each ended right` : "No cards right now"}</h1>
      <p className="mt-5 text-[17px] text-soft">
        {seen ? "They rest until tomorrow at least. Another round today would feel good and add little; using them does more." : "Nothing is due and today’s new words are met. Use the words you have, or raise the daily pace in Settings."}
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link href="/talk" className="btn btn-main">
          Use them in conversation
        </Link>
        {more > 0 && (
          <button type="button" className="btn" onClick={onMore}>
            {more} more
          </button>
        )}
        <Link href="/" className="btn">
          Done
        </Link>
      </div>
      {missed.length > 0 && (
        <section className="mt-14">
          <h2 className="text-[24px]">These took another try</h2>
          <ul className="mt-4 border-t">
            {missed.map((w) => (
              <li key={w.id} className="flex items-center gap-4 border-b py-2.5">
                <span className="w-2/5 text-[19px] font-light">{w.text}</span>
                <span className="flex-1 text-soft">{w.meaning}</span>
                <Hear text={w.text} small />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

type Props = { step: Step; words: Word[]; onAnswer: (grade: Grade) => void };
const Card = (props: Props) => (props.step.do === "meet" ? <Meet {...props} /> : props.step.do === "recognise" ? <Recognise {...props} /> : <Recall {...props} />);

const Kind = ({ word, children }: { word: Word; children: string }) => (
  <p className="label mb-4">
    {children}
    <span style={{ color: colourOf(word.type) }}> {TYPE_NAMES[word.type].replace(/s$/, "").toLowerCase()}</span>
  </p>
);
const Big = ({ word }: { word: Word }) => (
  <p lang={word.lang} className="text-[52px] leading-[1.15] font-extralight tracking-[-0.03em] break-words sm:text-[72px]">
    {word.text}
  </p>
);
function Example({ word }: { word: Word }) {
  if (!word.example) return null;
  return (
    <div className="mt-7 border-l pl-4">
      <p lang={word.lang} className="flex items-center gap-1 text-[18px] font-light">
        {word.example} <Hear text={word.example} small />
      </p>
      {word.exampleMeaning && <p className="text-[14px] text-soft">‘{word.exampleMeaning}’</p>}
    </div>
  );
}
/** Says it where there is a voice; never mind where there is none. */
const hear = (word: Word) => void playPhrase({ lang: word.lang, text: word.text }).catch(() => {});
function useKeys(keys: Record<string, () => void>) {
  const now = useRef(keys);
  now.current = keys;
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest?.("button, a, input")) return;
      const run = now.current[e.key];
      if (run) (e.preventDefault(), run());
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, []);
}

function Meet({ step: { word }, onAnswer }: Props) {
  useEffect(() => hear(word), [word]);
  useKeys({ " ": () => onAnswer(1), Enter: () => onAnswer(1) });
  return (
    <>
      <Kind word={word}>A new word,</Kind>
      <Big word={word} />
      <p className="mt-3 text-[21px]">{word.meaning}</p>
      <Example word={word} />
      <div className="mt-9 flex flex-wrap gap-3">
        <button type="button" className="btn btn-main" onClick={() => onAnswer(1)}>
          Next
        </button>
        <Hear text={word.text} />
        <SayIt text={word.text} />
      </div>
      <div className="mt-6">
        <VoiceNote />
      </div>
    </>
  );
}

function Recognise({ step: { word, again }, onAnswer }: Props) {
  const [shown, setShown] = useState(false);
  useKeys(shown ? { "1": () => onAnswer(1), "2": () => onAnswer(2), "3": () => onAnswer(3) } : { " ": () => setShown(true), Enter: () => setShown(true) });
  useEffect(() => hear(word), [word]);
  return (
    <>
      <Kind word={word}>{again ? "Once more: what does it mean?" : "What does it mean?"}</Kind>
      <Big word={word} />
      {shown ? (
        <>
          <p className="mt-3 text-[21px]" role="status">
            {word.meaning}
          </p>
          <Example word={word} />
          <div role="group" aria-label="Did you know it?" className="mt-9 grid grid-cols-3 gap-2 sm:flex sm:gap-3">
            <button type="button" className="btn px-3 sm:px-[22px]" onClick={() => onAnswer(1)}>
              Didn’t know
            </button>
            <button type="button" className="btn px-3 sm:px-[22px]" onClick={() => onAnswer(2)}>
              Hard
            </button>
            <button type="button" className="btn btn-main px-3 sm:px-[22px]" onClick={() => onAnswer(3)}>
              Knew it
            </button>
          </div>
        </>
      ) : (
        <div className="mt-9 flex gap-3">
          <button type="button" className="btn btn-main" onClick={() => setShown(true)}>
            Show the meaning
          </button>
          <Hear text={word.text} />
        </div>
      )}
    </>
  );
}

function Recall({ step: { word, again }, words, onAnswer }: Props) {
  const lang = useSettings((s) => s.lang);
  const [typed, setTyped] = useState("");
  const [note, setNote] = useState("");
  const [helped, setHelped] = useState(false);
  const [grade, setGrade] = useState<Grade>();
  const input = useRef<HTMLInputElement>(null);
  const on = useRef<HTMLButtonElement>(null);
  useEffect(() => void input.current?.focus(), []);
  useEffect(() => {
    if (!grade) return;
    hear(word);
    on.current?.focus();
  }, [grade, word]);
  const keys = LETTERS[lang];
  const put = (make: (before: string) => string) => {
    const at = input.current?.selectionStart ?? typed.length;
    const before = make(typed.slice(0, at));
    setTyped(before + typed.slice(at));
    input.current?.focus();
    requestAnimationFrame(() => input.current?.setSelectionRange(before.length, before.length));
  };
  function check() {
    if (!typed.trim()) return;
    const found = match(lang, typed, word.text);
    if (found === "right") return setGrade(helped ? 2 : 3);
    // Another word for the same thing is no mistake.
    const other = words.find((w) => w.id !== word.id && known(w.id).stage !== "unmet" && match(lang, typed, w.text) === "right" && sameMeaning(w.meaning, word.meaning));
    if (other) return setNote(`That means it too. The word wanted here begins with “${[...word.text][0]}”.`);
    // Being told that something is off, and finding it oneself, teaches more than seeing it put right.
    if (!helped && (found === "marks" || found === "close")) {
      setHelped(true);
      return setNote(found === "marks" ? "Every letter is right. Look at the marks." : "One letter is off.");
    }
    setGrade(1);
  }
  return (
    <>
      <Kind word={word}>{again ? "Once more: how do you write it?" : "How do you write it?"}</Kind>
      <p className="text-[34px] leading-tight font-light tracking-[-0.02em] sm:text-[44px]">{word.meaning}</p>
      {grade ? (
        <>
          <div className="mt-8" role="status">
            <p className={grade === 1 ? "text-red" : "text-good"}>{grade === 1 ? (typed.trim() ? "Not this time. It’s" : "It’s") : "Right"}</p>
            <Big word={word} />
            {grade === 1 && typed.trim() && bare(typed) !== bare(word.text) && <p className="mt-2 text-soft">You wrote “{typed.trim()}”.</p>}
          </div>
          <Example word={word} />
          <div className="mt-9 flex flex-wrap gap-3">
            <button ref={on} type="button" className="btn btn-main" onClick={() => onAnswer(grade)}>
              Next
            </button>
            <Hear text={word.text} />
            <SayIt text={word.text} />
          </div>
        </>
      ) : (
        <form className="mt-8" onSubmit={(e) => (e.preventDefault(), check())}>
          <label className="sr-only" htmlFor="recall">
            The word
          </label>
          <input ref={input} id="recall" lang={lang} className="field text-[22px]" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} aria-describedby="recall-note" />
          {keys && (
            <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Letters and tones">
              {keys.letters.map((l) => (
                <button key={l} type="button" className="btn min-h-10 rounded-[6px] px-3.5" onClick={() => put((b) => b + l)}>
                  {l}
                </button>
              ))}
              {keys.tones?.map(([mark, name]) => (
                <button key={mark} type="button" className="btn min-h-10 rounded-[6px] bg-wash px-3.5" aria-label={`Tone as in ${name}`} onClick={() => put((b) => toned(b, mark))}>
                  {name}
                </button>
              ))}
            </div>
          )}
          <p id="recall-note" role="status" className="mt-3 min-h-6 text-red">
            {note}
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="submit" className="btn btn-main">
              Check
            </button>
            <button type="button" className="btn" onClick={() => (setTyped(""), setGrade(1))}>
              I don’t know
            </button>
          </div>
        </form>
      )}
    </>
  );
}
