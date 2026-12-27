"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { db, tellOthers, type Told } from "@/lib/db";
import { keyOf } from "@/lib/engine/text";
import { accentNow, useServer, useSettings } from "@/lib/settings";
import { addWords, known, log } from "@/lib/store";
import { plain, toWeave } from "@/lib/talk";
import { Head, NoClaude, Problem } from "./bits";
import { Lines } from "./gloss";
import { useStrand, useToday } from "./hooks";

/** A story brings in this many at most, each said three times or more. */
const NEW = 2;
/** With fewer words there is nothing to tell. */
export const READ_FROM = 20;

export function Read() {
  const lang = useSettings((s) => s.lang);
  const claude = useServer((s) => s.claude);
  const { words, of, fresh } = useToday();
  const [told, setTold] = useState<Told | null>();
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState("");
  useStrand("input", !!told && !busy);
  useEffect(() => {
    let mine = true;
    void db().then((d) => d.get("stories", lang)).then((s) => mine && setTold(s ?? null), () => mine && setTold(null));
    return () => void (mine = false);
  }, [lang]);
  const met = words.filter((w) => of(w).stage !== "unmet");
  async function write() {
    if (busy) return;
    setBusy(true);
    setTrouble("");
    try {
      const { coverage, ...story } = await api.story({ lang, accent: accentNow(lang), met: met.map((w) => w.text).slice(-1500), weave: toWeave(words, of, Date.now()), topic: topic.trim(), fresh: fresh.slice(0, NEW).map(plain) });
      const added = await addWords(lang, story.added, "deck");
      await log(added.filter((w) => known(w.id).stage === "unmet").map((w) => ({ word: w.id, skill: "recognise", grade: 1, from: "met" })));
      const next: Told = { ...story, coverage, lang, at: Date.now() };
      await (await db()).put("stories", next);
      tellOthers();
      setTold(next);
      scrollTo({ top: 0 });
    } catch (e) {
      setTrouble(e instanceof ApiError ? e.message : "Something went wrong. Try again.");
    }
    setBusy(false);
  }
  if (told === undefined) return null;
  const isNew = new Set([...(told?.added.map((w) => w.text) ?? []), ...(told?.coverage.unmet ?? [])].map((w) => keyOf(lang, w)));
  return (
    <div className="max-w-[720px]">
      {told ? (
        <>
          <h1 lang={lang} className="text-[34px] sm:text-[46px]">
            {told.title}
          </h1>
          <p className="mt-3 mb-10 text-soft">Tap a word to hear it, and again for what it means. New ones are in red.</p>
          <Lines key={told.at} lines={told.lines} from="read" isNew={(base) => isNew.has(keyOf(lang, base))} />
          <p className="label mt-8">
            {told.coverage.words} words, {Math.round((told.coverage.met / Math.max(1, told.coverage.words)) * 100)} % met before
          </p>
        </>
      ) : (
        <Head title="Read something you can read">Claude writes a short story from the words you’ve met{fresh.length > 0 && met.length >= READ_FROM ? `, with ${Math.min(NEW, fresh.length)} new, each coming up again and again` : ""}.</Head>
      )}
      <form className={told ? "mt-12 border-t pt-7" : ""} onSubmit={(e) => (e.preventDefault(), void write())}>
        <NoClaude />
        {met.length < READ_FROM ? (
          <p>
            Stories begin at {READ_FROM} words. You’ve met {met.length}.
          </p>
        ) : (
          <>
            <label>
              {told ? "Another story, about" : "About"} <span className="text-faint">(optional)</span>
              <input className="field mt-2" value={topic} maxLength={200} onChange={(e) => setTopic(e.target.value)} placeholder="a lost cat, a rainy day in Hanoi…" />
            </label>
            <button type="submit" className="btn btn-main mt-5" disabled={busy || (!!claude && claude !== "ready")}>
              {busy ? "Writing…" : told ? "Write another" : "Write a story"}
            </button>
          </>
        )}
        {trouble && (
          <div className="mt-5">
            <Problem onAgain={() => void write()}>{trouble}</Problem>
          </div>
        )}
      </form>
    </div>
  );
}
