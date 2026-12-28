"use client";

// The words a card brings in, above what it asks: each with its sound and its
// meaning. They say themselves once, and somebody who knows one says so.
import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/toaster";
import { failure } from "@/lib/api";
import type { Fresh, WordsChange } from "@/lib/schema/words";
import { sayByItself } from "@/lib/speech/by-itself";
import { useLearnt } from "@/lib/speech/learning";
import { playPhrase, useSpeaks } from "@/lib/speech/player";
import { spokenOf } from "@/lib/speech/text";
import { changeWords, useWords } from "@/lib/speech/words";
import { dirOf, ListenButton } from "./parts";
import { usePhrases } from "./phrase";

const spoken = ({ word }: Fresh) => spokenOf(word);
/** A pattern has a hole in it, and nothing to say. */
const canSay = ({ kind }: Fresh) => kind !== "grammar";

/** Says the new words of a card once it can be answered, and `then` the rest that there is to hear. */
export function useAppearing({ id, lang, fresh = [], hushed, when, then }: { id: string; lang: string; fresh?: Fresh[]; /** They can't listen now. */ hushed: boolean; when: boolean; then?: () => Promise<unknown> }) {
  const speaks = useSpeaks(lang);
  // What came quietly stays quiet: they may listen again while it is there.
  const [quiet] = useState(hushed);
  const words = speaks ? fresh.filter(canSay) : [];
  const something = words.length > 0 || !!then;
  useEffect(() => {
    if (!when || !something || quiet) return;
    return sayByItself(id, lang, () => Promise.all([...words.map((word) => playPhrase({ lang, text: spoken(word) }, true)), then?.()]));
  }, [id, when, something]);
}

export function NewWords({ lang, words }: { lang: string; words: Fresh[] }) {
  const [silent, setSilent] = useState<string>();
  const sound = useSpeaks(lang) && words.some(canSay);
  return (
    <section aria-label="New words" className="rounded-t-[15px] border-b bg-secondary/45 px-5 py-2.5 @max-[460px]/card:px-3.5">
      <div className="flex gap-x-4 @max-[460px]/card:flex-col">
        <div className="flex-none text-[13px] leading-[34px] font-semibold text-brand-ink @max-[460px]/card:leading-[1.6]">New</div>
        <ul className="min-w-0 flex-1">
          {words.map((word) => (
            <NewWord key={word.word} lang={lang} fresh={word} sound={sound} onFail={setSilent} />
          ))}
        </ul>
      </div>
      {silent && (
        <p className="mt-1 text-[13px] leading-normal text-muted-foreground" role="status">
          {silent}
        </p>
      )}
    </section>
  );
}

function NewWord({ lang, fresh, sound, onFail }: { lang: string; fresh: Fresh; /** Some of these words can be heard. */ sound: boolean; onFail: (why: string | undefined) => void }) {
  const { word, meaning, as, kind } = fresh;
  // A word that comes up in passing, of a language they don't learn, is on no list.
  const learnt = !!useLearnt(lang);
  const status = useWords(lang)?.words.find((w) => w.word === word)?.status;
  const [saving, setSaving] = useState(false);
  const known = status === "known";
  const tell = async (change: WordsChange) => {
    setSaving(true);
    await changeWords(lang, change).catch((e) => toast("Couldn’t save that. " + failure(e), { tone: "error" }));
    setSaving(false);
  };
  return (
    <li className="flex items-center gap-2.5 py-0.5">
      {!sound ? null : canSay(fresh) ? (
        <ListenButton
          phrase={{ lang, text: spoken(fresh) }}
          label={"Hear " + spoken(fresh)}
          onFail={onFail}
          className="relative size-[30px] flex-none border-0 bg-secondary p-0 hover:not-disabled:bg-accent pointer-coarse:size-9 pointer-coarse:after:absolute pointer-coarse:after:-inset-1 [&_svg]:size-[15px]"
        />
      ) : (
        <span className="w-[30px] flex-none pointer-coarse:w-9" />
      )}
      <div className="min-w-0 flex-1 text-[14px] leading-[1.45] text-pretty wrap-anywhere text-muted-foreground">
        <b lang={kind === "grammar" ? undefined : lang} dir={dirOf(lang)} className="mr-2 text-[17px] font-[650] text-foreground">
          {word}
        </b>
        {meaning}
        {as && (
          <span className="ml-2 text-[13px] text-faint">
            here <span lang={lang}>{as}</span>
          </span>
        )}
      </div>
      {learnt && kind !== "name" && (
        <div className="flex flex-none items-center gap-1 text-[13px] leading-normal text-muted-foreground">
          <span role="status">
            {known && (
              <span className="flex items-center gap-1.5">
                <Check aria-hidden="true" className="size-[15px] text-ok" />
                <span className="@max-[460px]/card:sr-only">You know this</span>
              </span>
            )}
          </span>
          <Button type="button" variant="ghost" className="-mr-2 h-8 px-2 text-[13px] font-[550] text-muted-foreground pointer-coarse:h-10" disabled={saving} onClick={() => void tell(known ? { unknown: word } : { known: word })}>
            {known ? "Undo" : "I know this"}
          </Button>
        </div>
      )}
    </li>
  );
}

/** Once the card is answered: which words came with it, to look up again. */
export function NewBefore({ lang, words }: { lang: string; words: Fresh[] }) {
  const root = useRef<HTMLDivElement>(null);
  const { onClick, onKeyDown, shown } = usePhrases(root);
  return (
    <>
      <div ref={root} onClick={onClick} onKeyDown={onKeyDown} className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t pt-2.5 text-[13.5px] leading-[1.5] text-muted-foreground">
        <span className="font-semibold text-brand-ink">New</span>
        {words.map((word) => (
          <span key={word.word} className="min-w-0 wrap-anywhere">
            {canSay(word) ? (
              <span className="fa-say font-semibold text-foreground" data-say="" role="button" tabIndex={0} aria-haspopup="dialog" lang={lang} dir={dirOf(lang)} title={word.meaning}>
                {spoken(word)}
              </span>
            ) : (
              <b className="font-semibold text-foreground">{word.word}</b>
            )}{" "}
            {word.meaning}
          </span>
        ))}
      </div>
      {shown}
    </>
  );
}
