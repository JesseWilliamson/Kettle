"use client";

// The parts of a reading: its words, the sounds of one of them, and what the
// numbers mean. The card and an answered question share them. They stand inside
// a reply's text too, whose rules reach every p, ul and h3 (chat/markdown.css),
// so they are made of plain elements with roles.
import { useId, type ReactNode } from "react";
import { Volume2 } from "lucide-react";
import { cn } from "cn";
import { Spinner } from "@/components/spinner";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import type { Phrase, Reading, SpokenWord } from "@/lib/schema/speech";
import { languageName } from "@/lib/speech/languages";
import { phraseKey, playPhrase, stopPlaying, usePlaying } from "@/lib/speech/player";
import { isWeak, percent, SHORT, tonesOpen, weakSounds } from "@/lib/speech/scores";

export const dirOf = (lang: string) => (lang === "ar" || lang === "he" ? "rtl" : "ltr");
/** Long phrases are set smaller, so that they stay a few lines. */
export const sizeOf = (text: string) =>
  text.length > 60
    ? "text-[17px] leading-[1.45] font-[550] @max-[460px]/card:text-base"
    : text.length > 24
      ? "text-[20px] leading-[1.4] font-[550] tracking-[-0.01em] @max-[460px]/card:text-[18px]"
      : "text-[25px] leading-[1.35] font-semibold tracking-[-0.015em] @max-[460px]/card:text-[22px]";

/** An icon that shows whether its sound is on its way or playing. */
export function SoundIcon({ at, icon: Icon = Volume2, className }: { at?: "coming" | "sounding"; icon?: typeof Volume2; className?: string }) {
  return at === "coming" ? <Spinner className={className} /> : <Icon aria-hidden="true" className={cn(at && "text-brand-ink", className)} />;
}

/** Says the phrase, or stops it. */
export function ListenButton({ phrase, label = "Listen", tabIndex, disabled, onFail, className, children }: { phrase: Phrase; label?: string; tabIndex?: number; disabled?: boolean; onFail: (why: string | undefined) => void; className?: string; children?: ReactNode }) {
  const at = usePlaying(phraseKey(phrase));
  return (
    <Button
      type="button"
      variant="outline"
      tabIndex={tabIndex}
      disabled={disabled}
      aria-label={label}
      title={at ? "Stop" : label}
      className={cn("h-9 rounded-full bg-transparent pr-3.5 pl-3 font-[550] hover:not-disabled:bg-accent pointer-coarse:h-11", className)}
      onClick={() => {
        onFail(undefined);
        if (at) return stopPlaying();
        playPhrase(phrase).catch((e) => onFail(voiceTrouble(e)));
      }}
    >
      <SoundIcon at={at} />
      {children}
    </Button>
  );
}
/** What went wrong with the voice. The server's own words are for the person already. */
export const voiceTrouble = (e: unknown) => (e instanceof ApiError ? e.message : "Couldn’t play that. Check your connection, then try again.");

const numbers = "text-[12.5px] leading-[1.45] tabular-nums whitespace-nowrap";

/** The words with their scores. One of them is chosen, unless none has to be. */
export function Words({ reading, lang, chosen, onChoose, size, faded }: { reading: Reading; lang: string; chosen?: number; onChoose: (word: number) => void; size: string; faded?: boolean }) {
  const name = useId();
  const dir = dirOf(lang);
  return (
    <div role="radiogroup" aria-label="Words" dir={dir} className="-mx-2.5 flex w-fit flex-wrap gap-y-0.5">
      {reading.words.map((word, i) => (
        <Word key={i} word={word} lang={lang} name={name} size={size} faded={faded} checked={chosen === i} onChoose={() => onChoose(i)} />
      ))}
    </div>
  );
}
function Word({ word, lang, name, size, faded, checked, onChoose }: { word: SpokenWord; lang: string; name: string; size: string; faded?: boolean; checked: boolean; onChoose: () => void }) {
  const weak = isWeak(word);
  const score = word.omitted ? "not heard" : percent(word.prob);
  return (
    <label
      className={cn(
        "relative flex min-w-11 cursor-pointer flex-col items-center rounded-[10px] border border-transparent px-[9px] pt-1 pb-[5px] transition-[background-color,border-color] duration-120 has-focus-visible:outline-2 has-focus-visible:outline-brand hover:bg-accent",
        checked && "border-brand-line bg-brand-soft hover:bg-brand-soft",
      )}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChoose}
        aria-label={word.text + ", " + score + (weak && !word.omitted ? ", not clear yet" : "")}
        className="pointer-events-none absolute top-1/2 left-1/2 size-px opacity-0"
      />
      <span lang={lang} aria-hidden="true" className={cn(size, word.omitted && "text-muted-foreground")}>
        {word.text}
      </span>
      <span dir="ltr" aria-hidden="true" className={cn(numbers, "transition-opacity duration-160", weak ? "font-semibold text-warn" : "text-muted-foreground", faded && "opacity-35")}>
        {score}
      </span>
    </label>
  );
}

const seconds = (at: number) => Math.max(0, at).toFixed(2);
/** The sounds of a word, in the order they were said. `from`: where the shown recording begins. */
export function Sounds({ word, from = 0 }: { word: SpokenWord; from?: number }) {
  const weak = weakSounds(word);
  const tile = (marked: boolean) =>
    cn("min-w-0 rounded-[10px] bg-secondary/65 px-3 py-2 dark:bg-secondary/80", marked && "bg-[color-mix(in_srgb,var(--warn)_13%,transparent)] dark:bg-[color-mix(in_srgb,var(--warn)_13%,transparent)]");
  const score = (chance: number, marked: boolean) => <span className={cn(numbers, marked ? "font-semibold text-warn" : "text-muted-foreground")}>{percent(chance)}</span>;
  return (
    <div role="list" aria-label={"Sounds in " + word.text} className="grid grid-cols-[repeat(auto-fill,minmax(116px,1fr))] gap-2">
      {word.sounds.map((sound, i) => (
        <div key={i} role="listitem" className={tile(weak.includes(sound))}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[17px] leading-[1.4] font-medium">/{sound.ipa}/</span>
            {score(sound.prob, weak.includes(sound))}
          </div>
          <div className="text-[11.5px] leading-[1.45] text-faint tabular-nums">
            {seconds(sound.start - from)}–{seconds(sound.end - from)} s
          </div>
        </div>
      ))}
      {word.tone && (
        <div role="listitem" className={tile(word.tone.prob < 0.5)}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[14.5px] leading-[1.64] font-medium">Tone</span>
            {score(word.tone.prob, word.tone.prob < 0.5)}
          </div>
          <div className="text-[11.5px] leading-[1.45] text-faint">{word.tone.expected ?? "the whole word"}</div>
        </div>
      )}
    </div>
  );
}

/** Languages whose scores Pronunciada compared with experts' marks of learners. */
const RATED = ["de", "en", "es", "fr", "it", "zh"];
/** What the numbers mean, what they leave out, and whose work they are. */
export function ScoreDetails({ id, lang, reading, long }: { id: string; lang: string; reading: Reading; long?: boolean }) {
  const name = languageName(lang);
  // "pronunciada 1.6.0 · vi · own file of 27 Dec, 14:05"
  const [judge, , ...own] = reading.judge.split(" · ");
  const version = /\d+\.\d+(\.\d+)?/.exec(judge)?.[0];
  return (
    <div id={id} className="mt-3 grid gap-2 border-t pt-3 text-[13px] leading-[1.55] text-muted-foreground">
      <div>
        A score is the chance that a trained listener would accept what you said. Below 50 % it’s marked. Small changes between two tries mean nothing.
        {reading.words.length <= SHORT && " In a phrase this short, go by the words and not by the number for the phrase."}
      </div>
      {tonesOpen(lang, reading) && <div>Tones aren’t judged: a word with the wrong tone can still score well. Compare yours with the voice to hear them.</div>}
      {!RATED.includes(lang) && <div>These scores haven’t been compared with experts’ marks of people learning {name}, so take them as a hint.</div>}
      {long && <div>Recording stops after 15 seconds. You can stop it yourself as soon as you’re done.</div>}
      <div>Your recording stays in this browser and is gone when you leave.</div>
      <div>
        Judged by{" "}
        <a className={credit} href="https://pronunciada.dev" target="_blank" rel="noopener noreferrer">
          Pronunciada{version && " " + version}
        </a>{" "}
        (Apache 2.0) with the speech model{" "}
        <a className={credit} href="https://github.com/lingjzhu/zipa" target="_blank" rel="noopener noreferrer">
          ZIPA
        </a>{" "}
        by Zhu et al. (CC BY 4.0, compressed){own.length ? ", from your " + own.join(" · ") : ""}.
      </div>
    </div>
  );
}
const credit = "text-brand-ink underline decoration-brand-line underline-offset-2 hover:decoration-current";
