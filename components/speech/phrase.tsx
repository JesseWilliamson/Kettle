"use client";

// Marked phrases: a click says one and shows what it means, and from there it is
// practised right below its paragraph. In a reply the marks are part of the
// rendered Markdown (lib/markdown.ts), so they are found by their attributes and
// kept by their place among the same words, which stays what it is while more of
// the reply arrives, and when others in it turn out to be phrases as well.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Mic } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { shell } from "@/components/questions/parts";
import { toast } from "@/components/toaster";
import { device } from "@/lib/account";
import { failure } from "@/lib/api";
import { GUEST } from "@/lib/morph";
import type { Phrase } from "@/lib/schema/speech";
import { canJudge } from "@/lib/speech/ear";
import { languageName } from "@/lib/speech/languages";
import { useLearnt } from "@/lib/speech/learning";
import { phraseKey, playPhrase, usePlaying, useSpeaks } from "@/lib/speech/player";
import { isEntry } from "@/lib/speech/text";
import { changeWords, useWords } from "@/lib/speech/words";
import { dirOf, ListenButton, voiceTrouble } from "./parts";
import { SayCard } from "./say-card";
import "./speech.css";

const MARK = "[data-say]";
const phraseOf = (el: HTMLElement): Phrase => ({ lang: el.lang, text: el.textContent ?? "", ...(el.title && { meaning: el.title }) });
const NONE: Phrase = { lang: "", text: "" };
/** One mark: a phrase, and how many of the same words come before it. */
type Place = { at: number; phrase: Phrase };
const alike = (root: HTMLElement | null, { lang, text }: Phrase) =>
  [...(root?.querySelectorAll<HTMLElement>(MARK) ?? [])].filter((el) => el.lang === lang && el.textContent === text);

/** Everything that belongs to the marks inside `root`. `version` changes with its content. */
export function usePhrases(root: RefObject<HTMLElement | null>, version: unknown = null) {
  /** Which of them was clicked, and which is practised. */
  const [said, setSaid] = useState<Place & { open: boolean; trouble?: string }>();
  const [practised, setPractised] = useState<Place>();
  const find = useCallback((place?: Place) => place && alike(root.current, place.phrase)[place.at], [root]);
  const anchor = useRef<HTMLElement>(null);
  const escaped = useRef(false);
  const sounding = usePlaying(phraseKey(said?.phrase ?? NONE));

  const [host] = useState(() => {
    if (typeof document === "undefined") return undefined;
    const el = document.createElement("div");
    el.setAttribute(GUEST, "");
    el.className = "fa-say-practice";
    return el;
  });
  // Its paragraph may be a new element by now.
  useLayoutEffect(() => {
    const mark = find(practised);
    if (host && practised && mark) settle(host, mark, root.current!);
    else host?.remove();
  }, [practised, version]);
  useLayoutEffect(() => {
    const mark = find(said);
    if (!mark) return;
    anchor.current = mark;
    mark.toggleAttribute("data-on", !!sounding);
    return () => mark.removeAttribute("data-on");
  }, [said, sounding, version]);
  // What grows below stays in sight, and the text above it where it is.
  useEffect(() => {
    if (!practised || !host) return;
    let height = 0;
    const watch = new ResizeObserver(() => {
      if (host.offsetHeight > height) reveal(host);
      height = host.offsetHeight;
    });
    watch.observe(host);
    return () => watch.disconnect();
  }, [practised, host]);

  const say = (mark: HTMLElement) => {
    const phrase = phraseOf(mark);
    const at = alike(root.current, phrase).indexOf(mark);
    anchor.current = mark;
    escaped.current = false;
    setSaid({ at, phrase, open: true });
    // Without a voice it only shows what it means.
    playPhrase(phrase).catch((e) => setSaid((s) => (s?.at === at && s.phrase.text === phrase.text ? { ...s, trouble: voiceTrouble(e) } : s)));
  };
  const markOf = (e: { target: EventTarget }) => {
    const mark = (e.target as Element).closest<HTMLElement>(MARK);
    return mark && root.current?.contains(mark) ? mark : undefined;
  };
  return {
    onClick(e: MouseEvent) {
      const mark = markOf(e);
      // Somebody who selects its words doesn't want to hear them.
      if (!mark || getSelection()?.isCollapsed === false) return false;
      say(mark);
      return true;
    },
    onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Enter" && e.key !== " ") return;
      const mark = markOf(e);
      if (!mark) return;
      e.preventDefault();
      say(mark);
    },
    shown: (
      <>
        <Popover open={!!said?.open} onOpenChange={(open) => !open && setSaid((s) => s && { ...s, open: false })}>
          <PopoverAnchor virtualRef={anchor as RefObject<HTMLElement>} />
          {said && (
            <PopoverContent
              align="start"
              sideOffset={5}
              collisionPadding={10}
              aria-label={said.phrase.text}
              className="w-auto max-w-[min(340px,calc(100vw-20px))] min-w-[190px] p-2"
              onEscapeKeyDown={() => void (escaped.current = true)}
              // The same phrase again is said again.
              onInteractOutside={(e) => anchor.current?.contains(e.target as Node) && e.preventDefault()}
              onCloseAutoFocus={(e) => {
                e.preventDefault();
                if (escaped.current) anchor.current?.focus();
              }}
            >
              <About
                phrase={said.phrase}
                trouble={said.trouble}
                onTrouble={(trouble) => setSaid((s) => s && { ...s, trouble })}
                onPractise={() => {
                  setPractised({ at: said.at, phrase: said.phrase });
                  setSaid({ ...said, open: false });
                }}
              />
            </PopoverContent>
          )}
        </Popover>
        {host &&
          practised &&
          createPortal(
            <section aria-label={"Practise “" + practised.phrase.text + "”"} className={cn(shell, "animate-in duration-200 ease-app fade-in-0")}>
              <SayCard
                key={practised.at + practised.phrase.text}
                phrase={practised.phrase}
                onClose={() => {
                  setPractised(undefined);
                  find(practised)?.focus({ preventScroll: true });
                }}
              />
            </section>,
            host,
          )}
      </>
    ),
  };
}

/** What a phrase means, and what can be done with it. */
function About({ phrase, trouble, onTrouble, onPractise }: { phrase: Phrase; trouble?: string; onTrouble: (why: string | undefined) => void; onPractise: () => void }) {
  const speaks = useSpeaks(phrase.lang);
  return (
    <div className="grid gap-2">
      <div className="px-1.5 pt-0.5 text-[14px] leading-normal wrap-anywhere">{phrase.meaning || <span className="text-muted-foreground">{languageName(phrase.lang)}</span>}</div>
      <Met phrase={phrase} />
      {(trouble || !speaks) && <div className="px-1.5 text-[12.5px] leading-normal text-muted-foreground">{!speaks ? `This ${device} has no voice for ${languageName(phrase.lang)}.` : trouble}</div>}
      <div className="flex gap-1.5">
        {speaks && (
          <ListenButton phrase={phrase} onFail={onTrouble} className="h-8 flex-1 rounded-lg border-0 bg-secondary px-2.5 text-[13px]">
            Listen
          </ListenButton>
        )}
        {canJudge(phrase.lang) && (
          <Button type="button" variant="outline" className="h-8 flex-1 border-0 bg-secondary px-2.5 text-[13px] hover:not-disabled:bg-accent pointer-coarse:h-11" onClick={onPractise}>
            <Mic /> Practise
          </Button>
        )}
      </div>
    </div>
  );
}

const STATUS = { new: "New word", learning: "You’re learning this", known: "You know this" };
/** How well they know a phrase that is a word of their list, which they can correct. */
function Met({ phrase: { lang, text } }: { phrase: Phrase }) {
  const learnt = useLearnt(lang);
  const list = useWords(learnt || undefined)?.words;
  const entry = useMemo(() => list?.find((w) => !w.kind && [w.word, ...(w.forms ?? [])].some((one) => isEntry(lang, text, one))), [list, lang, text]);
  const [saving, setSaving] = useState(false);
  if (!entry) return null;
  const known = entry.status === "known";
  const change = async () => {
    setSaving(true);
    await changeWords(lang, known ? { unknown: entry.word } : { known: entry.word }).catch((e) => toast("Couldn’t save that. " + failure(e), { tone: "error" }));
    setSaving(false);
  };
  return (
    <div className="flex items-center justify-between gap-x-5 px-1.5 text-[12.5px] leading-normal text-muted-foreground">
      <span role="status">{STATUS[entry.status]}</span>
      <Button type="button" variant="link" size="text" className="text-[12.5px] pointer-coarse:min-h-10" disabled={saving} onClick={() => void change()}>
        {known ? "I don’t know this yet" : "I know this"}
      </Button>
    </div>
  );
}

/** Puts the card under the text a mark is in, and leaves it when it is there. */
function settle(host: HTMLElement, mark: HTMLElement, root: HTMLElement) {
  const near = mark.closest<HTMLElement>("p, li, h1, h2, h3, h4, h5, h6, table");
  const block = near && root.contains(near) ? near : undefined;
  let [parent, before]: [Element, Node | null] = [root, null];
  if (block?.tagName === "LI") [parent, before] = [block, [...block.children].find((c) => /^[UO]L$/.test(c.tagName)) ?? null];
  else if (block) {
    const outer = block.closest(".fa-table") ?? block;
    parent = outer.parentElement!;
    before = outer.nextSibling === host ? host.nextSibling : outer.nextSibling;
  }
  if (host.parentElement !== parent || host.nextSibling !== before) parent.insertBefore(host, before);
}
/** Scrolls just far enough to show it, and never past its beginning. */
function reveal(el: HTMLElement) {
  const scroller = el.closest<HTMLElement>("[data-scroller]");
  if (!scroller) return;
  // The conversation learns that it isn't at its end any more, and stops following the reply.
  scroller.dispatchEvent(new Event("scroll"));
  const box = el.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  const by = Math.min(box.bottom - view.bottom + 20, box.top - view.top - 40);
  if (by > 0) scroller.scrollBy({ top: by, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

/** A phrase to hear and to practise, outside a reply's text. */
export function PhraseMark({ phrase }: { phrase: Phrase }) {
  const root = useRef<HTMLDivElement>(null);
  const { onClick, onKeyDown, shown } = usePhrases(root);
  return (
    <>
      <div ref={root} onClick={onClick} onKeyDown={onKeyDown}>
        <span className="fa-say" data-say="" role="button" tabIndex={0} aria-haspopup="dialog" lang={phrase.lang} dir={dirOf(phrase.lang)} title={phrase.meaning}>
          {phrase.text}
        </span>
      </div>
      {shown}
    </>
  );
}
