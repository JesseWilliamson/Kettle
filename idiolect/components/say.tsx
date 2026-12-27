"use client";

// Say something aloud and see how clear each word was. Judged in this browser
// (lib/speech/ear.ts). It is practice of its own and never counts as knowing a word.
import { useEffect, useMemo, useState } from "react";
import { Mic, Play, RotateCcw, Square } from "lucide-react";
import { canJudge, wake } from "@/lib/speech/ear";
import { playedTo, playTake, playWord, stopPlaying, usePlaying } from "@/lib/speech/player";
import { usePractice, type Practice, type PracticeTrouble } from "@/lib/speech/practice";
import { barsOf, isWeak, percent, tonesOpen, verdict, voiced, weakSounds } from "@/lib/speech/scores";
import type { Phrase } from "@/lib/speech/schema";
import { useSettings } from "@/lib/settings";

const troubles: Record<PracticeTrouble, string> = {
  refused: "Your browser is blocking the microphone. Allow it in the site’s settings, then try again.",
  missing: "No microphone found. Connect one, then try again.",
  taken: "Another app is using the microphone. Close it there, then try again.",
  silent: "Nothing was heard. Come closer to the microphone and try again.",
  other: "The recording didn’t work. Try again.",
  offline: "What judges your pronunciation couldn’t be fetched. Check your connection.",
  browser: "This browser can’t judge pronunciation. Try another one, or update it.",
  unjudged: "That couldn’t be judged. Try again.",
  unmatched: "It couldn’t be matched to the words, so there’s no score. Say just these words.",
};

/** A quiet button that opens the practice below it. */
export function SayIt({ text, label = "Say it" }: { text: string; label?: string }) {
  const lang = useSettings((s) => s.lang);
  const [open, setOpen] = useState(false);
  if (!canJudge(lang)) return null;
  if (open) return <SayPanel key={text} phrase={{ lang, text }} />;
  return (
    <button type="button" className="btn" onClick={() => (setOpen(true), void wake(lang))}>
      <Mic size={17} aria-hidden /> {label}
    </button>
  );
}

function SayPanel({ phrase }: { phrase: Phrase }) {
  const p = usePractice(phrase);
  const { stage, reading, trouble, ear, take } = p;
  const playing = usePlaying("own " + phrase.text);
  const part = useMemo(() => {
    if (!take) return { from: 0, to: 0 };
    const { from, to } = voiced(take.samples);
    const said = reading?.words.filter((w) => !w.omitted) ?? [];
    return { from: Math.max(0, Math.min(from, ...said.map((w) => w.start))), to: Math.min(take.seconds, Math.max(to, ...said.map((w) => w.end))) };
  }, [take, reading]);
  const word = reading?.words[p.word];
  const weak = word && !word.omitted ? weakSounds(word) : [];
  return (
    <section aria-label="Say it" className="w-full overflow-hidden rounded-[10px] bg-slate text-[#eef3ef]">
      <div className="flex items-center gap-3 p-4 sm:p-5">
        <button
          type="button"
          disabled={stage === "judging"}
          aria-label={stage === "recording" ? "Stop recording" : stage === "after" ? "Record again" : "Record"}
          onClick={stage === "recording" ? p.stop : p.start}
          className={`btn btn-round size-13 border-0 ${stage === "recording" ? "bg-[#f0805c] text-[#17231f]" : "bg-[#eef3ef] text-[#17231f]"} hover:not-disabled:bg-white`}
        >
          {stage === "recording" ? <Square size={16} fill="currentColor" aria-hidden /> : stage === "after" ? <RotateCcw size={19} aria-hidden /> : <Mic size={20} aria-hidden />}
        </button>
        <p role="status" className="min-w-0 flex-1">
          {stage === "recording" ? "Listening. It stops by itself." : stage === "judging" ? (ear.at === "loading" ? <Fetching {...ear} /> : "Listening to it again…") : trouble ? (p.reason ?? troubles[trouble]) : reading ? verdict(phrase.lang, reading, p.before) : `Say “${phrase.text}”`}
        </p>
        {stage === "after" && take && (
          <button type="button" className="btn btn-round border-white/25 hover:not-disabled:bg-white/10" aria-label={playing ? "Stop" : "Play your recording"} onClick={() => (playing ? stopPlaying() : void playTake("own " + phrase.text, take, part).catch(() => {}))}>
            {playing ? <Square size={14} fill="currentColor" aria-hidden /> : <Play size={17} aria-hidden />}
          </button>
        )}
      </div>
      {stage === "recording" && <Level level={p.level} />}
      {stage === "after" && take && reading && (
        <>
          <Wave practice={p} part={part} playing={playing === "sounding"} />
          {word && (
            <div className="border-t border-white/15 px-4 py-4 sm:px-5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="text-[19px]">{word.text}</span>
                <button type="button" className="link py-2 text-[14px]" onClick={() => void playWord(phrase, p.word, word.text, false).catch(() => {})}>
                  How it sounds
                </button>
                {!word.omitted && (
                  <button type="button" className="link py-2 text-[14px]" onClick={() => void playTake("own word", take, { from: Math.max(0, word.start - 0.1), to: Math.min(take.seconds, word.end + 0.1) }).catch(() => {})}>
                    How you said it
                  </button>
                )}
              </div>
              {!word.omitted && (
                <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
                  {word.sounds.map((s, i) => (
                    <li key={i} className={weak.includes(s) ? "text-[#f6a589]" : ""}>
                      <span className="text-[17px]">{s.ipa}</span> <span className="font-mono text-[12px] opacity-80">{percent(s.prob)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <p className="border-t border-white/15 px-4 py-3 text-[13px] text-white/70 sm:px-5">
            A score is the chance that a listener would accept it. {tonesOpen(phrase.lang, reading) && "Tones aren’t judged: compare yours with the voice by ear."}
          </p>
        </>
      )}
      {stage !== "after" && stage !== "recording" && (
        <div className="flex items-center gap-2 px-4 pb-4 text-[13px] text-white/70 sm:px-5">
          Your voice stays in this browser. The first time, about 60 MB are fetched to judge it.
        </div>
      )}
    </section>
  );
}
const Fetching = ({ share, bytes }: { share: number; bytes: number }) => <>{bytes ? `Fetching what judges it: ${Math.round(share * 100)} % of ${Math.round(bytes / 1e6)} MB` : "Getting ready…"}</>;

function Level({ level }: { level: () => number }) {
  const [bars, setBars] = useState<number[]>(() => Array(48).fill(0));
  useEffect(() => {
    const timer = setInterval(() => setBars((b) => [...b.slice(1), level()]), 60);
    return () => clearInterval(timer);
  }, [level]);
  return (
    <div aria-hidden className="flex h-16 items-center gap-[3px] px-5 pb-4">
      {bars.map((b, i) => (
        <i key={i} className="flex-1 rounded-full bg-[#eef3ef]" style={{ height: 3 + b * 44 }} />
      ))}
    </div>
  );
}

const BARS = 96;
/** The recording, each word over its part of it and its score below. */
function Wave({ practice: { take, reading, word, choose, phrase }, part, playing }: { practice: Practice; part: { from: number; to: number }; playing: boolean }) {
  const bars = useMemo(() => barsOf(take!.samples, part, BARS), [take, part]);
  const [head, setHead] = useState<number>();
  const length = part.to - part.from;
  useEffect(() => {
    if (!playing) return setHead(undefined);
    let frame = requestAnimationFrame(function draw() {
      const at = playedTo();
      setHead(at === undefined ? undefined : Math.min(1, Math.max(0, (at - part.from) / length)));
      frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, part, length]);
  const { words } = reading!;
  const chosen = words[word]?.omitted ? undefined : words[word];
  const time = (i: number) => part.from + ((i + 0.5) / BARS) * length;
  return (
    <div className="px-4 pb-4 sm:px-5">
      <div aria-hidden className="relative flex h-20 items-center gap-[2px]">
        {bars.map((b, i) => (
          <i key={i} className="flex-1 rounded-full" style={{ height: 3 + b * 74, background: chosen && time(i) >= chosen.start && time(i) <= chosen.end ? "#f0805c" : "rgb(238 243 239 / 0.42)" }} />
        ))}
        {head !== undefined && <i className="absolute inset-y-0 w-0.5 bg-white" style={{ left: head * 100 + "%" }} />}
      </div>
      <ul className="mt-3 flex flex-wrap gap-2" aria-label={`The words of “${phrase.text}”`}>
        {words.map((w, i) => (
          <li key={i}>
            <button type="button" aria-pressed={i === word} onClick={() => choose(i)} className={`min-h-11 rounded-[6px] border px-3 py-1.5 text-center ${i === word ? "border-white/70" : "border-white/20 hover:border-white/45"}`}>
              <span className="block text-[17px] leading-snug">{w.text}</span>
              <span className={`block font-mono text-[12px] ${isWeak(w) ? "text-[#f6a589]" : "text-white/75"}`}>{w.omitted ? "not heard" : percent(w.prob)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
