"use client";

// Say a phrase and see how it was: the phrase, one line that records and plays,
// and the result with its words and sounds. The same card is a question from
// the teacher (say-question.tsx) and practice inside a reply (phrase.tsx).
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import { ChevronDown, Info, MicOff, RotateCcw, TriangleAlert, User, X } from "lucide-react";
import { cn } from "cn";
import { Spinner } from "@/components/spinner";
import { Button } from "@/components/ui/button";
import { inner } from "@/components/questions/parts";
import { ViewLink } from "@/components/view-link";
import { device, isLocal } from "@/lib/account";
import type { Phrase, Reading } from "@/lib/schema/speech";
import { canJudge, wake } from "@/lib/speech/ear";
import { languageName } from "@/lib/speech/languages";
import { loadLearning, useLearning } from "@/lib/speech/learning";
import { ownWordKey, playOwnWord, playWord, stopPlaying, usePlaying, useSpeaks, wordKey } from "@/lib/speech/player";
import { type Practice, type PracticeTrouble, usePractice } from "@/lib/speech/practice";
import { percent, SHORT, tonesOpen, verdict } from "@/lib/speech/scores";
import { dirOf, ListenButton, ScoreDetails, sizeOf, SoundIcon, Sounds, voiceTrouble, Words } from "./parts";
import { RecordingLine } from "./recording";
import { SoundsBefore } from "./sounds-before";

export type SayCardProps = {
  phrase: Phrase;
  /** Only in a question. */
  onSend?: (reading: Reading, tries: number) => void;
  /** Only in a question: "not now". */
  onLater?: () => void;
  /** Only in practice. */
  onClose?: () => void;
};

export function SayCard(props: SayCardProps) {
  return <SayView {...props} practice={usePractice(props.phrase)} />;
}

const troubles: Record<PracticeTrouble, string> = {
  refused: device === "computer" ? "The microphone is blocked. Allow Learnbetter to use it in this computer’s settings, then try again." : "Your browser is blocking the microphone. Allow it in the site settings, then try again.",
  missing: "No microphone found. Connect one, then try again.",
  taken: "Another app is using the microphone. Close it there, then try again.",
  silent: "Nothing was heard. Check that the right microphone is on, then try again.",
  other: "Recording didn’t work. Try again.",
  offline: "Couldn’t load the speech model. Check your connection. Your recording is kept.",
  browser: "This browser can’t judge speech. You can still compare your recording with the voice, or use a current Chrome, Edge, Firefox or Safari.",
  unjudged: "Couldn’t judge that. Your recording is kept.",
  unmatched: "Couldn’t match this to the phrase, so there’s no score. That can be the program’s mistake.",
};
/** The program does that to native speakers too, so nobody is sent round again and again. */
const unmatchedAgain = (speaks: boolean) => `Couldn’t match this one either. It may well be the program, so ${speaks ? "compare the two by ear and " : ""}go on.`;
/** Nothing is broken; it only needs saying. */
const calm = new Set<PracticeTrouble>(["silent", "taken", "browser", "unmatched"]);
/** The recording is there, and only wasn't judged. */
const kept = new Set<PracticeTrouble>(["offline", "unjudged"]);

function Note({ alert, icon, action, children }: { alert?: boolean; icon: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <div
      role={alert ? "alert" : "status"}
      className={cn(
        "mt-3 flex animate-in items-center gap-2.5 rounded-xl border px-3 py-2 text-[13px] leading-[1.45] text-muted-foreground duration-200 fade-in-0 [&>svg]:size-[17px]",
        alert && "border-danger/38 bg-[color-mix(in_srgb,var(--danger)_9%,var(--raised))] text-foreground [&>svg]:text-danger",
      )}
    >
      {icon}
      <div className="min-w-0 flex-1 text-pretty">{children}</div>
      {action}
    </div>
  );
}

/** `disabled`: the reply is still coming. `head`: where the phrase begins. */
export function SayView({ practice, phrase, onSend, onLater, onClose, disabled, title, head }: SayCardProps & { practice: Practice; disabled?: boolean; title?: ReactNode; head?: Ref<HTMLDivElement> }) {
  const { stage, reading, unmatched, trouble, ear, take } = practice;
  const result = reading ?? unmatched;
  /** What to do next is to send it, not to say it once more. */
  const enough = !!onSend && (!!reading || (!!unmatched && practice.misses > 1));
  const id = useId();
  const [silent, setSilent] = useState<string>();
  const [details, setDetails] = useState(false);
  const [looking, setLooking] = useState(false);
  const speaks = useSpeaks(phrase.lang);
  const button = useRef<HTMLButtonElement>(null);
  const live = stage === "recording";
  const after = stage === "after";
  const able = canJudge(phrase.lang);
  const strange = useStrange(phrase.lang) && speaks === "voice";
  // Opened to practise: the next key records.
  useEffect(() => {
    if (!onClose) return;
    button.current?.focus({ preventScroll: true });
    if (able) void wake(phrase.lang).catch(() => {});
  }, []);
  const retry = () => {
    setSilent(undefined);
    practice.start();
    button.current?.focus({ preventScroll: true });
  };
  const size = sizeOf(phrase.text);
  const word = reading?.words[practice.word];
  const said = reading && verdict(phrase.lang, reading, practice.before);
  /** Until there's a result, which shows them with their scores. */
  const unsaid = able && !reading;
  return (
    <div
      className={cn(inner, "relative")}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !(live || onClose)) return;
        e.preventDefault();
        e.stopPropagation();
        if (live) practice.cancel();
        else onClose!();
      }}
    >
      {title && <div className="mb-3.5">{title}</div>}
      <div ref={head} className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {reading ? (
            <Words reading={reading} lang={phrase.lang} chosen={practice.word} onChoose={practice.choose} size={size} faded={!after} />
          ) : (
            <div lang={phrase.lang} dir={dirOf(phrase.lang)} className={cn(size, "w-fit py-[5px] text-start text-pretty wrap-anywhere")}>
              {phrase.text}
            </div>
          )}
        </div>
        <div className={cn("flex flex-none items-center gap-1", onClose && "-mr-1.5")}>
          {speaks && (
            <ListenButton phrase={phrase} disabled={live} onFail={setSilent} className="@max-[460px]/card:size-10 @max-[460px]/card:p-0 @max-[460px]/card:pointer-coarse:size-11">
              <span className="@max-[460px]/card:hidden">Listen</span>
            </ListenButton>
          )}
          {onClose && (
            <Button type="button" variant="ghost" size="icon" className="rounded-full pointer-coarse:size-11" aria-label="Close" title="Close (Esc)" onClick={onClose}>
              <X />
            </Button>
          )}
        </div>
      </div>
      {phrase.meaning && <div className={cn("text-[14px] leading-normal text-muted-foreground", reading ? "mt-1" : "mt-0.5")}>{phrase.meaning}</div>}
      {!speaks && <div className="mt-1.5 text-[13px] leading-normal text-faint">This {device} has no voice for {languageName(phrase.lang)}, so there’s nothing to listen to.</div>}
      <div className="mt-3.5">
        <RecordingLine practice={practice} disabled={disabled || !able} focus={button} />
      </div>
      {silent && (
        <Note alert icon={<TriangleAlert aria-hidden="true" />}>
          {silent}
        </Note>
      )}
      {!able && <Note icon={<MicOff aria-hidden="true" />}>{isLocal ? "Nothing on this computer can judge how you say it." : `${languageName(phrase.lang)} can’t be judged yet.`}{speaks && " Listen, and say it after the voice."}</Note>}
      {trouble && (
        <Note
          key={trouble}
          alert={!calm.has(trouble)}
          icon={trouble === "unmatched" ? <Info aria-hidden="true" /> : calm.has(trouble) ? <MicOff aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
          action={
            kept.has(trouble) && (
              <Button type="button" variant="link" className="h-8 px-2 text-[13px] font-semibold pointer-coarse:h-11" onClick={practice.again}>
                Judge again
              </Button>
            )
          }
        >
          {(trouble === "unjudged" && practice.reason) || (trouble === "unmatched" && practice.misses > 1 && unmatchedAgain(!!speaks)) || troubles[trouble]}
        </Note>
      )}
      {reading && word && (
        <div className={cn("transition-opacity duration-160", !after && "pointer-events-none opacity-35")} inert={!after}>
          <div className="mt-3 flex items-baseline gap-4">
            <div className="min-w-0 flex-1 text-[14.5px] leading-normal font-[550]">{said}</div>
            {reading.words.length > 1 && (
              <div className={cn("flex-none text-[13px] text-muted-foreground tabular-nums", reading.words.length > SHORT && "[&>b]:font-[650] [&>b]:text-foreground")}>
                Phrase <b className="ml-0.5 font-[550]">{percent(reading.prob)}</b>
              </div>
            )}
          </div>
          <div className="mt-3 border-t pt-3">
            {/* As far out as the buttons' own margins, so that they align when they wrap. */}
            <div className="-mx-2 mb-2 flex flex-wrap items-center">
              <div className="mr-auto min-w-0 px-2 py-1 text-[13px] leading-[1.4] font-semibold wrap-anywhere">
                {word.omitted ? "“" : "Sounds in “"}
                <bdi lang={phrase.lang}>{word.text}</bdi>”
              </div>
              <WordSounds practice={practice} speaks={!!speaks} onFail={setSilent} />
            </div>
            {word.omitted ? (
              <div className="text-[13px] leading-normal text-muted-foreground">It wasn’t heard in your recording, so there’s nothing to judge. Say it with the rest of the phrase.</div>
            ) : (
              <Sounds phrase={phrase} words={reading.words} index={practice.word} take={take} />
            )}
            {!word.omitted && tonesOpen(phrase.lang, reading) && <div className="mt-2 text-[12.5px] leading-normal text-faint">The tone isn’t judged.{speaks && " Compare yours with the voice."}</div>}
          </div>
        </div>
      )}
      {/* Before a phrase is practised that can't be judged there can be nothing in it. */}
      <div className={cn("mt-3 flex min-h-[38px] flex-wrap items-center gap-x-2 gap-y-2.5 pointer-coarse:min-h-11", onClose && !able && !strange && (stage === "before" || live) && "hidden")}>
        <div className="mr-auto flex min-w-0 flex-wrap items-center gap-x-2.5 text-[12.5px] leading-[1.45] text-muted-foreground">
          {unsaid && (
            <Opens open={looking} controls={id + "sounds"} disabled={live} onPress={() => setLooking(!looking)}>
              Sounds
            </Opens>
          )}
          {stage === "judging" || ear.at === "loading" ? (
            <Getting ear={ear} judging={stage === "judging"} />
          ) : reading && after ? (
            <Opens open={details} controls={id + "details"} onPress={() => setDetails(!details)}>
              Score details
            </Opens>
          ) : strange && stage === "before" ? (
            <ViewLink to={{ view: "settings", section: "languages" }} className="fa-say-choose -ml-1.5 inline-flex items-center rounded-sm px-1.5 py-[3px] font-[550] outline-offset-1 hover:bg-secondary hover:text-foreground pointer-coarse:min-h-11">
              Choose a voice for {languageName(phrase.lang)}
            </ViewLink>
          ) : null}
        </div>
        <div className="ml-auto flex items-center gap-2 empty:hidden">
        {onLater && !reading && !(unmatched && after) && (
          <Button type="button" variant="ghost" className="h-[38px] pointer-coarse:h-11" disabled={disabled} onClick={onLater}>
            Not now
          </Button>
        )}
        {after && take && (
          <Button type="button" variant={enough ? "outline" : "default"} className={cn(action, enough && "bg-transparent")} disabled={disabled} onClick={retry}>
            <RotateCcw /> {reading ? "Try again" : "Say it again"}
          </Button>
        )}
        {after && result && onSend && (
          <Button type="button" variant={enough ? "default" : "outline"} className={cn(action, !enough && "bg-transparent")} disabled={disabled} onClick={() => (stopPlaying(), onSend(result, practice.tries))}>
            Send
          </Button>
        )}
        </div>
      </div>
      {details && reading && after && <ScoreDetails id={id + "details"} lang={phrase.lang} reading={reading} long={practice.long} />}
      {/* While they speak nothing else may be heard. */}
      {looking && unsaid && (
        <div inert={live} className={cn("transition-opacity duration-160", live && "opacity-35")}>
          <SoundsBefore id={id + "sounds"} phrase={phrase} />
        </div>
      )}
      <span className="sr-only" role="status">
        {live ? "Recording. It stops by itself, or press Enter to stop and Escape to cancel." : stage === "judging" ? "Judging." : after && said ? said + " Phrase " + percent(reading.prob) + "." : ""}
      </span>
    </div>
  );
}
/** A quiet button that opens something below it. */
function Opens({ open, controls, disabled, onPress, children }: { open: boolean; controls: string; disabled?: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-expanded={open}
      aria-controls={open ? controls : undefined}
      className="-ml-1.5 inline-flex items-center gap-1 rounded-sm px-1.5 py-[3px] font-[550] outline-offset-1 hover:not-disabled:bg-secondary hover:not-disabled:text-foreground disabled:opacity-50 pointer-coarse:min-h-11"
      onClick={onPress}
    >
      {children}
      <ChevronDown aria-hidden="true" className={cn("size-3.5 transition-[rotate] duration-160 motion-reduce:transition-none", open && "rotate-180")} />
    </button>
  );
}
const action = "h-[38px] px-[18px] font-semibold transition-[background-color,color,scale] active:not-disabled:scale-97 pointer-coarse:h-11";

/** Whether the voice of the replies says this language's phrases, as no native one was chosen. */
function useStrange(lang: string) {
  const learning = useLearning();
  const [known, setKnown] = useState(false);
  useEffect(() => void loadLearning().then(() => setKnown(true), () => {}), []);
  return known && !learning.find((l) => l.lang === lang)?.voice;
}

/** What is still on its way: the model, once, or the result. */
function Getting({ ear, judging }: { ear: Practice["ear"]; judging: boolean }) {
  // When it's here already it takes no time worth mentioning.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 500);
    return () => clearTimeout(t);
  }, []);
  if (ear.at === "loading" && slow && ear.bytes && ear.share < 1) {
    const all = Math.max(1, Math.round(ear.bytes / 1e6));
    const share = Math.min(1, ear.share);
    return (
      <div className="flex items-center gap-2.5">
        <span role="progressbar" aria-label="Getting ready" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} className="h-1 w-16 flex-none overflow-hidden rounded-full bg-input">
          <i className="block h-full origin-left bg-brand transition-[scale] duration-200" style={{ scale: share + " 1" }} />
        </span>
        <span className="tabular-nums">
          Getting ready, just this once: {Math.round(share * all)} of {all} MB
        </span>
      </div>
    );
  }
  // What is there still has to start, which takes a few seconds.
  const starting = ear.at === "loading" && slow;
  return judging || starting ? (
    <span className="flex items-center gap-2">
      <Spinner /> {starting ? "Getting ready…" : "Judging…"}
    </span>
  ) : null;
}

/** The chosen word in the voice and in one's own. Pressed one after the other, they play one after the other. */
function WordSounds({ practice, speaks, onFail }: { practice: Practice; speaks: boolean; onFail: (why: string | undefined) => void }) {
  const { phrase, reading, take, word: index } = practice;
  const word = reading!.words[index];
  const voiceAt = usePlaying(wordKey(phrase, index));
  const ownAt = usePlaying(ownWordKey(phrase, index));
  const button = "h-8 rounded-md px-2 text-[13px] font-[550] hover:bg-accent hover:no-underline pointer-coarse:h-11";
  return (
    <div className="flex items-center gap-1">
      {speaks && (
        <Button
          type="button"
          variant="link"
          className={button}
          onClick={() => {
            onFail(undefined);
            playWord(phrase, index, word.text).catch((e) => onFail(voiceTrouble(e)));
          }}
        >
          <SoundIcon at={voiceAt} /> Play word
        </Button>
      )}
      {take && !word.omitted && (
        <Button type="button" variant="link" className={button} aria-label="Play your word" onClick={() => void playOwnWord(phrase, index, take, word).catch(() => {})}>
          <SoundIcon at={ownAt} icon={User} /> Yours
        </Button>
      )}
    </div>
  );
}
