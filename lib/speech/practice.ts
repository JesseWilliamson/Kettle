"use client";

// Saying a phrase and hearing how it was: recording, judging, and again. The
// card (components/speech/say-card.tsx) shows it. A question keeps it while its
// answer is on its way, so that one that wasn't taken comes back as it was.
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import type { Phrase, Reading } from "@/lib/schema/speech";
import { voice } from "@/lib/voice";
import { judge, useEar, wake } from "./ear";
import { learningOf } from "./learning";
import { stopPlaying } from "./player";
import { isOther, weakest } from "./scores";
import { record, type RecorderTrouble, type Take } from "./recorder";

/** offline, browser, unjudged: it was recorded and couldn't be judged. unmatched: it was, without a result. */
export type PracticeTrouble = RecorderTrouble | "offline" | "browser" | "unjudged" | "unmatched";
type Stage = "before" | "recording" | "judging" | "after";
/** The recorder stops here by itself. */
const LONGEST_S = 14.8;

export function usePractice(phrase: Phrase) {
  const ear = useEar(phrase.lang);
  const [stage, setStage] = useState<Stage>("before");
  const [take, setTake] = useState<Take>();
  const [reading, setReading] = useState<Reading>();
  const [before, setBefore] = useState<Reading>();
  const [unmatched, setUnmatched] = useState<Reading>();
  const [misses, setMisses] = useState(0);
  const [tries, setTries] = useState(0);
  const [word, choose] = useState(0);
  const [trouble, setTrouble] = useState<PracticeTrouble>();
  /** The server's own words for it, such as for a text nobody could read aloud. */
  const [reason, setReason] = useState<string>();
  const level = useRef(0);
  const recording = useRef<{ stop(): void; cancel(): void; over(): void }>(undefined);
  /** Changes when what is being judged no longer counts. */
  const turn = useRef(0);

  const judgeIt = async (take: Take) => {
    const mine = ++turn.current;
    setStage("judging");
    setTrouble(undefined);
    try {
      const next = await judge(take.samples, phrase, learningOf(phrase.lang).accent);
      if (mine !== turn.current) return;
      setTries((n) => n + 1);
      const other = isOther(next);
      setUnmatched(other ? next : undefined);
      setMisses((n) => (other ? n + 1 : 0));
      setBefore(reading);
      setReading(other ? undefined : next);
      if (other) setTrouble("unmatched");
      else choose(weakest(next));
    } catch (e) {
      if (mine !== turn.current) return;
      const fromServer = e instanceof ApiError;
      const why = fromServer ? (e.status ? undefined : "offline") : (e as { why?: "offline" | "browser" | "other" }).why;
      setReason(fromServer && e.status ? e.message : undefined);
      setReading(undefined);
      setUnmatched(undefined);
      setTrouble(why && why !== "other" ? why : "unjudged");
    }
    setStage("after");
  };

  /** Needs the person's own tap: browsers insist. */
  const start = () => {
    if (stage === "recording" || stage === "judging") return;
    stopPlaying();
    setTrouble(undefined);
    level.current = 0;
    const giveBack = voice.lend("recorder", cancel);
    const over = () => {
      recording.current = undefined;
      giveBack();
    };
    const failed = (why: RecorderTrouble) => {
      over();
      setTrouble(why);
      setStage(take ? "after" : "before");
    };
    // Its files come while the person speaks.
    void wake(phrase.lang).catch(() => {});
    const recorder = record({
      level: (now) => void (level.current = now),
      done(take) {
        over();
        setTake(take);
        void judgeIt(take);
      },
      failed,
    });
    recording.current = { stop: recorder.stop, cancel: recorder.cancel, over };
    setStage("recording");
  };
  const stop = () => recording.current?.stop();
  const cancel = useCallback(() => {
    const now = recording.current;
    if (!now) return;
    now.cancel();
    now.over();
    setStage(take ? "after" : "before");
    if (unmatched) setTrouble("unmatched");
  }, [take, unmatched]);

  useEffect(
    () => () => {
      turn.current++;
      recording.current?.cancel();
      recording.current?.over();
      stopPlaying();
    },
    [],
  );

  return {
    phrase,
    ear,
    stage,
    /** The last recording, and how it was. The one before it stays until then. */
    take,
    reading,
    before,
    /** A reading without a result, as it couldn't be matched to the phrase (isOther). */
    unmatched,
    /** So many in a row. */
    misses,
    tries,
    /** The chosen word. */
    word,
    choose,
    trouble,
    reason,
    /** It ran until the recorder stopped it. */
    long: !!take && take.seconds >= LONGEST_S,
    level: () => level.current,
    start,
    stop,
    cancel,
    /** Judges the same recording once more. */
    again: () => take && void judgeIt(take),
  };
}
export type Practice = ReturnType<typeof usePractice>;
