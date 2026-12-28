"use client";

// The keys under a field for letters, marks and tones that somebody's keyboard may
// lack. A press works on the field and gives it back the focus. What each does is in
// lib/speech/letters.ts, and so are the numbers that do the same while typing.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "cn";
import { preferences } from "@/lib/account";
import { composing } from "@/lib/composing";
import { type Change, keysOf, type Key, press, scriptOf, typed } from "@/lib/speech/letters";
import { languageName } from "@/lib/speech/languages";

type Field = HTMLInputElement | HTMLTextAreaElement;

/** Puts a change into a field as if it had been typed, so that Undo takes it back. */
export function put(field: Field, { from, to, text, at }: Change) {
  field.focus({ preventScroll: true });
  field.setSelectionRange(from, to);
  const before = field.value;
  document.execCommand(text ? "insertText" : "delete", false, text);
  if (field.value === before && before.slice(from, to) !== text) {
    field.setRangeText(text, from, to, "end");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  field.setSelectionRange(at, at);
}

// The numbers are worth a word until somebody has used them a few times.
const USED = "letters:numbers";
const ENOUGH = 5;
const used = () => Number(preferences.getItem(USED)) || 0;
/** A number after a letter puts its mark on it, and a letter after a tone can move that. True when it did, and isn't to be typed. */
export function typedMark(lang: string, e: KeyboardEvent<HTMLElement>): boolean {
  const field = e.target as Field;
  if ([...e.key].length !== 1 || e.ctrlKey || e.metaKey || e.altKey || composing(e) || field.selectionStart !== field.selectionEnd) return false;
  const change = typed(lang, field.value, field.selectionStart ?? 0, e.key);
  if (!change || field.value.length + change.text.length - (change.to - change.from) > field.maxLength) return false;
  put(field, change);
  if (/\d/.test(e.key) && used() < ENOUGH) preferences.setItem(USED, String(used() + 1));
  return true;
}

/** The next card shows the same part of the row. */
let scrolled = 0;
const nameOf = (key: Key) => ("tone" in key ? `Tone: ${key.name}, ${key.sounds}` : key.put);
/** What to type instead: "e6". */
const byNumber = (key: Key) => (key.digit ? (("put" in key && key.after) || "a letter, then ") + key.digit : undefined);

export function Letters({ lang, field, disabled, className }: { lang: string; /** The one that is written in. */ field: () => Field | null; disabled?: boolean; className?: string }) {
  const keys = keysOf(lang);
  const row = useRef<HTMLDivElement>(null);
  /** One stop for the Tab key: the arrows go on from there. */
  const [stop, setStop] = useState(0);
  const [cut, setCut] = useState({ left: false, right: false });
  const [explain] = useState(() => used() < ENOUGH);
  const measure = () => {
    const el = row.current;
    if (el) setCut({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  };
  useEffect(() => {
    if (!row.current) return;
    row.current.scrollLeft = scrolled;
    const watch = new ResizeObserver(measure);
    watch.observe(row.current);
    return () => watch.disconnect();
  }, []);
  if (!keys.length) return null;
  const tones = keys.findIndex((key) => "tone" in key);
  const move = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      return field()?.focus();
    }
    const to = { ArrowRight: stop + 1, ArrowLeft: stop - 1, Home: 0, End: keys.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = (to + keys.length) % keys.length;
    setStop(next);
    row.current?.querySelectorAll("button")[next].focus();
  };
  const example = keys.find((key) => "put" in key && key.digit && /[êñéäő]/.test(key.put)) ?? keys.find((key) => key.digit);
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3", className)}>
      <div
        ref={row}
        role="toolbar"
        aria-label="Letters"
        className={cn(
          "-mr-1.5 -ml-2.5 flex min-w-0 flex-auto items-center overflow-x-auto [scrollbar-width:none] pointer-coarse:-ml-3",
          cut.left && cut.right
            ? "[mask-image:linear-gradient(90deg,transparent,#000_28px,#000_calc(100%-28px),transparent)]"
            : cut.right
              ? "[mask-image:linear-gradient(90deg,#000_calc(100%-28px),transparent)]"
              : cut.left && "[mask-image:linear-gradient(90deg,transparent,#000_28px)]",
        )}
        onScroll={(e) => {
          scrolled = e.currentTarget.scrollLeft;
          measure();
        }}
        onKeyDown={move}
      >
        {keys.map((key, i) => (
          <span key={nameOf(key)} className="contents">
            {i > 0 && i === tones && <i className="mx-1 h-4 w-px flex-none bg-border" />}
            <button
              type="button"
              tabIndex={stop === i ? 0 : -1}
              disabled={disabled}
              aria-label={nameOf(key)}
              lang={"put" in key ? lang : undefined}
              title={nameOf(key) + (byNumber(key) ? ` (${byNumber(key)})` : "")}
              className="relative flex h-[30px] min-w-[30px] flex-none items-center justify-center rounded-md px-1 text-[16px] leading-none text-muted-foreground transition-colors duration-120 -outline-offset-2 hover:not-disabled:bg-secondary hover:not-disabled:text-foreground active:not-disabled:bg-accent disabled:opacity-50 pointer-coarse:h-10 pointer-coarse:min-w-[38px] pointer-coarse:text-[18px]"
              onFocus={() => setStop(i)}
              onClick={(e) => {
                const at = field();
                if (!at) return;
                const change = press(key, at.value, at.selectionStart ?? at.value.length, at.selectionEnd ?? at.value.length);
                if (!change) return at.focus();
                // As on any keyboard, Shift makes it a capital.
                const large = "put" in key && e.shiftKey ? key.put.toLocaleUpperCase(lang) : change.text;
                put(at, { ...change, text: large, at: change.at + large.length - change.text.length });
              }}
            >
              {"tone" in key ? <Tone name={key.name} /> : key.put}
              {key.digit && (
                <span aria-hidden="true" className="absolute right-[3px] bottom-px text-[9px] leading-[1.2] opacity-70 pointer-coarse:hidden">
                  {key.digit}
                </span>
              )}
            </button>
          </span>
        ))}
      </div>
      {explain && example && "put" in example && (
        <span className="flex-none text-[12px] leading-normal text-faint pointer-coarse:hidden">
          Or type {byNumber(example)} for <span lang={lang}>{example.put}</span>
        </span>
      )}
    </div>
  );
}

/** Each stands where it does on a vowel, which is dotted here. */
const SHAPES: Record<string, string> = {
  sắc: "M8.2 6.1 11.9 2.2",
  huyền: "M8.1 2.2 11.8 6.1",
  hỏi: "M8 3C8.4 1.5 11.9 1.4 11.8 3.4 11.7 4.6 10 4.5 10 6.2",
  ngã: "M6.5 5.3C7.4 2.5 9.2 3.2 10 4 10.8 4.8 12.6 5.5 13.5 2.7",
  nặng: "M10 17.8h.01",
};
const Tone = ({ name }: { name: string }) => (
  <svg viewBox="0 0 20 20" className="size-[22px] pointer-coarse:size-[26px]" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="10" cy="11.7" r="3.5" strokeWidth="1.3" strokeDasharray="0.1 2.1" className="opacity-60" />
    <path d={SHAPES[name]} strokeWidth={name === "nặng" ? 3 : 2} />
  </svg>
);

const KEYBOARDS = "letters:keyboards";
/** Whether they have written in a language's script here before. */
const hasKeyboard = (lang: string) => (preferences.getItem(KEYBOARDS) ?? "").split(" ").includes(lang);
/** How to come by the letters of another script, until somebody has typed one. */
export function KeyboardHint({ lang, text, byHand, className }: { lang: string; text: string; byHand: boolean; className?: string }) {
  const script = scriptOf(lang);
  const [has, setHas] = useState(() => hasKeyboard(lang));
  useEffect(() => {
    if (has || !script?.test(text)) return;
    preferences.setItem(KEYBOARDS, [preferences.getItem(KEYBOARDS), lang].filter(Boolean).join(" "));
    setHas(true);
  }, [text]);
  if (!script || has) return null;
  return (
    <p className={cn("text-[13px] leading-normal text-muted-foreground", className)}>
      To type {languageName(lang)}, add its keyboard in your device’s settings.{byHand && " Or write it by hand."}
    </p>
  );
}
