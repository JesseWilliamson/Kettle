"use client";

// Every word of the list as a cloud for each word class. Two things about a word
// show: its size is how long it will last, its ink how likely it is there now.
// There are no lines between words: most of them have nothing to do with each other.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Plus, Search, X } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { chance, DAY, LASTING_DAYS, type Known, type Memory } from "@/lib/engine/memory";
import { pack } from "@/lib/engine/pack";
import { bare, wordId } from "@/lib/engine/text";
import { accentNow, useServer } from "@/lib/settings";
import { addWords, putWords, removeWord, useStore } from "@/lib/store";
import { NewWord, TYPE_NAMES, TYPES, type Word, type WordType } from "@/lib/types";
import { colourOf, Head, Hear, Problem } from "./bits";
import { useToday } from "./hooks";
import { SayIt } from "./say";

type By = "type" | "theme";
type Which = "all" | "met" | "unmet";

/** 14 px before it is met, up to 38 once it lasts for half a year. */
const sizeOf = (k: Known) => (k.stage === "unmet" ? 14 : Math.round(16 + 22 * Math.min(1, Math.log1p(k.recognise!.lasts) / Math.log1p(180))));
const inkOf = (k: Known, now: number) => (k.stage === "unmet" ? 0 : chance(k.recognise!, now));

export function Words() {
  const { words, of, now, lang } = useToday();
  const [by, setBy] = useState<By>("type");
  const [which, setWhich] = useState<Which>("all");
  const [find, setFind] = useState("");
  const [open, setOpen] = useState<string>();
  const [adding, setAdding] = useState(false);
  const shown = words.filter((w) => (which === "all" || (which === "met") === (of(w).stage !== "unmet")) && (!find || bare(w.text).includes(bare(find)) || w.meaning.toLowerCase().includes(find.trim().toLowerCase())));
  const groups = useMemo(() => {
    const all = new Map<string, Word[]>();
    for (const w of shown) all.get(w[by])?.push(w) ?? all.set(w[by], [w]);
    return [...all].sort(([a, x], [b, y]) => (by === "type" ? TYPES.indexOf(a as WordType) - TYPES.indexOf(b as WordType) : y.length - x.length || a.localeCompare(b)));
  }, [words, by, which, find]); // eslint-disable-line
  return (
    <>
      <Head title="Your words">The larger a word, the longer it will last. The darker, the likelier you’d remember it now. Outlined ones you haven’t met.</Head>
      <div className="mb-10 flex flex-wrap items-center gap-x-6 gap-y-3">
        <Choice name="Group by" value={by} onChange={setBy} options={[["type", "Kind"], ["theme", "Theme"]]} />
        <Choice name="Show" value={which} onChange={setWhich} options={[["all", "All"], ["met", "Met"], ["unmet", "Ahead"]]} />
        <label className="relative min-w-[180px] flex-1">
          <span className="sr-only">Find a word</span>
          <Search size={17} aria-hidden className="absolute top-1/2 left-3.5 -translate-y-1/2 text-faint" />
          <input type="search" className="field min-h-11 pl-10" placeholder="Find a word" value={find} onChange={(e) => setFind(e.target.value)} />
        </label>
        <button type="button" className="btn" onClick={() => setAdding(true)}>
          <Plus size={17} aria-hidden /> Add
        </button>
      </div>
      {groups.length ? (
        <div className="flex flex-wrap items-start gap-x-14 gap-y-12">
          {groups.map(([name, list]) => (
            <Cloud key={name} name={by === "type" ? TYPE_NAMES[name as WordType] : name} words={list} of={of} now={now} onOpen={setOpen} />
          ))}
        </div>
      ) : (
        <p className="text-soft">{find ? `No word matches “${find}”.` : which === "met" ? "You haven’t met any words yet. Cards and conversation bring them." : "You’ve met every word here. Add more to go on."}</p>
      )}
      {open && <WordSheet id={open} now={now} onClose={() => setOpen(undefined)} />}
      {adding && <AddSheet lang={lang} words={words} onClose={() => setAdding(false)} />}
    </>
  );
}

function Choice<T extends string>({ name, value, options, onChange }: { name: string; value: T; options: [T, string][]; onChange: (value: T) => void }) {
  return (
    <div role="group" aria-label={name} className="flex overflow-hidden rounded-full border">
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)} className={`min-h-11 px-4 ${id === value ? "bg-ink text-paper" : "text-soft hover:bg-wash"}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

const noLayout = typeof window === "undefined" ? useEffect : useLayoutEffect;
function Cloud({ name, words, of, now, onOpen }: { name: string; words: Word[]; of: (w: Word) => Known; now: number; onOpen: (id: string) => void }) {
  const box = useRef<HTMLUListElement>(null);
  const [laid, setLaid] = useState<ReturnType<typeof pack>>();
  const sizes = words.map((w) => w.id + sizeOf(of(w))).join(" ");
  noLayout(() => {
    let over = false;
    const lay = () => {
      if (over || !box.current) return;
      const room = box.current.closest("main")!.clientWidth;
      setLaid(pack([...box.current.querySelectorAll("button")].map((b) => ({ w: b.offsetWidth, h: b.offsetHeight })), room));
    };
    lay();
    // The words are wider or narrower once their font is here.
    void document.fonts.ready.then(lay);
    addEventListener("resize", lay);
    return () => {
      over = true;
      removeEventListener("resize", lay);
    };
  }, [sizes]);
  const met = words.filter((w) => of(w).stage !== "unmet").length;
  return (
    <section>
      <h2 className="flex items-baseline gap-2 border-t pt-2 text-[15px] font-medium tracking-normal first-letter:uppercase">
        {name}{" "}
        <span className="label font-normal">
          {met} of {words.length}
        </span>
      </h2>
      <ul ref={box} className="relative mt-3" style={{ width: laid?.w ?? "100%", height: laid?.h }}>
        {words.map((w, i) => {
          const k = of(w);
          const ink = inkOf(k, now);
          return (
            <li key={w.id} className="absolute" style={{ left: laid?.at[i]?.x ?? 0, top: laid?.at[i]?.y ?? 0, visibility: laid ? undefined : "hidden" }}>
              <button
                type="button"
                lang={w.lang}
                title={w.meaning}
                onClick={() => onOpen(w.id)}
                className={`block rounded-[4px] px-1 leading-[1.3] whitespace-nowrap hover:underline ${k.stage === "unmet" ? "border border-dashed text-faint" : "border border-transparent"}`}
                style={{ fontSize: sizeOf(k), fontWeight: k.stage === "lasting" ? 500 : 400, ...(ink && { color: `color-mix(in srgb, ${colourOf(w.type)} ${Math.round(45 + 55 * Math.max(0, (ink - 0.5) * 2))}%, var(--faint))` }) }}
              >
                {w.text}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
      className="m-auto max-h-[88dvh] w-[min(540px,calc(100vw-24px))] rounded-[10px] border bg-paper p-0 backdrop:bg-black/40"
    >
      <div className="relative p-6 sm:p-8">
        <button type="button" aria-label="Close" className="btn btn-round absolute top-4 right-4 border-transparent" onClick={() => ref.current?.close()}>
          <X size={20} aria-hidden />
        </button>
        {children}
      </div>
    </dialog>
  );
}

const when = (m: Memory, now: number) => {
  const days = Math.ceil((m.due - now) / DAY);
  return m.due <= now ? "due now" : days <= 1 ? "due tomorrow" : days < 60 ? `due in ${days} days` : `due in ${Math.round(days / 30)} months`;
};
function WordSheet({ id, now, onClose }: { id: string; now: number; onClose: () => void }) {
  const word = useStore((s) => s.words.get(id));
  const { of } = useToday();
  const [editing, setEditing] = useState(false);
  const [sure, setSure] = useState(false);
  if (!word) return null;
  const k = of(word);
  const memories: [string, string, Memory | undefined][] = [
    ["You know it when you see it", "recognise", k.recognise],
    ["You find it when you need it", "recall", k.recall],
  ];
  return (
    <Sheet title={word.text} onClose={onClose}>
      <p className="label" style={{ color: colourOf(word.type) }}>
        {TYPE_NAMES[word.type].replace(/s$/, "")}, {word.theme}
      </p>
      <p lang={word.lang} className="mt-2 pr-10 text-[44px] leading-tight font-extralight tracking-[-0.03em]">
        {word.text}
      </p>
      {editing ? (
        <EditWord word={word} onDone={() => setEditing(false)} />
      ) : (
        <>
          <p className="mt-1 text-[19px]">{word.meaning}</p>
          {word.example && (
            <p className="mt-4 border-l pl-4 font-light">
              {word.example}
              {word.exampleMeaning && <span className="block text-[14px] font-normal text-soft">‘{word.exampleMeaning}’</span>}
            </p>
          )}
          <dl className="mt-6 border-t">
            {memories.map(([name, key, m]) => (
              <div key={key} className="flex items-baseline justify-between gap-4 border-b py-3">
                <dt>{name}</dt>
                <dd className="text-right font-mono text-[13px]">
                  {!m ? "not tried" : m.grade === 1 && m.last === m.due ? "to learn" : `${Math.round(chance(m, now) * 100)} % now, ${when(m, now)}`}
                </dd>
              </div>
            ))}
          </dl>
          {k.stage === "lasting" && <p className="mt-3 text-[14px] text-soft">It holds for {LASTING_DAYS} days or more.</p>}
          <div className="mt-6 flex flex-wrap gap-3">
            <Hear text={word.text} />
            <SayIt text={word.text} />
          </div>
          <div className="mt-6 flex flex-wrap gap-5 text-[14px]">
            <button type="button" className="link min-h-9" onClick={() => setEditing(true)}>
              Correct it
            </button>
            <button type="button" className={`link min-h-9 ${sure ? "text-red" : ""}`} onClick={() => (sure ? void removeWord(word.id) : setSure(true))} onBlur={() => setSure(false)}>
              {sure ? "Remove it from the list?" : "Remove"}
            </button>
          </div>
        </>
      )}
    </Sheet>
  );
}
function EditWord({ word, onDone }: { word: Word; onDone: () => void }) {
  const [meaning, setMeaning] = useState(word.meaning);
  const [type, setType] = useState(word.type);
  return (
    <form
      className="mt-4 grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (meaning.trim()) void putWords([{ ...word, meaning: meaning.trim(), type }]).then(onDone);
      }}
    >
      <label>
        Meaning
        <input className="field mt-1" value={meaning} maxLength={120} onChange={(e) => setMeaning(e.target.value)} />
      </label>
      <KindField value={type} onChange={setType} />
      <div className="flex gap-3">
        <button type="submit" className="btn btn-main">
          Save
        </button>
        <button type="button" className="btn" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}
const KindField = ({ value, onChange }: { value: WordType; onChange: (type: WordType) => void }) => (
  <label>
    Kind
    <select className="field mt-1" value={value} onChange={(e) => onChange(e.target.value as WordType)}>
      {TYPES.map((t) => (
        <option key={t} value={t}>
          {TYPE_NAMES[t].replace(/s$/, "")}
        </option>
      ))}
    </select>
  </label>
);

function AddSheet({ lang, words, onClose }: { lang: string; words: Word[]; onClose: () => void }) {
  const claude = useServer((s) => s.claude);
  const [text, setText] = useState("");
  const [meaning, setMeaning] = useState("");
  const [type, setType] = useState<WordType>("noun");
  const [about, setAbout] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [trouble, setTrouble] = useState("");
  async function own(e: React.FormEvent) {
    e.preventDefault();
    const word = NewWord.safeParse({ text: text.normalize("NFC"), meaning, type, theme: "my own" }).data;
    if (!word) return;
    if (words.some((w) => w.id === wordId(lang, word.text))) return setNote(`“${word.text}” is in your list already.`);
    await addWords(lang, [word], "own");
    setNote(`Added “${word.text}”.`);
    setText("");
    setMeaning("");
  }
  async function more(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setTrouble("");
    setNote("");
    try {
      const { words: found } = await api.deck({ lang, accent: accentNow(lang), have: words.map((w) => w.text).slice(-1500), about: about.trim() });
      await addWords(lang, found, "deck");
      setNote(found.length ? `Added ${found.length}: ${found.map((w) => w.text).join(", ")}. Claude wrote them and nobody has checked them.` : "You have all of those already.");
    } catch (e) {
      setTrouble(e instanceof ApiError ? e.message : "That didn’t work. Try again.");
    }
    setBusy(false);
  }
  return (
    <Sheet title="Add words" onClose={onClose}>
      <h2 className="text-[26px]">Add words</h2>
      <form className="mt-5 grid gap-4" onSubmit={own}>
        <label>
          Word
          <input className="field mt-1" lang={lang} value={text} maxLength={60} onChange={(e) => setText(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} />
        </label>
        <label>
          Meaning
          <input className="field mt-1" value={meaning} maxLength={120} onChange={(e) => setMeaning(e.target.value)} autoComplete="off" />
        </label>
        <KindField value={type} onChange={setType} />
        <button type="submit" className="btn btn-main justify-self-start" disabled={!text.trim() || !meaning.trim()}>
          Add the word
        </button>
      </form>
      <form className="mt-8 border-t pt-6" onSubmit={more}>
        <label>
          Or let Claude choose, about
          <input className="field mt-1" value={about} maxLength={120} placeholder="anything, or say what: cooking, the body, travel" onChange={(e) => setAbout(e.target.value)} />
        </label>
        <button type="submit" className="btn mt-4" disabled={busy || (!!claude && claude !== "ready")}>
          {busy ? "Choosing words…" : "Choose words"}
        </button>
        {claude && claude !== "ready" && <p className="mt-2 text-[14px] text-soft">Claude isn’t available on this computer. Settings says why.</p>}
      </form>
      <div role="status" className="mt-4">
        {note && <p>{note}</p>}
      </div>
      {trouble && <Problem>{trouble}</Problem>}
    </Sheet>
  );
}
