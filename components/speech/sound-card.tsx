"use client";

// One sound: its sign and name, how the mouth makes it, what English has near it,
// what it is mixed up with, and a word that has it. It opens below the tiles, so
// that one can go from sound to sound without closing anything.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { User, Volume2, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import type { Phrase, SpokenWord } from "@/lib/schema/speech";
import { type OwnCurve, ownCurve, type Pitch, pitchOf } from "@/lib/speech/pitch";
import { ownWordKey, phraseKey, playOwnWord, playPhrase, usePlaying } from "@/lib/speech/player";
import type { Take } from "@/lib/speech/recorder";
import { type About, type Plays, recordingOf } from "@/lib/speech/sounds";
import { keyOf, playSound, soundKey } from "@/lib/speech/sounds/play";
import { drawn, joined, tonesIn } from "@/lib/speech/tones";
import { credit, SoundIcon, voiceTrouble } from "./parts";
import { signs } from "./signs";
import { ToneCurve } from "./tone-curve";
import { VowelChart } from "./vowel-chart";

export type SoundCardProps = {
  id: string;
  about: About;
  lang: string;
  accent?: string;
  /** The word they practise, in its phrase, and what was recorded. */
  practised?: { phrase: Phrase; words: SpokenWord[]; index: number; take?: Take };
  /** What plays for a sound that is only heard in the word they practise. */
  inWord?: string;
  /** There's a voice for this language. */
  speaks: boolean;
  trouble?: string;
  onTrouble: (why: string | undefined) => void;
  onHear: () => void;
  onClose?: () => void;
};
export function SoundCard({ id, about, lang, accent, practised, inWord = "", speaks, trouble, onTrouble, onHear, onClose }: SoundCardProps) {
  const { shown, tone, name, letters, how, english, pair, plays, picture } = about;
  /** Their curves, where they are known. */
  const tones = picture && "tones" in picture ? picture.tones : undefined;
  const word = practised?.words[practised.index];
  const take = word?.omitted ? undefined : practised?.take;
  const own = useOwnCurve(tones && practised, lang, accent);
  const box = useRef<HTMLDivElement>(null);
  /** Whoever has scrolled since it opened is looking at something else. */
  const away = useRef(false);
  useEffect(() => {
    const over = new AbortController();
    for (const type of ["wheel", "touchmove"]) addEventListener(type, () => void (away.current = true), { passive: true, signal: over.signal });
    return () => over.abort();
  }, []);
  // It may open below the edge of the screen, and what is said about their own line makes it longer.
  useEffect(() => {
    if (!away.current) box.current!.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [own.known]);
  const mine = practised ? ownWordKey(practised.phrase, practised.index) : "";
  const key = keyOf(about, lang) ?? inWord;
  /** Its own sound, a hum, or only a word that has it. */
  const kind = !plays ? "word" : "hums" in plays ? "hum" : "word" in plays ? "word" : "sound";
  const audible = plays && !("word" in plays) ? true : speaks && !!(plays || word);
  const play = (run: Promise<void>) => {
    onTrouble(undefined);
    run.catch((e) => onTrouble(voiceTrouble(e)));
  };
  return (
    <div
      ref={box}
      id={id}
      data-opened
      role="group"
      aria-label={"About " + (tone ? "the tone " + shown : name)}
      className="mt-2 scroll-mb-11 animate-in rounded-xl border bg-[color-mix(in_srgb,var(--background)_65%,var(--raised))] px-4 pt-3 pb-3.5 duration-200 fade-in-0 motion-reduce:animate-none @max-[460px]/card:px-3"
    >
      <div className="flex items-center gap-3">
        <span className={cn("flex-none leading-none font-medium", tone ? "text-[19px]" : "text-[27px]", !tone && signs(shown))}>{shown}</span>
        <div className="min-w-0 flex-1">
          <div className="text-[14.5px] leading-[1.35] font-[550]">{name}</div>
          {letters && (
            <div className="text-[12.5px] leading-[1.45] text-muted-foreground">
              written{" "}
              <bdi lang={lang} className="font-[550] text-foreground">
                {letters}
              </bdi>
            </div>
          )}
        </div>
        {audible && (
          <Hear playing={key} label={kind === "hum" ? "Hear it hummed" : kind === "word" ? "Hear it in a word" : "Hear it alone"} strong onPress={onHear}>
            {kind === "hum" ? "Hummed" : kind === "word" ? <bdi lang={lang}>{plays && "word" in plays ? plays.word : word?.text}</bdi> : "Listen"}
          </Hear>
        )}
        {onClose && (
          <Button type="button" variant="ghost" size="icon" className="-mr-2 -ml-1.5 rounded-full pointer-coarse:size-11" aria-label="Hide this sound" title="Hide (Esc)" onClick={onClose}>
            <X />
          </Button>
        )}
      </div>
      <div className="mt-2.5 flex items-start gap-4 @max-[460px]/card:flex-col @max-[460px]/card:gap-2.5">
        {picture && (
          <div className="flex-none">
            {"vowels" in picture ? <VowelChart vowels={picture.vowels} other={picture.other} /> : <ToneCurve tones={picture.tones} own={own.curve} hummed={key} said={mine} />}
          </div>
        )}
        <div className="grid min-w-0 flex-1 gap-2 text-[13.5px] leading-[1.5]">
          <div className="text-pretty">{how}</div>
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1">
            {english && <Row label="In English">{english}</Row>}
            {pair && (
              <Row label="Not">
                <Sound plays={pair.plays} shown={pair.shown} lang={lang} speaks={speaks} tone={tone} onTrouble={onTrouble} />
                {pair.why && <span className="text-muted-foreground">{pair.why}</span>}
              </Row>
            )}
            {about.word && !(plays && "word" in plays) && (
              <Row label="Example">
                {speaks ? (
                  <Hear playing={phraseKey({ lang, text: about.word.text })} label={"Hear the example " + about.word.text} onPress={() => play(playPhrase({ lang, text: about.word!.text }))}>
                    <bdi lang={lang}>{about.word.text}</bdi>
                  </Hear>
                ) : (
                  <bdi lang={lang} className="font-[550]">
                    {about.word.text}
                  </bdi>
                )}
                <span className="text-muted-foreground">{about.word.meaning}</span>
              </Row>
            )}
            {/* The word itself has its buttons above the tiles: here its line is what counts. */}
            {practised && word && take && own.curve && (
              <Row label="You">
                <Hear playing={mine} icon={User} label={"Hear yourself say " + word.text} onPress={() => play(playOwnWord(practised.phrase, practised.index, take, word, false))}>
                  <bdi lang={lang}>{word.text}</bdi>
                </Hear>
                <span className="text-muted-foreground">the thin line</span>
              </Row>
            )}
          </div>
          {tones && take && own.known && !own.curve && <div className="text-[12.5px] leading-normal text-faint">Couldn’t find the pitch in this one, so your line isn’t drawn.</div>}
          {own.curve && practised?.words.length === 1 && <div className="text-[12.5px] leading-normal text-faint">With a single word only the shape of your line can be compared, not how high it is.</div>}
        </div>
      </div>
      {trouble && (
        <div role="alert" className="mt-2 text-[12.5px] leading-normal text-danger">
          {trouble}
        </div>
      )}
      {kind === "hum" && <div className="mt-2.5 text-[11.5px] leading-normal text-faint">{tones ? "Hummed by the page along the thick line. It isn’t a voice." : "Hummed by the page, from one vowel to the next. It isn’t a voice."}</div>}
      {kind === "word" && !plays && <div className="mt-2.5 text-[11.5px] leading-normal text-faint">There’s no recording of this sound alone, so it’s heard in the word.</div>}
      {plays && "signs" in plays && <Credit plays={plays} />}
    </div>
  );
}

function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <>
      <span className="text-[12.5px] text-faint">{label}</span>
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">{children}</span>
    </>
  );
}

/** A small button that plays something, and shows when it does. */
function Hear({ playing, label, icon = Volume2, strong, onPress, children }: { playing: string; label: string; icon?: typeof Volume2; strong?: boolean; onPress: () => void; children: ReactNode }) {
  const at = usePlaying(playing);
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex flex-none cursor-pointer items-baseline gap-1.5 rounded-md font-[550] transition-colors duration-120 [&_svg]:size-3.5 [&_svg]:self-center",
        strong
          ? "h-8 items-center rounded-full border border-input px-3 text-[13px] hover:bg-accent pointer-coarse:h-11 [&_svg]:size-[15px]"
          : "relative -mx-1.5 px-1.5 py-0.5 text-[13.5px] hover:bg-accent pointer-coarse:before:absolute pointer-coarse:before:-inset-y-2 pointer-coarse:before:inset-x-0 [&_svg]:text-brand-ink",
      )}
      onClick={onPress}
    >
      <SoundIcon at={at} icon={icon} />
      {children}
    </button>
  );
}
/** What it's mixed up with, to be heard right after it. */
function Sound({ plays, shown, lang, speaks, tone, onTrouble }: { plays?: Plays; shown: string; lang: string; speaks: boolean; tone?: boolean; onTrouble: (why: string | undefined) => void }) {
  const sign = <span className={tone ? undefined : signs(shown)}>{tone ? shown : "/" + shown + "/"}</span>;
  if (!plays || ("word" in plays && !speaks)) return <span className="font-[550]">{sign}</span>;
  const key = "word" in plays ? phraseKey({ lang, text: plays.word }) : soundKey(lang, "not " + shown);
  return (
    <Hear
      playing={key}
      label={"Hear " + ("word" in plays ? "it in " + plays.word : "hums" in plays ? shown + ", hummed" : shown)}
      onPress={() => {
        onTrouble(undefined);
        playSound(key, plays, lang).catch((e) => onTrouble(voiceTrouble(e)));
      }}
    >
      {sign}
      {"word" in plays && (
        <span className="font-normal text-muted-foreground">
          in <bdi lang={lang}>{plays.word}</bdi>
        </span>
      )}
    </Hear>
  );
}

const LICENCE = "https://creativecommons.org/licenses/by-sa/3.0/";
/** The licence asks for the name, the page and that it was changed. */
function Credit({ plays }: { plays: { signs: string[] } }) {
  const all = [...new Map(plays.signs.map((sign) => recordingOf(sign)!).map((r) => [r.title, r])).values()];
  return (
    <div className="mt-2.5 text-[11.5px] leading-normal text-faint">
      Recorded by{" "}
      {all.map((r, i) => (
        <span key={r.title}>
          {i > 0 && " and "}
          <a className={credit} href={"https://commons.wikimedia.org/wiki/File:" + encodeURIComponent(r.title.replaceAll(" ", "_"))} target="_blank" rel="noopener noreferrer">
            {r.by}
          </a>
        </span>
      ))}
      ,{" "}
      {all.every((r) => r.licence.startsWith("CC")) ? (
        <a className={credit} href={LICENCE} target="_blank" rel="noopener noreferrer">
          CC BY-SA 3.0
        </a>
      ) : (
        "public domain"
      )}
      , shortened
    </div>
  );
}

const pitches = new WeakMap<Take, Pitch>();
/** Their own word as a line on the scale of its tone. Found after the card is there,
    as it takes a moment. */
function useOwnCurve(practised: SoundCardProps["practised"], lang: string, accent?: string): { known: boolean; curve?: OwnCurve } {
  const [own, setOwn] = useState<{ known: boolean; curve?: OwnCurve }>({ known: false });
  const { take, words, index } = practised ?? {};
  useEffect(() => {
    setOwn({ known: false });
    if (!take || !words) return;
    const soon = setTimeout(() => {
      let pitch = pitches.get(take);
      if (!pitch) pitches.set(take, (pitch = pitchOf(take.samples)));
      const said = words.map((w) => {
        const tones = w.omitted ? [] : tonesIn(w, lang, accent);
        return { start: w.start, end: w.end, curve: drawn(tones) ? joined(tones) : undefined };
      });
      setOwn({ known: true, curve: words[index!].omitted ? undefined : ownCurve(pitch, said, index!) });
    });
    return () => clearTimeout(soon);
  }, [take, words, index, lang, accent]);
  return own;
}
