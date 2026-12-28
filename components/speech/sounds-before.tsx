"use client";

// The sounds of a phrase before anybody has said it: somebody who meets a new word
// wants to hear what it's made of first. The server works them out, as it does for
// judging. They are the same tiles as after a recording, without scores.
import { useEffect, useState } from "react";
import { CircleAlert } from "lucide-react";
import { Spinner } from "@/components/spinner";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import type { Phrase, SpokenWord } from "@/lib/schema/speech";
import { targetOf } from "@/lib/speech/ear";
import { learningOf, loadLearning } from "@/lib/speech/learning";
import { unsaid } from "@/lib/speech/reading";
import { Sounds, Words } from "./parts";

export function SoundsBefore({ id, phrase }: { id: string; phrase: Phrase }) {
  const { lang, text } = phrase;
  const [words, setWords] = useState<SpokenWord[]>();
  const [trouble, setTrouble] = useState<string>();
  const [word, choose] = useState(0);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let gone = false;
    setTrouble(undefined);
    // Another accent has other sounds, so it has to be known.
    loadLearning()
      .catch(() => {})
      .then(() => targetOf({ lang, text }, learningOf(lang).accent))
      .then(
        (target) => gone || setWords(unsaid(target)),
        (e) => gone || setTrouble(e instanceof ApiError ? e.message : "Couldn’t get the sounds. Check your connection, then try again."),
      );
    return () => void (gone = true);
  }, [lang, text, tries]);
  return (
    <div id={id} role="group" aria-label="Sounds of the phrase" className="mt-3 border-t pt-3">
      {trouble ? (
        <div role="alert" className="flex items-center gap-2.5 text-[13px] leading-[1.45] text-muted-foreground">
          <CircleAlert aria-hidden="true" className="size-4 flex-none text-danger" />
          <span className="min-w-0 flex-1 text-pretty">{trouble}</span>
          <Button type="button" variant="link" className="h-8 px-2 text-[13px] font-semibold pointer-coarse:h-11" onClick={() => setTries(tries + 1)}>
            Try again
          </Button>
        </div>
      ) : !words ? (
        <div role="status" className="flex h-[58px] items-center gap-2 text-[13px] text-muted-foreground">
          <Spinner /> Finding the sounds…
        </div>
      ) : !words.length ? (
        <div className="text-[13px] leading-normal text-muted-foreground">There are no sounds to show for this phrase.</div>
      ) : (
        <>
          {words.length > 1 && (
            <div className="mb-2">
              <Words reading={{ words }} lang={lang} chosen={word} onChoose={choose} size="text-[16px] leading-[1.45] font-[550]" before />
            </div>
          )}
          <Sounds phrase={phrase} words={words} index={word} before />
        </>
      )}
    </div>
  );
}
