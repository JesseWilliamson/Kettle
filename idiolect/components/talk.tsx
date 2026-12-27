"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { db, tellOthers, type Chat } from "@/lib/db";
import { keyOf, wordId } from "@/lib/engine/text";
import { evidence, FLUENT_FROM, requestFor } from "@/lib/talk";
import { accentNow, useServer, useSettings } from "@/lib/settings";
import { languageName } from "@/lib/speech/languages";
import { addWords, known, log, shownToday, useStore } from "@/lib/store";
import type { Coverage, Mode, Turn } from "@/lib/types";
import { Head, NoClaude, Problem } from "./bits";
import { Lines } from "./gloss";
import { useStrand, useToday } from "./hooks";
import { SayIt } from "./say";

const ROUND_S = 180;

export function Talk() {
  const lang = useSettings((s) => s.lang);
  const [chat, setChat] = useState<Chat | null>();
  useEffect(() => {
    let mine = true;
    void db().then((d) => d.get("chats", lang)).then((c) => mine && setChat(c ?? null), () => mine && setChat(null));
    return () => void (mine = false);
  }, [lang]);
  if (chat === undefined) return null;
  const keep = async (next: Chat | null) => {
    setChat(next);
    const d = await db();
    await (next ? d.put("chats", next) : d.delete("chats", lang));
    tellOthers();
  };
  return chat ? <Conversation key={chat.began} chat={chat} onChange={keep} /> : <Begin onBegin={(mode, topic) => keep({ lang, mode, topic, began: Date.now(), turns: [] })} />;
}

function Begin({ onBegin }: { onBegin: (mode: Mode, topic: string) => void }) {
  const { words, of, fresh, lang } = useToday();
  const claude = useServer((s) => s.claude);
  const firm = words.filter((w) => ["known", "lasting"].includes(of(w).stage)).length;
  const [mode, setMode] = useState<Mode>(() => (new URLSearchParams(location.search).get("mode") === "fluency" && firm >= FLUENT_FROM ? "fluency" : "learn"));
  const [topic, setTopic] = useState("");
  const modes: { id: Mode; name: string; what: string; off?: string }[] = [
    { id: "learn", name: "Conversation", what: fresh.length ? `Talk with the words you’ve met. Up to ${fresh.length} new ${fresh.length === 1 ? "one comes" : "ones come"} in, each once the last has settled.` : "Talk with the words you’ve met. Today’s new ones are done." },
    { id: "fluency", name: "Fluency round", what: "Three minutes, only words you know, no corrections. For speed.", ...(firm < FLUENT_FROM && { off: `Opens at ${FLUENT_FROM} known words. You have ${firm}.` }) },
  ];
  return (
    <form onSubmit={(e) => (e.preventDefault(), onBegin(mode, topic.trim()))} className="max-w-[640px]">
      <Head title="Talk with the words you have">Claude speaks {languageName(lang)} and keeps to words you’ve met. When you’re stuck, write that part in English, or ask how to say it.</Head>
      <NoClaude />
      <fieldset className="border-t">
        <legend className="sr-only">What kind</legend>
        {modes.map((m) => (
          <label key={m.id} className={`flex gap-4 border-b py-5 ${m.off ? "text-faint" : "cursor-pointer"}`}>
            <input type="radio" name="mode" className="mt-1 size-5 flex-none accent-[var(--ink)]" checked={mode === m.id} disabled={!!m.off} onChange={() => setMode(m.id)} />
            <span>
              <span className="block text-[18px]">{m.name}</span>
              <span className={m.off ? "" : "text-soft"}>{m.off ?? m.what}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <label className="mt-7 block">
        About <span className="text-faint">(optional)</span>
        <input className="field mt-2" value={topic} maxLength={200} onChange={(e) => setTopic(e.target.value)} placeholder="ordering food, my weekend, football…" />
      </label>
      <button type="submit" className="btn btn-main mt-7" disabled={!!claude && claude !== "ready"}>
        Begin
      </button>
    </form>
  );
}

const share = (c: Coverage) => (c.words ? Math.round((c.met / c.words) * 100) : 100);

function Conversation({ chat, onChange }: { chat: Chat; onChange: (chat: Chat | null) => Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState("");
  const [left, setLeft] = useState(ROUND_S);
  const bottom = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const stop = useRef<AbortController>(undefined);
  const day = useToday();
  const dayNow = useRef(day);
  dayNow.current = day;
  const quick = chat.mode === "fluency";
  const over = quick && left <= 0;
  useStrand(quick ? "fluency" : "output", !over);
  const last = chat.turns.at(-1);
  const waiting = !last || last.role === "learner";

  /** Asks for the next turn. The learner's own message is kept already, so it can be asked for again. */
  async function ask(now: Chat) {
    if (stop.current) return;
    const mine = (stop.current = new AbortController());
    setBusy(true);
    setTrouble("");
    try {
      const { words, of, fresh } = dayNow.current;
      const accent = accentNow(chat.lang);
      const { coverage, ...turn } = await api.talk(requestFor(now, { words, of, fresh, accent, now: Date.now() }), mine.signal);
      // What the message showed, once a day for each word.
      await log(evidence(now, turn.used, known).filter((r) => !shownToday(r.word, (s) => s.skill === "recall" && s.grade >= r.grade)));
      const added = await addWords(chat.lang, turn.added, "talk");
      const met = added.filter((w) => known(w.id).stage === "unmet");
      await log(met.map((w) => ({ word: w.id, skill: "recognise", grade: 1, from: "met" })));
      await onChange({ ...now, turns: [...now.turns, { role: "tutor", at: Date.now(), ...turn, coverage, fresh: met.map((w) => w.text) }] });
      box.current?.focus();
    } catch (e) {
      if (!mine.signal.aborted) setTrouble(e instanceof ApiError ? e.message : "Something went wrong. Try again.");
    } finally {
      stop.current = undefined;
      if (!mine.signal.aborted) setBusy(false);
    }
  }
  const asking = useRef(ask);
  asking.current = ask;
  useEffect(() => {
    // Only the first turn comes by itself, a moment later, as React mounts twice in development.
    const timer = chat.turns.length ? undefined : setTimeout(() => void asking.current(chat));
    return () => {
      clearTimeout(timer);
      stop.current?.abort();
      stop.current = undefined;
    };
    // eslint-disable-next-line
  }, []);
  useEffect(() => void bottom.current?.scrollIntoView({ block: "end" }), [chat.turns.length, busy]);
  // The time Claude takes isn't the learner's.
  useEffect(() => {
    if (!quick || busy || over || waiting) return;
    const timer = setInterval(() => setLeft((s) => s - 1), 1_000);
    return () => clearInterval(timer);
  }, [quick, busy, over, waiting]);

  async function send() {
    const said = text.trim();
    if (!said || busy || waiting) return;
    const next: Chat = { ...chat, turns: [...chat.turns, { role: "learner", text: said.slice(0, 1000), at: Date.now() }] };
    setText("");
    await onChange(next);
    if (!over) void ask(next);
  }
  const written = chat.turns.flatMap((t) => (t.role === "learner" ? t.text.split(/\s+/) : [])).length;
  let number = 1;
  return (
    <div className="mx-auto flex w-full max-w-[680px] flex-1 flex-col">
      <div className="mb-9 flex items-center justify-between gap-4 border-b pb-4">
        <h1 className="text-[22px] tracking-[-0.01em]">{chat.topic || (quick ? "Fluency round" : "Conversation")}</h1>
        <div className="flex items-center gap-5">
          {quick && (
            <p className="font-mono tabular-nums" role="timer">
              {Math.max(0, Math.floor(left / 60))}:{String(Math.max(0, left) % 60).padStart(2, "0")}
            </p>
          )}
          <button type="button" className="btn" onClick={() => void onChange(null)}>
            Finish
          </button>
        </div>
      </div>
      <ol className="grid gap-9">
        {chat.turns.map((turn, i) => {
          const first = number;
          if (turn.role === "tutor") number += turn.lines.length;
          return <li key={i}>{turn.role === "learner" ? <Mine text={turn.text} /> : <Theirs turn={turn} first={first} lang={chat.lang} latest={i >= chat.turns.length - 2} />}</li>;
        })}
      </ol>
      <div className="mt-7 min-h-7">
        {busy && (
          <p role="status" className="label animate-pulse">
            Claude is writing…
          </p>
        )}
        {trouble && <Problem onAgain={() => void ask(chat)}>{trouble}</Problem>}
        {!busy && !trouble && waiting && chat.turns.length > 0 && !over && (
          <button type="button" className="btn" onClick={() => void ask(chat)}>
            Get an answer
          </button>
        )}
        {over && (
          <p role="status">
            Time. You wrote {written} {written === 1 ? "word" : "words"}. Try the same topic again soon and see whether it’s more.
          </p>
        )}
      </div>
      {!over && (
        <form
          className="sticky bottom-20 mt-auto bg-paper pt-4 pb-3 sm:bottom-0"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <div className="relative">
            <textarea
              ref={box}
              rows={2}
              lang={chat.lang}
              className="field resize-none pr-16 text-[17px]"
              aria-label="Your answer"
              placeholder={last?.role === "tutor" && last.goal ? last.goal : ""}
              value={text}
              maxLength={1000}
              spellCheck={false}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                void send();
              }}
            />
            <button type="submit" aria-label="Send" disabled={busy || waiting || !text.trim()} className="btn btn-main btn-round absolute top-1/2 right-3 -translate-y-1/2">
              <ArrowUp size={19} aria-hidden />
            </button>
          </div>
        </form>
      )}
      <div ref={bottom} className="scroll-mb-40" />
    </div>
  );
}

const Mine = ({ text }: { text: string }) => (
  <div className="flex flex-col items-end gap-3 pl-12">
    <p className="rounded-[10px] bg-wash px-4 py-2.5 text-[17px] whitespace-pre-wrap">{text}</p>
  </div>
);

function Theirs({ turn, first, lang, latest }: { turn: Extract<Turn, { role: "tutor" }>; first: number; lang: string; latest: boolean }) {
  const [better, setBetter] = useState(false);
  const words = useStore((s) => s.words);
  const fresh = new Set([...turn.fresh, ...turn.coverage.unmet].map((w) => keyOf(lang, w)));
  const met = turn.fresh.flatMap((w) => words.get(wordId(lang, w)) ?? []);
  return (
    <div className="grid gap-5">
      {turn.slip && (
        <div className="border-l-2 border-red pl-4">
          <p>
            <span className="text-soft">“{turn.slip.said}”</span> {turn.slip.hint}
          </p>
          {better || !latest ? (
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <p lang={lang} className="text-[19px] font-light">
                {turn.slip.better}
              </p>
              <SayIt text={turn.slip.better} />
            </div>
          ) : (
            <button type="button" className="link mt-1 min-h-9 text-[14px]" onClick={() => setBetter(true)}>
              Show it put right
            </button>
          )}
        </div>
      )}
      {turn.aside && <p className="max-w-[60ch] text-soft">{turn.aside}</p>}
      <Lines lines={turn.lines} first={first} from="talk" isNew={(base) => fresh.has(keyOf(lang, base))} />
      {met.length > 0 && <p className="label">New: {met.map((w) => `${w.text}, ${w.meaning}`).join(" · ")} (now in your cards)</p>}
      <p className="label">
        {turn.coverage.words} {turn.coverage.words === 1 ? "word" : "words"}, {share(turn.coverage)} % met before
      </p>
    </div>
  );
}
