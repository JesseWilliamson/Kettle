"use client";

// Sentences set as linguists set them: numbered, each word over its gloss. A
// gloss shows at once only for a new word. For any other word the first tap says
// it, so that there is a moment to remember it, and the second shows what it means.
import { useState } from "react";
import { wordId } from "@/lib/engine/text";
import { playPhrase } from "@/lib/speech/player";
import { useSettings } from "@/lib/settings";
import { known, log, shownToday } from "@/lib/store";
import type { Line, Token } from "@/lib/types";
import { sentence } from "@/lib/talk";
import { Hear } from "./bits";

/** Having to look a word up shows that it wasn't recognised. Once a day is enough. */
function lookedUp(lang: string, token: Token, from: "talk" | "read") {
  const id = wordId(lang, token.base);
  if (token.name || known(id).stage === "unmet" || shownToday(id, (r) => r.skill === "recognise" && r.grade === 1)) return;
  void log([{ word: id, skill: "recognise", grade: 1, from }]);
}

export function Lines({ lines, isNew, from, first = 1 }: { lines: Line[]; isNew: (base: string) => boolean; from: "talk" | "read"; first?: number }) {
  return (
    <ol className="grid gap-5">
      {lines.map((line, i) => (
        <GlossLine key={i} line={line} number={first + i} isNew={isNew} from={from} />
      ))}
    </ol>
  );
}

function GlossLine({ line, number, isNew, from }: { line: Line; number: number; isNew: (base: string) => boolean; from: "talk" | "read" }) {
  const lang = useSettings((s) => s.lang);
  const [taps, setTaps] = useState<Record<number, number>>({});
  const [whole, setWhole] = useState(false);
  const joined = sentence(["a", ...line.words.slice(0, 2).map((w) => w.t)]) !== "a" + line.words.slice(0, 2).map((w) => w.t).join("");
  const tap = (token: Token, i: number) => {
    const n = (taps[i] ?? 0) + 1;
    setTaps({ ...taps, [i]: n });
    if (n === 1) void playPhrase({ lang, text: token.t.replace(/^\p{P}+|\p{P}+$/gu, "") }).catch(() => {});
    if (n === 2) lookedUp(lang, token, from);
  };
  const text = sentence(line.words.map((w) => w.t));
  return (
    <li className="grid grid-cols-[34px_1fr] gap-x-2">
      <span aria-hidden className="label pt-[9px]">
        ({number})
      </span>
      <div className="min-w-0">
        <p lang={lang} className={`flex flex-wrap items-start gap-y-2 ${joined ? "gap-x-2" : ""}`}>
          {line.words.map((w, i) => {
            const fresh = !w.name && isNew(w.base);
            const shown = fresh || (taps[i] ?? 0) > 1;
            return (
              <button
                key={i}
                type="button"
                disabled={w.name}
                aria-label={shown ? `${w.t}: ${w.gloss}` : w.name ? w.t : `${w.t}. ${taps[i] ? "Show what it means" : "Hear it"}`}
                onClick={() => tap(w, i)}
                className="group flex min-h-11 flex-col items-start rounded-[4px] text-left disabled:cursor-text"
              >
                <span className={`text-[23px] leading-[1.35] font-light ${fresh ? "text-red" : "group-hover:not-group-disabled:text-red"}`}>{w.t}</span>
                <span className="label leading-tight" lang="en">
                  {shown ? w.gloss : taps[i] ? "?" : "\u00a0"}
                </span>
              </button>
            );
          })}
        </p>
        <div className="flex flex-wrap items-center gap-x-1 text-[14px] text-soft">
          <Hear text={text} small className="-ml-2.5" />
          {whole ? (
            <p>‘{line.meaning}’</p>
          ) : (
            <button type="button" className="link min-h-9" onClick={() => setWhole(true)}>
              Translate
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
