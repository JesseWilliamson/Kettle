"use client";

// The sounds of a word as tiles. A press plays one by itself and opens a card
// about it below them: how it's made, what it's mixed up with, a word that has it.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "cn";
import type { Phrase, SpokenWord } from "@/lib/schema/speech";
import { useLearning } from "@/lib/speech/learning";
import { firstAccent } from "@/lib/speech/languages";
import { phraseKey, playPhrase, playWord, usePlaying, useSpeaks, wordKey } from "@/lib/speech/player";
import type { Take } from "@/lib/speech/recorder";
import { CLEAR, percent, weakSounds } from "@/lib/speech/scores";
import { type About, aboutSound, aboutTones, endings } from "@/lib/speech/sounds";
import { keyOf, playSound } from "@/lib/speech/sounds/play";
import { tonesIn } from "@/lib/speech/tones";
import { voiceTrouble } from "./parts";
import { signs } from "./signs";
import { SoundCard } from "./sound-card";

export type SoundsProps = {
  phrase: Phrase;
  /** All of its words, and which one is shown. */
  words: SpokenWord[];
  index: number;
  /** What was recorded, as long as it's there. */
  take?: Take;
  /** Nobody has said it yet, so there are no scores. */
  before?: boolean;
};
export function Sounds({ phrase, words, index, take, before }: SoundsProps) {
  const { lang } = phrase;
  const word = words[index];
  const id = useId();
  const accent = useLearning().find((l) => l.lang === lang)?.accent ?? firstAccent(lang);
  const speaks = useSpeaks(lang);
  const weak = before ? [] : weakSounds(word);
  const abouts = useMemo(() => {
    const units = word.sounds.map((s) => s.ipa);
    const end = endings(units);
    return units.map((unit, i) => aboutSound(unit, { lang, accent, end: end[i] }));
  }, [word, lang, accent]);
  const tones = useMemo(() => tonesIn(word, lang, accent), [word, lang, accent]);
  const aboutTone = useMemo(() => (tones.length ? aboutTones(tones, { lang, accent }) : undefined), [tones, lang, accent]);

  /** The open tile. The tone comes after the sounds. */
  const [open, setOpen] = useState<number>();
  const [trouble, setTrouble] = useState<string>();
  const tiles = useRef<(HTMLButtonElement | null)[]>([]);
  // Another word has other sounds.
  useEffect(() => setOpen(undefined), [index, word.text]);
  const about = open === undefined ? undefined : (abouts[open] ?? aboutTone);

  // To cut a word out of the phrase, the voice is judged. Before the first recording
  // that would fetch 60 MB, so the word is said by itself.
  const alone = { lang, text: word.text };
  const inWord = before ? phraseKey(alone) : wordKey(phrase, index);
  const hear = (what: About) => {
    setTrouble(undefined);
    // What has no sound of its own is heard in the word.
    const playing = what.plays ? playSound(keyOf(what, lang)!, what.plays, lang) : !speaks ? Promise.resolve() : before ? playPhrase(alone) : playWord(phrase, index, word.text, false);
    playing.catch((e) => setTrouble(voiceTrouble(e)));
  };
  const press = (i: number, what: About) => {
    setOpen(i);
    // Without a voice there's only the card, where nothing else plays the sound.
    if (what.plays && "word" in what.plays && !speaks) return setTrouble(undefined);
    hear(what);
  };
  const close = () => {
    const tile = tiles.current[open!];
    setOpen(undefined);
    tile?.focus({ preventScroll: true });
  };
  const judged = !before && word.tone;
  /** What plays when its tile is pressed. */
  const playing = (what?: About) => what && (keyOf(what, lang) ?? inWord);
  return (
    <div
      onKeyDown={(e) => {
        if (e.key !== "Escape" || open === undefined) return;
        // The next one closes the practice.
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
    >
      <div role="list" aria-label={"Sounds in " + word.text} className="grid grid-cols-[repeat(auto-fill,minmax(116px,1fr))] gap-2">
        {word.sounds.map((sound, i) => (
          <Tile
            key={i}
            ref={(el) => void (tiles.current[i] = el)}
            about={abouts[i]}
            sign={"/" + abouts[i].shown + "/"}
            playing={playing(abouts[i])}
            chance={before ? undefined : sound.prob}
            weak={weak.includes(sound)}
            controls={id}
            open={open === i}
            onPress={() => press(i, abouts[i])}
          />
        ))}
        {(aboutTone || judged) && (
          <Tile
            ref={(el) => void (tiles.current[word.sounds.length] = el)}
            about={aboutTone ?? { shown: "Tone", name: word.tone?.expected ?? "the whole word", how: "" }}
            tone
            sign={aboutTone ? (lang === "zh" ? "Tone " : "") + aboutTone.shown : "Tone"}
            playing={playing(aboutTone)}
            chance={judged ? judged.prob : undefined}
            weak={!!judged && judged.prob < CLEAR}
            controls={id}
            open={!!aboutTone && open === word.sounds.length}
            onPress={aboutTone && (() => press(word.sounds.length, aboutTone))}
          />
        )}
      </div>
      {about && (
        <SoundCard
          id={id}
          // Another one is another card: what is about to play and what went wrong start anew.
          key={open}
          about={about}
          lang={lang}
          accent={accent}
          practised={{ phrase, words, index, take }}
          inWord={inWord}
          speaks={!!speaks}
          trouble={trouble}
          onTrouble={setTrouble}
          onHear={() => hear(about)}
          onClose={close}
        />
      )}
    </div>
  );
}

const numbers = "text-[12.5px] leading-[1.45] tabular-nums whitespace-nowrap";
type TileProps = {
  ref: (el: HTMLButtonElement | null) => void;
  about: About;
  sign: string;
  tone?: boolean;
  playing?: string;
  chance?: number;
  weak: boolean;
  controls: string;
  open: boolean;
  onPress?: () => void;
};
function Tile({ ref, about, sign, tone, playing, chance, weak, controls, open, onPress }: TileProps) {
  const at = usePlaying(playing ?? "");
  const label = [tone ? sign + (/^tone/i.test(sign) ? "" : " tone") + ", " + about.name : about.name, chance !== undefined ? percent(chance) : undefined, weak ? "not clear yet" : undefined, tone && chance === undefined ? "not judged" : undefined].filter(Boolean).join(", ");
  return (
    <div role="listitem" className="min-w-0">
      <button
        ref={ref}
        type="button"
        disabled={!onPress}
        aria-label={label}
        aria-expanded={onPress && open}
        aria-controls={open ? controls : undefined}
        title={about.name}
        className={cn(
          "block w-full rounded-[10px] border border-transparent bg-secondary/65 px-3 py-[7px] text-start transition-[background-color,border-color,scale] duration-120 enabled:cursor-pointer enabled:hover:bg-secondary enabled:active:scale-98 motion-reduce:transition-none dark:bg-secondary/80 dark:enabled:hover:bg-[color-mix(in_srgb,var(--secondary)_80%,var(--foreground)_12%)]",
          weak &&
            "bg-[color-mix(in_srgb,var(--warn)_13%,transparent)] enabled:hover:bg-[color-mix(in_srgb,var(--warn)_20%,transparent)] dark:bg-[color-mix(in_srgb,var(--warn)_13%,transparent)] dark:enabled:hover:bg-[color-mix(in_srgb,var(--warn)_20%,transparent)]",
          open && "border-brand-line",
        )}
        onClick={onPress}
      >
        <span aria-hidden="true" className="flex items-baseline justify-between gap-2">
          <span className={cn("truncate font-medium transition-colors duration-120", tone ? "text-[14.5px] leading-[1.64]" : "text-[17px] leading-[1.4]", !tone && signs(sign), at && "text-brand-ink")}>{sign}</span>
          {chance !== undefined && <span className={cn(numbers, weak ? "font-semibold text-warn" : "text-muted-foreground")}>{percent(chance)}</span>}
        </span>
        <span aria-hidden="true" className="block truncate text-[11.5px] leading-[1.45] text-faint">
          {about.name}
        </span>
      </button>
    </div>
  );
}
