import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";
import { Check, Ellipsis, Plus, Search, X } from "lucide-react";
import { cn } from "cn";
import { Confirm } from "@/components/confirm";
import { Card } from "@/components/page";
import { dirOf, ListenButton } from "@/components/speech/parts";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { failure } from "@/lib/api";
import type { WordList, WordsChange, WordView } from "@/lib/schema/words";
import { languageName } from "@/lib/speech/languages";
import { useSpeaks } from "@/lib/speech/player";
import { finds } from "@/lib/speech/word-lines";
import { spokenOf } from "@/lib/speech/text";
import { changeWords, countOf } from "@/lib/speech/words";
import { AddWords } from "./add-words";

/** Rows shown before "Show more". */
const PART = 100;
/** What the focus goes to once the button it was on is gone. */
const soon = (el: () => HTMLElement | null | undefined) => setTimeout(() => el()?.focus(), 50);

/** The words somebody has met of a language: to look up, to hear and to put right. */
export function WordListPanel({ list: { lang, words } }: { list: WordList }) {
  const name = languageName(lang);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PART);
  const [adding, setAdding] = useState(false);
  const [clearing, setClearing] = useState(false);
  /** The row that the Tab key leads to. */
  const [stop, setStop] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const rows = useRef<HTMLUListElement>(null);
  const panel = useRef<HTMLElement>(null);
  const wanted = useDeferredValue(search.trim());
  const found = useMemo(() => {
    const hit = finds(wanted);
    return wanted ? words.filter((w) => hit(w.word, w.meaning, ...(w.forms ?? []))) : words;
  }, [words, wanted]);
  useEffect(() => (setLimit(PART), setStop(0)), [wanted]);
  const shown = found.slice(0, limit);
  const rest = found.length - shown.length;
  const change = (change: WordsChange) =>
    changeWords(lang, change).then(
      () => true,
      (e) => (toast("Couldn’t save that. " + failure(e), { tone: "error" }), false),
    );
  async function drop(word: string, at: number) {
    if (!(await change({ drop: word }))) return;
    toast(`“${word}” deleted. It counts as new when it comes up again.`);
    soon(() => rows.current?.children[Math.min(at, rows.current.children.length - 1)]?.querySelector<HTMLElement>("[aria-haspopup]") ?? panel.current?.querySelector("textarea"));
  }
  return (
    <Card ref={panel} className="overflow-hidden">
      {words.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <div className="relative min-w-0 flex-[1_1_200px]">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              ref={field}
              type="search"
              aria-label={`Find a word in your ${name} words`}
              placeholder="Find a word"
              maxLength={100}
              className="px-9 pointer-coarse:h-11 pointer-coarse:text-base [&::-webkit-search-cancel-button]:hidden"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <Button variant="ghost" size="icon" className="absolute top-1/2 right-1 size-7 -translate-y-1/2 pointer-coarse:size-10" aria-label="Clear the search" onClick={() => (setSearch(""), field.current?.focus())}>
                <X className="size-4" />
              </Button>
            )}
          </div>
          <Button ref={add} variant="ghost" className="h-9 px-2.5 text-[13px] pointer-coarse:h-11" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            <Plus /> Add words you know
          </Button>
        </div>
      )}
      {(adding || !words.length) && (
        <AddWords
          lang={lang}
          first={!words.length}
          // It stays when the first ones are there.
          onAdd={() => setAdding(true)}
          onClose={() => {
            setAdding(false);
            add.current?.focus();
          }}
        />
      )}
      <span className="sr-only" role="status">
        {wanted && countOf(found.length) + " found"}
      </span>
      {shown.length > 0 && (
        <ul ref={rows} aria-label={`Your ${name} words`} className="max-h-[min(560px,64dvh)] divide-y overflow-y-auto overscroll-contain" {...rowKeys(setStop)}>
          {shown.map((word, i) => (
            <Row
              key={word.word}
              lang={lang}
              word={word}
              tabIndex={i === Math.min(stop, shown.length - 1) ? 0 : -1}
              onKnown={(known) => void change(known ? { known: word.word } : { unknown: word.word })}
              onDrop={() => void drop(word.word, i)}
            />
          ))}
        </ul>
      )}
      {!found.length && words.length > 0 && <p className="px-3.5 py-6 text-center text-[13.5px] text-pretty wrap-anywhere text-muted-foreground">None of your words has “{wanted}” in it.</p>}
      {(rest > 0 || (words.length > 0 && !wanted)) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-2 py-1.5">
          {!wanted && (
            <Button variant="ghost" size="sm" className="text-[13px] font-[550] text-muted-foreground pointer-coarse:h-11" onClick={() => setClearing(true)}>
              Delete all words
            </Button>
          )}
          {rest > 0 && (
            <Button variant="ghost" size="sm" className="ml-auto text-[13px] font-[550] pointer-coarse:h-11" onClick={() => setLimit(limit + PART)}>
              Show {Math.min(rest, PART)} more
            </Button>
          )}
        </div>
      )}
      <Confirm
        open={clearing}
        onOpenChange={setClearing}
        title={`Delete all your ${name} words?`}
        action="Delete all"
        run={async () => {
          await changeWords(lang, { clear: true });
          soon(() => panel.current?.querySelector("textarea"));
        }}
      >
        The {countOf(words.length)} you’ve met {words.length === 1 ? "is" : "are"} forgotten, and lessons start over. This can’t be undone.
      </Confirm>
    </Card>
  );
}

const STATUS = { new: "New", learning: "Learning", known: "Known" };
const Known = ({ status }: Pick<WordView, "status">) => (
  <span className={cn("inline-flex items-center gap-1", status === "new" && "font-[550] text-brand-ink")}>
    {status === "known" && <Check aria-hidden="true" className="size-[15px] text-ok" />}
    {STATUS[status]}
  </span>
);
function Row({ lang, word: { word, meaning, kind, status, slip }, tabIndex, onKnown, onDrop }: { lang: string; word: WordView; tabIndex: number; onKnown: (known: boolean) => void; onDrop: () => void }) {
  const id = useId();
  const speaks = useSpeaks(lang) && kind !== "grammar";
  const spoken = spokenOf(word);
  return (
    <li className="flex items-center gap-3 py-1.5 pr-2 pl-3 [contain-intrinsic-size:auto_52px] [content-visibility:auto] max-sm:gap-2.5">
      {speaks ? (
        <ListenButton
          phrase={{ lang, text: spoken }}
          label={"Hear " + spoken}
          tabIndex={tabIndex}
          onFail={(why) => why && toast(why, { tone: "error" })}
          className="relative size-8 flex-none border-0 bg-secondary p-0 hover:not-disabled:bg-accent pointer-coarse:size-9 pointer-coarse:after:absolute pointer-coarse:after:-inset-1 [&_svg]:size-4"
        />
      ) : (
        <span className="w-8 flex-none pointer-coarse:w-9" />
      )}
      <div className="min-w-0 flex-1 py-0.5 text-[13.5px] leading-[1.45] wrap-anywhere text-muted-foreground">
        <p className="text-pretty">
          <b lang={kind === "grammar" ? undefined : lang} dir={dirOf(lang)} className="mr-2 text-[15px] font-semibold text-foreground">
            {word}
          </b>
          {meaning}
        </p>
        <p className={cn("text-[12.5px]", !slip && "sm:hidden")}>
          <span className="sm:hidden">
            <Known status={status} />
            {slip && " · "}
          </span>
          {slip && <>Last slip: {slip}</>}
        </p>
      </div>
      <span id={id} className="flex w-[78px] flex-none text-[13px] text-muted-foreground max-sm:hidden">
        <Known status={status} />
      </span>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" tabIndex={tabIndex} className="size-8 flex-none text-muted-foreground pointer-coarse:size-11" aria-label={"Options for " + word} aria-describedby={id}>
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" collisionPadding={8}>
          <DropdownMenuItem className="pointer-coarse:h-11" onSelect={() => onKnown(status !== "known")}>
            {status === "known" ? "I don’t know this yet" : "I know this"}
          </DropdownMenuItem>
          <DropdownMenuItem className="pointer-coarse:h-11" variant="destructive" onSelect={onDrop}>
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}
/** The arrows go from row to row, on the same button. */
function rowKeys(setStop: (index: number) => void) {
  const rowOf = (el: EventTarget) => (el as HTMLElement).closest("li");
  return {
    onFocus({ target }: FocusEvent<HTMLElement>) {
      const row = rowOf(target);
      if (row) setStop([...row.parentElement!.children].indexOf(row));
    },
    // Before the menu's own button, which would open with them.
    onKeyDownCapture(e: KeyboardEvent<HTMLUListElement>) {
      const step = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[e.key];
      const row = rowOf(e.target);
      if (!step || !row || !e.currentTarget.contains(row) || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      e.stopPropagation();
      const all = [...row.parentElement!.children];
      const next = all[Math.min(all.length - 1, Math.max(0, all.indexOf(row) + step))];
      const menu = (e.target as HTMLElement).ariaHasPopup;
      const [first, last = first] = next.querySelectorAll("button");
      (menu ? last : first).focus({ preventScroll: true });
      next.scrollIntoView({ block: "nearest" });
    },
  };
}
