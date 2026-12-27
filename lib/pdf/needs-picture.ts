// Which pages are read from their picture. The letters of a formula come out
// of a PDF in some order without their fractions, roots and heights; a scan has
// no letters at all. Every other page stays text, which costs nothing.
import type { RawPage, Segment } from "./layout";

/** What the text of a page would lose. */
export type Why = "formulas" | "scan" | "unreadable" | "drawing";

/** Fonts made for formulas: TeX's, Word's, and those of browsers and editors. */
const MATHS_FONT = /cm(?:mi|sy|ex|bsy|mib)\d|ms[ab]m\d|eu[fsre][mb]\d|(?:lm|latinmodern)math|lmmathitalic|lmmathsymbols|lmmathextension|cambria-?math|stix.*math|xits.*math|asana.*math|dejavu.*math|libertinus.*math|(?:tex|new)gyre.*math|katex_(?:math|main-ital|ams|size|cal|frak|scr)|mathjax_|mjx|mtmi|mtsy|mtex|euclid(?:symbol|extra|math)|mathematicalpi|mathtype|mt-?extra|txsy|txex|txmi|pxsy|pxex|pxmi|rsfs|esint|stmary|wasy\d|symbol(?:mt|std|proportional|bt)?$|firamath|garamond-?math/i;
/** Signs those fonts have that running text uses too. */
const PLAIN = /[\s\d•·∙◦*†‡§¶©®™°–—−\-→←⇒➢■□▪▫○●◆✓,.:;()[\]{}<>/|+=±×~]/gu;
const OPERATORS = /[∫∬∭∮∑∏∐√∛∂∇∞∈∉⊂⊆⊃⊇∪∩∀∃∄⊗⊕⟨⟩⌊⌋⌈⌉≤≥≠≈≡≅∝∼⊥∥∧∨¬⇔↦ℝℕℤℚℂ]|[⎛-⎱]|[\u{1d400}-\u{1d7ff}]/gu;
/** Private use, and what stands for a letter nobody knows. Bullets aside. */
const NONSENSE = /[--�]|(?![\n\t])\p{Cc}/gu;
const count = (text: string, what: RegExp) => text.match(what)?.length ?? 0;

export function needsPicture(page: RawPage, segments: Segment[], body: number): Why | undefined {
  const text = page.runs.map((r) => r.text).join(" ");
  const letters = text.replace(/\s/g, "").length;
  const area = page.width * page.height;
  const pictures = Math.min(1, page.images.reduce((n, b) => n + b.width * b.height, 0) / area);
  if (letters < 120 && pictures > 0.4) return "scan";
  // A scan with letters recognised by the scanner, laid over it unseen.
  if (page.hidden > 0.7 * letters && letters > 0 && pictures > 0.4) return "scan";
  if (!letters) return page.outlines >= 60 ? "unreadable" : undefined;

  if (page.sideways) return "unreadable";
  const nonsense = count(text.replace(/[]/g, ""), NONSENSE);
  if (nonsense >= 12 && nonsense > 0.02 * letters) return "unreadable";
  // Letters without a table of what they mean come out as others: words without vowels.
  const words = text.match(/\b[a-z]{4,}\b/gi) ?? [];
  if (words.length > 40 && words.filter((w) => !/[aeiouyäöüáéíóúàèìòùâêîôûå]/i.test(w)).length > 0.4 * words.length) return "unreadable";

  let maths = 0;
  for (const r of page.runs) {
    const own = r.text.replace(PLAIN, "");
    if (own && MATHS_FONT.test(r.font)) maths += [...own].length;
    else maths += 2 * count(r.text, OPERATORS);
    // The parts of tall brackets and roots mean nothing one by one.
    if (/(?:cm|tx|px)ex\d*|size[34]|extension/i.test(r.font)) maths += 4;
  }
  if (maths >= 10) return "formulas";
  // Formulas in the running text as pictures, or as outlines.
  const small = page.images.filter((b) => b.height < 3.5 * body && b.height > 0.5 * body && b.width < 0.6 * page.width).length;
  if (small >= 4 || page.outlines >= 30) return segments.length > 5 && page.outlines < 1500 ? "formulas" : "drawing";

  // The words in a diagram or a chart, which mean something only where they are.
  if (page.paths >= 12 || pictures > 0.1) {
    const loose = segments.filter(
      (s) => s.text.length < 14 && !segments.some((o) => o !== s && Math.abs(o.y - s.y) < 0.3 * s.size && Math.min(Math.abs(o.x0 - s.x1), Math.abs(s.x0 - o.x1)) < 6 * s.size) && !segments.some((o) => o !== s && Math.abs(o.x0 - s.x0) < 2 && Math.abs(o.y - s.y) < 1.8 * s.size),
    ).length;
    if (loose >= 8) return "drawing";
  }
}
