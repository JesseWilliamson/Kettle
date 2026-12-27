"use client";

import { useState } from "react";
import { hasDeck } from "@/lib/decks";
import { api, ApiError } from "@/lib/api";
import { hasTones, languageName, languages } from "@/lib/speech/languages";
import { begin, useStore, wordsOf } from "@/lib/store";
import { askServer, useServer } from "@/lib/settings";
import { NoClaude, Problem } from "./bits";

/** Chooses the language to learn. Also in the settings, for another one. */
export function Start() {
  const words = useStore((s) => s.words);
  const claude = useServer((s) => s.claude);
  const [making, setMaking] = useState("");
  const [trouble, setTrouble] = useState<{ lang: string; text: string }>();
  async function choose(lang: string) {
    if (making) return;
    setTrouble(undefined);
    setMaking(lang);
    try {
      if (hasDeck(lang) || wordsOf(words, lang).length) await begin(lang);
      else await begin(lang, (await api.deck({ lang, have: [], about: "" })).words);
      void askServer(lang);
    } catch (e) {
      setTrouble({ lang, text: e instanceof ApiError ? e.message : "That didn’t work. Try again." });
    }
    setMaking("");
  }
  const [first, ...others] = languages;
  return (
    <div className="max-w-[760px]">
      <h1 className="text-[42px] sm:text-[64px]">Learn a language from the words you know</h1>
      <p className="mt-6 max-w-[58ch] text-[17px] text-soft">Meet a few words a day, remember them on cards just before you’d forget them, and use them in conversation with Claude, who keeps to the words you’ve met.</p>
      <button type="button" className="btn btn-main mt-9 min-h-[52px] px-7" disabled={!!making} onClick={() => choose(first)}>
        Start {languageName(first)}
      </button>
      <h2 className="mt-16 text-[24px]">Another language</h2>
      <p className="mt-2 max-w-[58ch] text-soft">Claude writes the first 40 words, which takes about a minute. Nobody has checked them, so correct or remove what looks wrong.</p>
      {claude && claude !== "ready" && (
        <div className="mt-5">
          <NoClaude />
        </div>
      )}
      {trouble && (
        <div className="mt-5">
          <Problem onAgain={() => choose(trouble.lang)}>{trouble.text}</Problem>
        </div>
      )}
      <ul className="mt-5 grid grid-cols-2 border-t sm:grid-cols-3">
        {others.map((lang) => (
          <li key={lang} className="border-b">
            <button type="button" className="min-h-12 w-full py-2 text-left hover:text-red disabled:opacity-45 disabled:hover:text-ink" disabled={(!!making && making !== lang) || (claude !== "ready" && !wordsOf(words, lang).length)} onClick={() => choose(lang)}>
              {making === lang ? <span role="status">Writing the words…</span> : languageName(lang)}
              {hasTones(lang) && making !== lang && <span className="label ml-2">tones</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
