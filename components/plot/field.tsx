"use client";

// A formula that is typed and shown as it would be printed, by MathLive. It is
// set up to write what lib/plot/read.ts reads: names of functions become
// functions, "/" a fraction and "^" a power, and nothing else opens by itself.
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref } from "react";
import { MathfieldElement, type Keybinding } from "mathlive";
import "katex/dist/katex.min.css";
import { cn } from "cn";
import { isBlank } from "@/lib/plot/read";
import { release, take, type Target } from "./target";

// Its letters are KaTeX's, which the app has already.
MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;

/** f(x) without the gap that TeX leaves before brackets that grow. */
const tight = new CSSStyleSheet();
tight.replaceSync('span[style$="width:0.17em"]:has(+ .ML__left-right) { width: 0 !important }');

const COMMANDS = "sin cos tan sec csc cot arcsin arccos arctan sinh cosh tanh coth ln log exp min max gcd";
const WORDS =
  "arcsec arccsc arccot sech csch arsinh arcosh artanh lcm abs floor ceil round sign mod mean median total length count sort join unique stdev stdevp var varp corr quantile polygon triangle segment vector circle sphere distance midpoint nCr nPr for with quartile stats cov covp spearman random shuffle normaldist tdist uniformdist poissondist binomialdist pdf cdf inversecdf histogram dotplot boxplot rgb hsv tone";
const GREEK = "alpha beta gamma delta epsilon zeta eta theta kappa lambda mu nu xi pi rho sigma tau phi chi psi omega Gamma Delta Theta Lambda Xi Sigma Phi Psi Omega";
const words = (all: string, latex: (word: string) => string) => Object.fromEntries(all.split(" ").map((w) => [w, latex(w)]));
const shortcuts = {
  ...words(COMMANDS, (w) => "\\" + w),
  ...words(WORDS, (w) => `\\operatorname{${w}}`),
  ...words(GREEK, (w) => "\\" + w),
  sqrt: "\\sqrt{#?}", cbrt: "\\sqrt[3]{#?}", nthroot: "\\sqrt[#?]{#?}", infinity: "\\infty", infty: "\\infty",
  sum: "\\sum_{n=#?}^{#?}", prod: "\\prod_{n=#?}^{#?}", int: "\\int_{#?}^{#?}",
  "<=": "\\le", ">=": "\\ge", "=<": "\\le", "=>": "\\ge", "!=": "\\ne", "*": "\\cdot", "~": "\\sim", "...": "\\ldots", "->": "\\to",
};
const MOVES: [string, string, string?][] = [
  ["left", "moveToPreviousChar"], ["right", "moveToNextChar"], ["up", "moveUp"], ["down", "moveDown"],
  ["[Home]", "moveToMathfieldStart"], ["[End]", "moveToMathfieldEnd"], ["cmd+[ArrowLeft]", "moveToMathfieldStart"], ["cmd+[ArrowRight]", "moveToMathfieldEnd"],
  ["ctrl+[ArrowLeft]", "moveToPreviousWord"], ["ctrl+[ArrowRight]", "moveToNextWord"], ["alt+[ArrowLeft]", "moveToPreviousWord"], ["alt+[ArrowRight]", "moveToNextWord"],
  ["shift+[ArrowLeft]", "extendSelectionBackward"], ["shift+[ArrowRight]", "extendSelectionForward"], ["shift+[ArrowUp]", "extendSelectionUpward"], ["shift+[ArrowDown]", "extendSelectionDownward"],
  ["shift+[Home]", "extendToMathFieldStart"], ["shift+[End]", "extendToMathFieldEnd"], ["shift+cmd+[ArrowLeft]", "extendToMathFieldStart"], ["shift+cmd+[ArrowRight]", "extendToMathFieldEnd"],
  ["shift+ctrl+[ArrowLeft]", "extendToPreviousWord"], ["shift+ctrl+[ArrowRight]", "extendToNextWord"],
  ["[Backspace]", "deleteBackward"], ["shift+[Backspace]", "deleteForward"], ["[Delete]", "deleteForward"],
  ["ctrl+[Backspace]", "deletePreviousWord"], ["alt+[Backspace]", "deletePreviousWord"], ["cmd+[Backspace]", "deleteToMathFieldStart"], ["ctrl+[Delete]", "deleteNextWord"],
  ["ctrl+a", "selectAll", "!macos"], ["cmd+a", "selectAll"], ["[Cut]", "cutToClipboard"], ["[Copy]", "copyToClipboard"], ["[Paste]", "pasteFromClipboard"],
];
const keys = [
  ...MOVES.map(([key, command, ifPlatform]) => ({ key, command, ...(ifPlatform && { ifPlatform }) })),
  { key: "/", command: ["insert", "\\frac{#@}{#?}"], ifMode: "math" },
] as Keybinding[];

/** sinx is sin x, and a12 is a₁₂. */
function shortcut(_: unknown, typed: string) {
  const fn = new RegExp(`^(${COMMANDS.replaceAll(" ", "|")})([a-zA-Z0-9])$`).exec(typed);
  if (fn) return `\\${fn[1]}${/\d/.test(fn[2]) ? "" : " "}${fn[2]}`;
  return /^[a-zA-Z]\d$/.test(typed) ? `${typed[0]}_{${typed[1]}}` : "";
}

type Atom = { value?: string; type: string; parentBranch?: string; parent?: Atom; leftSibling?: Atom; branch(name: string): Atom[] };
type Inside = { model: { at(offset: number): Atom; position: number }; flushInlineShortcutBuffer(): void };
/** Takes the keys at once. MathLive's own focus() and a click on it do so only a moment later, and what is typed meanwhile is lost. */
const takeKeys = (mf: MathfieldElement) => mf.shadowRoot?.querySelector<HTMLElement>("[part=keyboard-sink]")?.focus({ preventScroll: true });
/** The parts of MathLive that aren't in its types; its version is fixed for them. */
const inside = (mf: MathfieldElement) => (mf as unknown as { _mathfield?: Inside })._mathfield;

/**
 * Leaves a power or an index that is complete before the next key: x^2+1 is
 * x² + 1, and a₁x is a₁·x. A letter after a number stays, as in e^2x. A sign
 * that compares leaves fractions, roots and powers, where it means nothing:
 * brackets may hold a condition, and the foot of a sum says n = 1.
 */
function leave(mf: MathfieldElement, key: string) {
  const model = inside(mf)?.model;
  if (!model || key.length > 1 || !mf.selectionIsCollapsed) return;
  if (/[=<>~]/.test(key)) {
    for (let up = 0; up < 20; up++) {
      const atom = model.at(model.position);
      const foot = atom?.parent?.type === "extensible-symbol" && atom.parentBranch === "subscript";
      if (!atom?.parent || atom.type === "first" || foot || /^(root|leftright|array)$/.test(atom.parent.type)) return;
      mf.executeCommand("moveAfterParent");
    }
    return;
  }
  const atom = model.at(model.position);
  const where = atom?.parentBranch;
  if ((where !== "superscript" && where !== "subscript") || !atom.parent) return;
  const written = atom.parent.branch(where).slice(1).map((a) => a.value ?? "?").join("");
  if (where === "subscript") {
    if (written && !/[a-zA-Z0-9]/.test(key)) mf.executeCommand("moveAfterParent");
    return;
  }
  const before = atom.parent.type === "subsup" ? atom.parent.leftSibling : atom.parent;
  if (!/^[0-9.]+$/.test(written) || /[0-9.!]/.test(key)) return;
  if (/[a-zA-Z]/.test(key) && /[e0-9]/.test(before?.value ?? "")) return;
  mf.executeCommand("moveAfterParent");
}

/** A space ends a power, a fraction or a root that has something in it. Everywhere else it is only there to be read, as in cos t. */
function space(mf: MathfieldElement) {
  const inner = inside(mf);
  inner?.flushInlineShortcutBuffer();
  const atom = inner?.model.at(inner.model.position);
  const parent = atom?.parent;
  if (parent && parent.type !== "root" && parent.type !== "leftright" && atom.type !== "placeholder" && atom.type !== "first") mf.executeCommand("moveAfterParent");
}
/** int, sum and prod come with both limits, so the signs that would start them only go there: int_0^1. True when it was one of these. */
function limit(mf: MathfieldElement, key: string) {
  if (key !== "_" && key !== "^") return false;
  const model = inside(mf)?.model;
  const atom = model?.at(model.position);
  if (atom?.parent?.type !== "extensible-symbol" || !atom.parentBranch?.endsWith("script")) return false;
  const [here, there] = ["subscript", "superscript"].map((b) => (atom.parent!.branch(b) ?? []).slice(1));
  const open = (atoms: Atom[]) => !atoms.length || atoms.some((a) => a.type === "placeholder");
  if (key === "_") return atom.parentBranch === "subscript" && open(here);
  if (atom.parentBranch === "superscript") return open(there);
  mf.executeCommand(open(there) ? "moveToNextPlaceholder" : "moveToOpposite");
  return true;
}

export type FieldHandle = { focus(at?: "start" | "end" | "all"): void };
export type FieldProps = {
  value: string;
  onChange: (latex: string) => void;
  label: string;
  placeholder?: string;
  className?: string;
  ref?: Ref<FieldHandle>;
  onEnter?: () => void;
  /** An arrow key at its edge, or Backspace where nothing is left to delete. */
  onLeave?: (to: "up" | "down" | "left" | "right") => void;
  onEmptied?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  /** True when it has been used for something else than a formula. */
  onPaste?: (text: string) => boolean;
  /** A key that means something else here than a sign in a formula. */
  onKey?: (key: string, empty: boolean) => boolean;
};

export function Field({ value, label, placeholder, className, ref, ...on }: FieldProps) {
  const host = useRef<HTMLDivElement>(null);
  const field = useRef<MathfieldElement | null>(null);
  /** What it was given or gave last. It writes the same formula a little differently. */
  const known = useRef<string>(undefined);
  const now = useRef(on);
  now.current = on;

  useLayoutEffect(() => {
    const mf = new MathfieldElement();
    field.current = mf;
    mf.mathVirtualKeyboardPolicy = "manual";
    mf.popoverPolicy = "off";
    mf.environmentPopoverPolicy = "off";
    mf.inlineShortcutTimeout = 0;
    mf.smartSuperscript = false;
    host.current!.append(mf);
    // These only once it is in the page.
    mf.menuItems = [];
    mf.shadowRoot?.adoptedStyleSheets.push(tight);
    mf.inlineShortcuts = shortcuts;
    mf.keybindings = keys;
    mf.onInlineShortcut = shortcut;
    mf.setValue(value, { silenceNotifications: true });
    known.current = value;

    const target: Target = {
      type(text) {
        for (const c of text) {
          if (limit(mf, c)) continue;
          leave(mf, c);
          mf.executeCommand(["typedText", c, { simulateKeystroke: true }]);
        }
      },
      insert: (latex) => (leave(mf, "("), void mf.insert(latex, { selectionMode: latex.includes("#?") ? "placeholder" : "after", focus: false })),
      run: (command) => void mf.executeCommand(command as "deleteBackward"),
      enter: () => now.current.onEnter?.(),
    };
    mf.addEventListener("input", () => {
      known.current = mf.value;
      now.current.onChange(mf.value);
    });
    mf.addEventListener("click", () => takeKeys(mf));
    mf.addEventListener("focus", () => (take(target), now.current.onFocus?.()));
    mf.addEventListener("blur", () => (release(target), now.current.onBlur?.()));
    mf.addEventListener("move-out", (e) => {
      e.preventDefault();
      now.current.onLeave?.(({ forward: "right", backward: "left", upward: "up", downward: "down" } as const)[e.detail.direction]);
    });
    // Before it gets them itself.
    mf.addEventListener(
      "keydown",
      (e) => {
        const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
        if (e.key === "Enter") now.current.onEnter?.();
        else if (e.key === "Escape") mf.blur();
        else if (plain && e.key.length === 1 && now.current.onKey?.(e.key, isBlank(mf.value))) void 0;
        else if (e.key === "Backspace" && !e.repeat && isBlank(mf.value) && now.current.onEmptied) now.current.onEmptied();
        else if (plain && e.key === " ") space(mf);
        else if (plain && limit(mf, e.key)) void 0;
        // The page's own way to the next thing.
        else if (e.key === "Tab") return e.stopPropagation();
        else {
          if (plain) leave(mf, e.key);
          return;
        }
        e.preventDefault();
        e.stopPropagation();
      },
      true,
    );
    mf.addEventListener("paste", (e) => {
      if (e.clipboardData && now.current.onPaste?.(e.clipboardData.getData("text/plain"))) e.preventDefault();
    });
    return () => {
      release(target);
      mf.remove();
      field.current = null;
    };
  }, []);
  useEffect(() => {
    const mf = field.current;
    if (!mf || known.current === value) return;
    known.current = value;
    const { position } = mf;
    mf.setValue(value, { silenceNotifications: true });
    // What was typed before must not come back with the next key.
    inside(mf)?.flushInlineShortcutBuffer();
    if (mf.hasFocus()) mf.position = Math.min(position, mf.lastOffset);
  }, [value]);
  useLayoutEffect(() => {
    field.current!.setAttribute("aria-label", label);
    field.current!.shadowRoot?.querySelector("[part=keyboard-sink]")?.setAttribute("aria-label", label);
  }, [label]);
  useImperativeHandle(ref, () => ({
    focus(at = "end") {
      const mf = field.current;
      if (!mf) return;
      takeKeys(mf);
      if (at === "all") mf.select();
      else mf.position = at === "start" ? 0 : mf.lastOffset;
    },
  }), []);
  return (
    <div className={cn("plot-field relative min-w-0", className)} ref={host}>
      {placeholder && isBlank(value) && (
        <span className="pointer-events-none absolute inset-0 flex items-center truncate pl-0.5 text-[14px] text-faint" aria-hidden="true">
          {placeholder}
        </span>
      )}
    </div>
  );
}
