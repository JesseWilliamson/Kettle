// Text in a diagram: words, $maths$ and live values as {{expression}} or
// {{expression|decimals}}. A live value keeps its number of decimals, and in a
// note its width too, so that a formula holds still while it changes.
import katex from "katex";
import { compile, Mistake, namesIn, parse, type Compiled, type Memory, type Scope } from "./expression";

const LIVE = /\{\{([^{}]+)\}\}/g;
type Live = { run: Compiled["run"]; cost: number; source: string; decimals?: number; /** Digits before the point, at most. */ digits: number; largest: number; /** Decimals that write every value seen in full, at most 3. */ needed: number };
type Part = string | Live;
export type Text = { segments: { math: boolean; display: boolean; parts: Part[] }[]; live: Live[]; steady: boolean };
export type Filled = { html: string; plain: string };

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
function split(source: string) {
  const out: { math: boolean; display: boolean; text: string }[] = [];
  let from = 0;
  for (const m of source.matchAll(/\$\$([^$]+)\$\$|\$([^$]+)\$/g)) {
    if (m.index > from) out.push({ math: false, display: false, text: source.slice(from, m.index) });
    out.push({ math: true, display: m[1] !== undefined, text: m[1] ?? m[2] });
    from = m.index + m[0].length;
  }
  if (from < source.length) out.push({ math: false, display: false, text: source.slice(from) });
  if (out.some((s) => !s.math && s.text.includes("$"))) throw new Mistake("A $ is missing its partner.");
  return out;
}
const liveIn = (body: string) => /^(.*?)(?:\|\s*(\d))?$/s.exec(body)!;

/** The names a text's live values use. */
export const namesInText = (source: string) => [...source.matchAll(LIVE)].flatMap((m) => [...namesIn(parse(liveIn(m[1])[1]))]);

export function readText(source: string, scope: Scope, steady = false): Text {
  const live: Live[] = [];
  const segments = split(source).map(({ math, display, text }) => {
    const parts: Part[] = [];
    let from = 0;
    const lone = !math && /\{[^{}]*\}/.exec(text.replace(LIVE, ""));
    if (lone) throw new Mistake(`“${lone[0]}” shows as it is. Write a live value as {${lone[0]}}.`);
    for (const m of text.matchAll(LIVE)) {
      const [, expr, decimals] = liveIn(m[1]);
      const { run, cost } = compile(parse(expr), scope);
      const one: Live = { run, cost, source: expr.trim(), ...(decimals ? { decimals: Number(decimals) } : {}), digits: 1, largest: 0, needed: 0 };
      live.push(one);
      parts.push(text.slice(from, m.index), one);
      from = m.index + m[0].length;
    }
    parts.push(text.slice(from));
    return { math, display, parts };
  });
  return { segments, live, steady };
}

const isExact = (v: number, decimals: number) => Math.abs(Number(v.toFixed(decimals)) - v) <= 1e-6 * Math.max(1, Math.abs(v));
const exactly = (v: number) => [0, 1, 2].find((d) => isExact(v, d)) ?? 3;
const decimalsOf = (l: Live) => l.decimals ?? Math.min(l.needed, l.largest >= 1000 ? 0 : l.largest >= 100 ? 1 : l.largest >= 1 ? 2 : 3);
/** Learns from the values a text can have how to write them. */
export function observe(text: Text, memory: Memory) {
  for (const l of text.live) {
    const v = Math.abs(l.run(memory));
    if (!Number.isFinite(v)) continue;
    l.largest = Math.max(l.largest, v);
    l.needed = Math.max(l.needed, exactly(v));
    l.digits = Math.max(l.digits, String(Math.floor(v + 0.5)).length);
  }
}

type Shown = { text: string; negative: boolean; rounded: boolean; pad: number };
function show(l: Live, memory: Memory, steady: boolean): Shown | undefined {
  const v = l.run(memory);
  if (!Number.isFinite(v)) return undefined;
  const most = decimalsOf(l);
  // A label is short: 6 m, not 6.0 m, unless the decimals were asked for.
  const text = Math.abs(v).toFixed(steady || l.decimals !== undefined ? most : Math.min(most, exactly(v)));
  return {
    text,
    negative: v < 0 && Number(text) !== 0,
    rounded: !isExact(Math.abs(v), text.split(".")[1]?.length ?? 0),
    pad: steady ? Math.min(2, Math.max(0, l.digits - text.split(".")[0].length)) : 0,
  };
}
const RELATION = /(?<![\\<>:!=])=/g;

function fillMath(parts: Part[], memory: Memory, steady: boolean) {
  let out = "";
  // Text between two “=” signs, and whether it holds a rounded number.
  const rounded = [false];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (typeof part === "string") {
      out += part.replace(RELATION, () => (rounded.push(false), "\u0000"));
      continue;
    }
    const n = show(part, memory, steady);
    if (!n) {
      out += "\\text{undefined}";
      continue;
    }
    if (n.rounded) rounded[rounded.length - 1] = true;
    const before = /([+-])\s*$/.exec(out);
    const next = parts[i + 1];
    let sign = "";
    if (n.negative && before) {
      // “+ −2” reads as “− 2”, and “− −2” as “+ 2”, or as “2” at the start.
      const ahead = out.slice(0, before.index);
      const starts = /(^|[\u0000({,]|\\(left\(|approx|cdot|times))\s*$/.test(ahead);
      out = ahead + (before[1] === "+" ? "-" : starts ? "" : "+");
    } else if (n.negative) sign = "-";
    const number = "\\phantom{0}".repeat(n.pad) + sign + n.text;
    const wrap = sign && (/(\\cdot|\\times|[\w)])\s*$/.test(out) || (typeof next === "string" && /^\s*\^/.test(next)));
    out += wrap ? `{(${number})}` : `{${number}}`;
  }
  let at = 0;
  return out.replace(/\u0000/g, () => (at++, rounded[at - 1] || rounded[at] ? "\\approx " : "="));
}
/** The text as it reads now, as HTML and in words. */
export function fill(text: Text, memory: Memory, strict = false): Filled {
  let html = "";
  let plain = "";
  for (const { math, display, parts } of text.segments) {
    if (math) {
      const tex = fillMath(parts, memory, text.steady);
      html += katex.renderToString(tex, { throwOnError: strict, displayMode: display, trust: false, maxSize: 10, maxExpand: 200, strict: "ignore", output: "html" });
      plain += spoken(tex);
      continue;
    }
    const words = parts
      .map((p) => {
        if (typeof p === "string") return p;
        const n = show(p, memory, text.steady);
        return n ? " ".repeat(n.pad) + (n.negative ? "−" : "") + n.text : "undefined";
      })
      .join("");
    html += escape(words).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    plain += words.replaceAll("**", "");
  }
  return { html, plain: plain.replace(/\s+/g, " ").trim() };
}
/** Simple TeX as words, for a screen reader. */
function spoken(tex: string) {
  return tex
    .replace(/\\phantom\{0\}/g, "")
    .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "($1)/($2)")
    .replace(/\\sqrt\s*\{([^{}]*)\}/g, "square root of ($1)")
    .replace(/\\approx/g, "≈").replace(/\\(cdot|times)/g, "×").replace(/\\(le|leq)\b/g, "≤").replace(/\\(ge|geq)\b/g, "≥")
    .replace(/\\circ/g, "°")
    .replace(/\\(text|mathrm|mathbf|operatorname|left|right|quad|qquad|,|;|!|:)/g, " ")
    .replace(/\\([a-zA-Z]+)/g, "$1")
    .replace(/\^\s*\{?\s*2\b\}?/g, " squared")
    .replace(/[{}\\]/g, "")
    .replace(/-/g, "−");
}
/** Text without live values, such as a control's label. */
export function typeset(source: string, strict = false): Filled {
  try {
    return fill(readText(source, { get: () => undefined, slot: () => 0 }), [], strict);
  } catch (e) {
    if (strict) throw e;
    return { html: escape(source), plain: source };
  }
}
