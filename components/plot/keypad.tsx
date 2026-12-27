"use client";

// Keys for maths, which type into the formula or the cell in hand. On a phone
// they are there instead of its own keyboard.
import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, CornerDownLeft, Delete, X } from "lucide-react";
import { cn } from "cn";
import { bar, usePlot } from "./parts";
import { targetNow, useTarget, type Target } from "./target";

type Key = { show: ReactNode; name?: string; do: (to: Target) => void; kind?: "digit" | "act"; wide?: boolean };
const V = ({ children }: { children: ReactNode }) => <i className="font-serif text-[1.12em]">{children}</i>;
const type = (text: string, show: ReactNode = <V>{text}</V>, name?: string): Key => ({ show, name, do: (to) => to.type(text) });
const digit = (text: string): Key => ({ ...type(text, text), kind: "digit" });
const put = (latex: string, show: ReactNode, name?: string): Key => ({ show, name, do: (to) => to.insert(latex) });
const fn = (word: string, latex = `\\${word}`): Key => put(`${latex}\\left(#?\\right)`, word.length > 4 ? <span className="text-[0.76em]">{word}</span> : word, word);
/** A function with a longer name. */
const word = (name: string): Key => put(`\\operatorname{${name}}\\left(#?\\right)`, <span className={name.length > 8 ? "text-[0.68em]" : "text-[0.82em]"}>{name}</span>, name);
const run = (command: string, show: ReactNode, name: string, wide?: boolean): Key => ({ show, name, kind: "act", wide, do: (to) => to.run(command) });

/** A sign a little above or below the letter before it, and a root. */
const Up = ({ children }: { children: ReactNode }) => <span className="relative -top-[0.5em] ml-px text-[0.68em]">{children}</span>;
const Down = ({ children }: { children: ReactNode }) => <span className="relative top-[0.3em] ml-px text-[0.68em]">{children}</span>;
const Under = ({ index }: { index?: string }) => (
  <span className="flex items-center leading-none">
    {index && <span className="-mr-[0.35em] -translate-y-[0.4em] text-[0.6em]">{index}</span>}
    <svg viewBox="0 0 22 16" className="h-[1em]! w-[1.4em]!" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M1.500 9.500 3.500 8l3 6.500L10 1.500h11" />
      <rect x="12.500" y="5.500" width="6.500" height="7.500" rx="1.500" strokeWidth="1.1" opacity=".55" />
    </svg>
  </span>
);
const left = run("moveToPreviousChar", <ArrowLeft />, "Left");
const right = run("moveToNextChar", <ArrowRight />, "Right");
const back = run("deleteBackward", <Delete />, "Delete back");
const enter: Key = { show: <CornerDownLeft />, name: "Next row", kind: "act", do: (to) => to.enter() };
const power = put("#@^{#?}", <span><V>a</V><Up><V>b</V></Up></span>, "Power");
const square = put("#@^{2}", <span><V>a</V><Up>2</Up></span>, "Squared");
const root = put("\\sqrt{#?}", <Under />, "Square root");
const divide = put("\\frac{#@}{#?}", "÷", "Divided by");

const PAGES: { name: string; label: string; /** In a line, if not eight. */ across?: number; rows: Key[][] }[] = [
  {
    name: "123",
    label: "Numbers",
    rows: [
      [type("x"), type("y"), square, digit("7"), digit("8"), digit("9"), divide, back],
      [type("(", "("), type(")", ")"), power, digit("4"), digit("5"), digit("6"), type("*", "×", "Times"), left],
      [type("<", "<"), type(">", ">"), root, digit("1"), digit("2"), digit("3"), type("-", "−", "Minus"), right],
      [type(",", ","), put("\\pi", <V>π</V>, "Pi"), type("a"), digit("0"), digit("."), type("=", "="), type("+", "+"), enter],
    ],
  },
  {
    name: "f(x)",
    label: "Functions",
    rows: [
      [fn("sin"), fn("cos"), fn("tan"), put("\\left|#?\\right|", <span>|<V>a</V>|</span>, "Absolute value"), put("\\le", "≤"), put("\\ge", "≥"), put("\\left\\{#?\\right\\}", "{ }", "Only where"), back],
      [fn("arcsin"), fn("arccos"), fn("arctan"), put("\\sqrt[3]{#?}", <Under index="3" />, "Cube root"), type("t"), put("\\theta", <V>θ</V>, "Theta"), type("r"), left],
      [fn("ln"), fn("log"), put("e^{#?}", <span><V>e</V><Up><V>x</V></Up></span>, "e to the power"), put("\\infty", "∞", "Infinity"), put("\\left[#?\\right]", "[ ]", "List"), type("!", "!"), type(":", ":"), right],
      [put("\\sum_{n=#?}^{#?}", "Σ", "Sum"), put("\\int_{#?}^{#?}", "∫", "Integral"), put("\\frac{d}{dx}", <span className="text-[0.8em]"><V>d</V>/<V>dx</V></span>, "Derivative"), type("'", <span><V>f</V>′</span>, "Prime"), put("_{#?}", <span><V>a</V><Down>1</Down></span>, "Index"), type("~", "~", "Best fit"), type("z"), enter],
    ],
  },
  {
    name: "data",
    label: "Lists and chance",
    across: 5,
    rows: [
      ["mean", "median", "stdev", "total", "sort"].map(word),
      [...["histogram", "dotplot", "boxplot", "random"].map(word), put("\\operatorname{for}", "for")],
      ["normaldist", "binomialdist", "tdist", "cdf", "pdf"].map(word),
      [...["rgb", "hsv", "tone"].map(word), put("\\to", "→", "Becomes"), put("\\operatorname{with}", "with")],
    ],
  },
  {
    name: "abc",
    label: "Letters",
    rows: [
      [..."qwertyui"].map((l) => type(l)),
      [..."opasdfgh"].map((l) => type(l)),
      [..."jklzxcvb"].map((l) => type(l)),
      [type("n"), type("m"), put("\\alpha", <V>α</V>, "Alpha"), put("\\beta", <V>β</V>, "Beta"), left, right, back, enter],
    ],
  },
];

export function Keypad({ className, onClose }: { className?: string; onClose: () => void }) {
  const { touch, pad } = usePlot();
  const target = useTarget();
  const [page, setPage] = useState(0);
  /** The touch that brought the keys up ends as a click, on whichever key came to lie under the finger. */
  const [since] = useState(() => performance.now());
  /** With nothing in hand, the row that was goes on. */
  const press = (key: Key) => {
    if (target) return key.do(target);
    const { lead, plot } = pad.store.getState();
    const row = plot.rows.find((r) => r.id === lead && r.kind === "maths") ?? plot.rows.findLast((r) => r.kind === "maths");
    if (row) pad.focus(row.id);
    else pad.addMaths();
    requestAnimationFrame(() => {
      const now = targetNow();
      if (now) key.do(now);
    });
  };
  return (
    <div
      role="group"
      aria-label="Keys for maths"
      className={cn(bar, "flex w-full flex-col gap-1 p-1 select-none", className)}
      // The formula keeps the focus.
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClickCapture={(e) => touch && performance.now() - since < 350 && e.stopPropagation()}
    >
      <div className="flex items-center gap-0.5">
        <div role="tablist" className="flex flex-1 gap-0.5">
          {PAGES.map((p, i) => (
            <button
              key={p.name}
              type="button"
              role="tab"
              tabIndex={-1}
              aria-selected={page === i}
              aria-label={p.label}
              className="h-7 min-w-12 rounded-[7px] px-3 text-[13px] text-muted-foreground transition-colors aria-selected:bg-brand-soft aria-selected:text-brand-ink pointer-coarse:h-9 pointer-coarse:flex-1"
              onClick={() => setPage(i)}
            >
              {p.name}
            </button>
          ))}
        </div>
        <button
          type="button"
          tabIndex={-1}
          aria-label="Hide the keys"
          title="Hide the keys"
          className="grid h-7 w-9 flex-none place-items-center rounded-[7px] text-muted-foreground hover:bg-accent pointer-coarse:h-9 pointer-coarse:w-12"
          onClick={onClose}
        >
          <X className="size-4" />
        </button>
      </div>
      <div className={cn("grid gap-1", PAGES[page].across === 5 ? "grid-cols-5" : "grid-cols-8")}>
        {PAGES[page].rows.flat().map((key, i) => (
          <KeyButton key={page + "." + i} of={key} onPress={press} touch={touch} />
        ))}
      </div>
    </div>
  );
}

const REPEATS = /^(Left|Right|Delete back)$/;
function KeyButton({ of: key, onPress, touch }: { of: Key; onPress: (key: Key) => void; touch: boolean }) {
  const latest = useRef(onPress);
  latest.current = onPress;
  /** The click that ends a touch types nothing more. One from a screen reader comes alone. */
  const typed = useRef(false);
  // It types as it is touched, and goes on while it is held.
  const press = (e: PointerEvent<HTMLElement>) => {
    if (e.button) return;
    typed.current = true;
    latest.current(key);
    if (!key.name || !REPEATS.test(key.name)) return;
    let timer = setTimeout(function again() {
      latest.current(key);
      timer = setTimeout(again, 70);
    }, 420);
    const stop = () => {
      clearTimeout(timer);
      for (const name of ["pointerup", "pointercancel"]) removeEventListener(name, stop);
    };
    for (const name of ["pointerup", "pointercancel"]) addEventListener(name, stop);
  };
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={key.name}
      title={touch ? undefined : key.name}
      className={cn(
        "grid h-8 min-w-0 touch-manipulation place-items-center rounded-[7px] text-[14px] transition-colors duration-100 hover:bg-input active:bg-brand-soft! pointer-coarse:h-11 pointer-coarse:text-[17px] [&_svg]:size-4 pointer-coarse:[&_svg]:size-5",
        key.kind === "digit" ? "bg-accent font-medium" : "bg-secondary/50",
        key.kind === "act" && "text-muted-foreground",
      )}
      onPointerDown={press}
      onPointerCancel={() => void (typed.current = false)}
      onClick={() => {
        if (!typed.current) onPress(key);
        typed.current = false;
      }}
    >
      {key.show}
    </button>
  );
}
