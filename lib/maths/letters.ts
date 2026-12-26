// The letters that MathJax lays out with: those of its TeX font, but as wide and
// high as ours, and saying which of ours each one is in the place of its path. An
// outline is kept only where the handwriting has no such letter. The result is
// frame.ts, so that the TeX font itself, 1.4 MB, is loaded nowhere.
// `npx vitest run lib/maths/letters.test.ts -u` writes it again after a change here, in signs.ts
// or in hand.ts.
import { HAND } from "./hand";
import { PEN, SAME, SHAPES, SIGNS, type Box } from "./signs";

// What MathJax takes for the path of a letter says which of ours it is:
// "=l 120 0" a letter, "=s 40 400 -720 280" a shape and the box it fills.
type Char = [h: number, d: number, w: number, more?: { p?: string; ic?: number; sk?: number }];
export type Chars = Record<string, Record<number, Char>>;
export type Delimiter = { c?: number; dir: number; sizes?: number[]; stretch?: number[]; stretchv?: number[]; HDW: number[]; hd?: number[]; min?: number };

/** Letters over which an accent isn't in the middle, by how much. */
const LEANING: Record<string, number> = { f: 0.05, d: 0.09, l: 0.02, A: 0.05, F: 0.03, J: 0.04 };
export const accents: Record<number, string> = { 0x300: "M-60-130L60-20", 0x301: "M60-130L-60-20", 0x302: "M-90-20L0-130L90-20", 0x303: "M-100-50C-50-120 0-80 20-70S70-40 100-100", 0x308: "M-72-74L-60-66M65-74L77-66", 0x30a: "M0-150C-60-150-60-40 0-40S60-150 0-150Z", 0x30c: "M-90-130L0-20L90-130", 0x327: "M10 40C60 60 40 130-40 130" };

/** Outlines worth their size: calligraphic, Fraktur and double-struck letters, and signs. */
const wanted = (variant: string, code: number) =>
  /^(fraktur|-tex-calligraphic|-tex-variant|-size\d|-(small|large)op)$/.test(variant) || (variant === "normal" && (code < 0xe000 || (code >= 0x1d49c && code < 0x1d4d0) || (code >= 0x1d504 && code < 0x1d56c)));
/** Which of our letters or signs a letter of mathematics is, and whether it is bold. */
function ours(code: number): { code: number; bold: boolean } | undefined {
  // Script, Fraktur and double-struck ones are letters of their own.
  if ((code >= 0x1d49c && code < 0x1d5a0) || (code >= 0x210a && code <= 0x2138 && ![0x210e, 0x210f, 0x2113, 0x2126].includes(code) && !SIGNS[code])) return;
  const bold = (code >= 0x1d400 && code < 0x1d434) || (code >= 0x1d468 && code < 0x1d49c) || (code >= 0x1d6a8 && code < 0x1d6e2) || (code >= 0x1d71c && code < 0x1d756) || (code >= 0x1d7ce && code < 0x1d7d8);
  const plain = SIGNS[code] || HAND[code] ? code : String.fromCodePoint(code).normalize("NFKC").codePointAt(0)!;
  const same = SAME[plain] ?? plain;
  return SIGNS[same] || HAND[same] ? { code: same, bold } : undefined;
}
/** The box around the outline of a letter of MathJax's own. */
export function boxOf(path: string): Box {
  const v = (path.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const [xs, ys] = [v.filter((_, i) => i % 2 === 0), v.filter((_, i) => i % 2)];
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.max(...ys), bottom: Math.min(...ys) };
}
const shape = (path: string) => {
  const { left, right, top, bottom } = boxOf(path);
  const half = PEN / 2;
  return `=s ${left + half} ${right - half} ${top - half} ${bottom + half}`;
};
export function lettersOf(from: Chars): Chars {
  const out: Chars = {};
  for (const [variant, chars] of Object.entries(from)) {
    const sized = /^-(smallop|largeop|size)/.test(variant);
    const own = /calligraphic|fraktur|oldstyle/.test(variant);
    out[variant] = {};
    for (const [key, char] of Object.entries(chars)) {
      const code = Number(key);
      const [h, d, w, more = {}] = char;
      const known = own ? undefined : ours(code);
      if (more.p && SHAPES[code] && (sized || !HAND[code])) out[variant][code] = [h, d, w, { ...more, p: shape(more.p) }];
      else if (known && !sized) {
        const letter = HAND[known.code];
        const box = letter?.[1] ?? inkOf(SIGNS[known.code][1]);
        const bold = known.bold || /^bold/.test(variant) ? 1 : 0;
        out[variant][code] = [box[3] / 1000, -box[1] / 1000, (letter ?? SIGNS[known.code])[0] / 1000, { p: `=l ${known.code} ${bold}`, sk: LEANING[String.fromCodePoint(known.code)] ?? 0 }];
      } else if (!more.p || wanted(variant, code)) out[variant][code] = char;
    }
  }
  // Letters with an accent, for words in \text.
  for (let code = 0xc0; code < 0x180; code++) {
    const [letter, accent, more] = String.fromCodePoint(code).normalize("NFD");
    const [base, mark] = [HAND[letter.codePointAt(0)!], accent?.codePointAt(0)];
    if (HAND[code]) out.normal[code] = [HAND[code][1][3] / 1000, -HAND[code][1][1] / 1000, HAND[code][0] / 1000, { p: `=l ${code} 0` }];
    else if (base && mark && accents[mark] && !more) out.normal[code] = [base[1][3] / 1000 + 0.2, -base[1][1] / 1000, base[0] / 1000, { p: `=a ${letter.codePointAt(0)} ${mark}` }];
  }
  out.normal[0x20ac] ??= [0.7, 0, HAND[0x20ac][0] / 1000, { p: "=l 8364 0" }];
  out.normal[0x20] = [0, 0, 0.3];
  // What is stretched all the way: one shape for the whole.
  for (const code of UPRIGHT) out["-size4"][code] ??= [0.75, 0.25, 0.35, { p: "=s 120 230 750 -250" }];
  for (const [code, h, d] of LYING) out["-size4"][code] = [h, d, 0.5, { p: "=s 0 500 0 0" }];
  // Over one letter: as wide as a letter, and as clear as its other strokes.
  for (const [code, left, right] of [[0x20d7, 0, 500], [0x2c6, 90, 410], [0x2c7, 90, 410], [0x2dc, 65, 435], [0xaf, 80, 420]] as const) out.normal[code] = [0.72, -0.5, 0.5, { p: `=s ${left} ${right} 680 540` }];
  return out;
}
function inkOf(path: string) {
  const { left, right, top, bottom } = boxOf(path);
  return [left - PEN / 2, -top - PEN / 2, right + PEN / 2, -bottom + PEN / 2] as const;
}
export const UPRIGHT = [0x28, 0x29, 0x5b, 0x5d, 0x7b, 0x7d, 0x7c, 0x2016, 0x2225, 0x2223, 0x2308, 0x2309, 0x230a, 0x230b, 0x221a];
/** With their height over the foot of their line, and their depth. */
const LYING = [[0xaf, 0.59, -0.544], [0x2013, 0.285, -0.248], [0x2190, 0.511, 0.011], [0x2192, 0.511, 0.011], [0x2194, 0.511, 0.011], [0x23de, 0.3, 0], [0x23df, 0.3, 0]] as const;
export function stretched(from: Record<number, Delimiter>): Record<number, Delimiter> {
  const out = { ...from };
  for (const code of UPRIGHT) out[code] = { ...from[code], stretch: [0, code], stretchv: [0, 0] };
  for (const code of [0xaf, 0x2013]) out[code] = { ...from[code], stretch: [0, code], stretchv: [0, 0] };
  for (const code of [0x2190, 0x2192, 0x2194]) out[code] = { ...from[code], sizes: [], stretch: [0, code], stretchv: [0, 0], min: 0.4 };
  for (const code of [0x23de, 0x23df]) out[code] = { ...from[code], sizes: [], stretch: [0, code], stretchv: [0, 0], min: 0.5, HDW: [0.3, 0, 0.5], hd: [0.3, 0] };
  // The same bars under other names.
  for (const [code, d] of Object.entries(from)) if (d.c && out[d.c]) out[Number(code)] = { ...out[d.c], c: d.c };
  return out;
}

