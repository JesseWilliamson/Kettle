import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "cn";
import { Spinner } from "@/components/spinner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { failure } from "@/lib/api";
import { MOST_ADDED } from "@/lib/schema/words";
import { type Line, readLines } from "@/lib/speech/word-lines";
import { changeWords, countOf, wordsOf } from "@/lib/speech/words";
import { Problem } from "./panel";

/** Words they know already, one a line. What can't be read stays in the box, to be put right.
    `first`: there are none yet, and so nothing else to do here. */
export function AddWords({ lang, first, onAdd, onClose }: { lang: string; first: boolean; onAdd: () => void; onClose: () => void }) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ added: number; there: number; unread: number }>();
  const [error, setError] = useState("");
  const { words, unread } = useMemo(() => readLines(text), [text]);
  useEffect(() => {
    if (!first) box.current?.focus();
  }, []);
  async function add() {
    if (busy) return;
    if (!text.trim()) return box.current?.focus();
    onAdd();
    setBusy(true);
    setError("");
    setDone(undefined);
    let [left, added]: [Line[], number] = [words, 0];
    try {
      while (left.length) {
        const before = wordsOf(lang).length;
        const { words: now } = await changeWords(lang, { add: left.slice(0, MOST_ADDED) });
        added += Math.max(0, now.length - before);
        left = left.slice(MOST_ADDED);
      }
      setText(unread.join("\n"));
      setDone({ added, there: words.length - added, unread: unread.length });
    } catch (e) {
      // Those that are in needn't go again.
      setText([...left.map(({ word, meaning }) => word + (meaning ? " = " + meaning : "")), ...unread].join("\n"));
      setError(failure(e, "Couldn’t add the words."));
    }
    setBusy(false);
    box.current?.focus();
  }
  return (
    <form
      className="border-b p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <label htmlFor={id} className={cn("px-0.5 text-sm font-[550]", !first && "sr-only")}>
        Add words you know
      </label>
      <p id={id + "-about"} className="mt-0.5 px-0.5 text-[13px] text-pretty text-muted-foreground">
        One a line, with what it means if you like. Lessons build on them, and don’t introduce them again.
      </p>
      <Textarea
        ref={box}
        id={id}
        aria-describedby={id + "-about"}
        placeholder={lang === "vi" ? "cà phê = coffee\nphở" : "word = what it means"}
        rows={4}
        className="mt-2 field-sizing-content max-h-[40dvh] min-h-[104px] text-[15px] leading-[1.6] pointer-coarse:text-base"
        autoCorrect="off"
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
        value={text}
        readOnly={busy}
        onChange={(e) => {
          setText(e.target.value);
          setDone(undefined);
          setError("");
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
          e.preventDefault();
          void add();
        }}
      />
      <p className="mt-2 px-0.5 text-[13px] text-pretty text-muted-foreground empty:hidden" role="status">
        {done && (
          <>
            {done.added > 0 && <b className="font-[550] text-foreground">{countOf(done.added)} added. </b>}
            {done.there > 0 && `${countOf(done.there)} ${done.there === 1 ? "was" : "were"} on your list, and ${done.there === 1 ? "counts" : "count"} as known now. `}
            {done.unread > 0 && (done.unread === 1 ? "One line couldn’t be read. It’s still here." : `${done.unread} lines couldn’t be read. They’re still here.`)}
          </>
        )}
      </p>
      {error && <Problem>{error}</Problem>}
      <div className="mt-3 flex items-center justify-end gap-2">
        {!first && (
          <Button type="button" variant="ghost" className="pointer-coarse:h-11" onClick={onClose}>
            {done ? "Done" : "Cancel"}
          </Button>
        )}
        <Button type="submit" className="pointer-coarse:h-11" aria-disabled={busy || !words.length || undefined}>
          {busy && <Spinner />} {words.length ? "Add " + countOf(words.length) : "Add"}
        </Button>
      </div>
    </form>
  );
}
