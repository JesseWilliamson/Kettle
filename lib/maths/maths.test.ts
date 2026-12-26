import { describe, expect, test } from "vitest";
import { Mistake } from "@/lib/diagram/expression";
import { LIMITS } from "./check";
import { holdsMaths, partsOf } from "./find";
import { Formula } from "./formula";
import { alone, formulasIn, heightOf, layLines, Typeset } from "./lines";
import { setFormula } from "./set";

const wrong = (tex: string) => {
  try {
    setFormula(tex);
  } catch (e) {
    if (e instanceof Mistake) return e.message;
    throw e;
  }
  return "";
};

describe("where the maths is", () => {
  test("money isn't maths", () => {
    for (const text of ["$5 and $6", "from $5 to $10", "a $ sign", "$ x $"]) expect(holdsMaths(text)).toBe(false);
  });
  test("in a line, and by itself", () => {
    expect(partsOf("so $x$ and $$y^2$$.")).toEqual([
      { text: "so " },
      { tex: "x", display: false, source: "$x$" },
      { text: " and " },
      { tex: "y^2", display: true, source: "$$y^2$$" },
      { text: "." },
    ]);
  });
});

describe("a formula", () => {
  test("is finished, small, and says how big it is", () => {
    for (const tex of ["\\frac{1}{2}", "\\sqrt[3]{x+1}", "\\sum_{n=1}^{\\infty} n", "\\int_0^1 x\\,dx", "\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}", "\\vec{F}", "\\hat{x}", "\\begin{aligned} a &= b \\\\ &= c \\end{aligned}", "\\alpha\\Omega", "30^\\circ", "\\text{speed of light}", "\\mathbb{R}", "\\mathcal{L}", "x²₁", "\\overbrace{a+b}^{c}"]) {
      const f = setFormula(tex, true);
      expect(Formula.parse(f)).toEqual(f);
      expect(f.w).toBeGreaterThan(0);
      // Every letter lies in the box it says it takes.
      for (const list of [f.letters ?? [], f.bold ?? []])
        for (let i = 0; i < list.length; i += 4) {
          expect(list[i + 1]).toBeGreaterThan(-60);
          expect(list[i + 1]).toBeLessThan(f.w);
          expect(list[i + 2]).toBeGreaterThan(-f.up - 1);
          expect(list[i + 2]).toBeLessThan(f.down + 1);
        }
    }
  });
  test("a fraction is higher than its letters, and higher still by itself", () => {
    const [x, inLine, by] = [setFormula("x"), setFormula("\\frac{1}{2}"), setFormula("\\frac{1}{2}", true)];
    const high = (f: Formula) => f.up + f.down;
    expect(high(inLine)).toBeGreaterThan(high(x) * 1.5);
    expect(high(by)).toBeGreaterThan(high(inLine));
  });
  test("the same source always gives the same", () => {
    expect(setFormula("\\frac{a}{b}")).toEqual(setFormula(" \\frac{a}{b}"));
  });
});

describe("LaTeX isn't trusted", () => {
  test("nothing that links, loads, defines, styles or runs", () => {
    for (const tex of [
      "\\href{javascript:alert(1)}{x}", "\\url{http://x}", "\\includegraphics{x}", "\\require{html}", "\\htmlClass{a}{x}", "\\class{a}{x}", "\\style{color:red}{x}", "\\cssId{a}{x}", "\\unicode{60}",
      "\\def\\a{\\a}\\a", "\\newcommand{\\a}{x}", "\\let\\a=b", "\\input{x}", "\\write18{ls}", "\\catcode`x=1", "\\color{red}x", "\\special{x}", "\\mmlToken{mi}{x}", "\\begin{html}x\\end{html}", "\\csname x\\endcsname", "\\rule{9em}{9em}", "\\hspace{99em}", "\\tag{1}", "\\label{a}",
    ])
      expect(wrong(tex), tex).not.toBe("");
  });
  test("markup in it stays letters", () => {
    for (const tex of ["\\text{<img src=x onerror=alert(1)>}", "<script>alert(1)</script>", "\\text{\"/><svg onload=x>}"]) {
      const f = setFormula(tex);
      expect(Formula.safeParse(f).success).toBe(true);
      expect(JSON.stringify(f)).not.toMatch(/[<>]|script|onerror/);
    }
  });
  test("no more than a formula needs", () => {
    expect(wrong("x".repeat(LIMITS.length + 1))).toMatch(/characters/);
    expect(wrong("{".repeat(40) + "x" + "}".repeat(40))).toMatch(/nested/);
    expect(wrong("\\frac{".repeat(30))).not.toBe("");
    expect(wrong("&".repeat(200))).not.toBe("");
  });
  test("the heaviest that is let through takes a moment only", () => {
    setFormula("x");
    const deep = (n: number): string => (n ? `\\sqrt{\\frac{${deep(n - 1)}}{x}}` : "x");
    const wide = "\\begin{pmatrix}" + Array(9).fill("\\frac12&\\frac12&\\sqrt2").join("\\\\") + "\\end{pmatrix}";
    const start = performance.now();
    for (const tex of [deep(5), wide, "x^{".repeat(11) + "x" + "}".repeat(11), "\\left(".repeat(40) + "x" + "\\right)".repeat(40), "\\overbrace{".repeat(10) + "x" + "}".repeat(10)]) wrong(tex);
    expect(performance.now() - start).toBeLessThan(2500);
  });
  test("any mixture is set or refused, never worse", () => {
    const pieces = ["\\frac", "{", "}", "x", "^", "_", "\\sqrt", "[", "]", "&", "\\\\", "\\left", "\\right", "(", ")", "\\begin{pmatrix}", "\\end{pmatrix}", "\\vec", "\\text{a}", "1", " ", "'", "\\sum", "\\limits", "~", "\\not", "\\overset", "|", "%", "é", "漢", "\\substack", "\\boxed", "\\hline"];
    let seed = 7;
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 1500; i++) {
      const tex = Array.from({ length: 1 + next(12) }, () => pieces[next(pieces.length)]).join("");
      let set: Formula | undefined;
      try {
        set = setFormula(tex, i % 2 === 0);
      } catch (e) {
        expect(e, tex).toBeInstanceOf(Mistake);
      }
      if (set) expect(Formula.safeParse(set).error, tex).toBeUndefined();
    }
  });
});

describe("lines of words and maths", () => {
  const hand = { measure: (s: string) => s.length * 500, up: 900, down: 350 };
  const lay = (source: string, most?: number) => layLines(source, setFormula, hand, most);
  test("stand on one foot, as high as their highest", () => {
    const set = lay("so $\\frac{1}{2}$ of\nit")!;
    expect(Typeset.parse(set)).toEqual(set);
    expect(set.lines).toHaveLength(2);
    expect(set.lines[0].up).toBeGreaterThan(900);
    expect(set.lines[1]).toEqual({ w: 1000, up: 900, down: 350, parts: [{ x: 0, text: "it" }] });
    expect(heightOf(set)).toBe(set.lines[0].up + set.lines[0].down + 1250);
  });
  test("wrap between words, never in a formula", () => {
    const set = lay("one two $a+b+c+d$ three", 3000)!;
    expect(set.lines.length).toBeGreaterThan(2);
    expect(set.lines.flatMap((l) => l.parts).filter((p) => "formula" in p)).toHaveLength(1);
  });
  test("what can't be set stays as typed; when nothing can, there is nothing to set", () => {
    const set = lay("$x$ and $\\foo$")!;
    expect(set.lines[0].parts.at(-1)).toMatchObject({ text: " and $\\foo$" });
    expect(lay("$\\frac{1}{2$")).toBeUndefined();
    expect(lay("$5 and $6")).toBeUndefined();
  });
  test("is laid out again from what is set", () => {
    const set = lay("$x$ and $\\foo$ and $y$")!;
    const known = formulasIn(set);
    expect(layLines("$x$ and $\\foo$ and $y$", (_, __, nth) => known.get(nth), hand)).toEqual(set);
  });
  test("nothing but a formula can come from a file", () => {
    const good = alone(setFormula("x"));
    expect(Typeset.safeParse(good).success).toBe(true);
    const bad = structuredClone(good) as any;
    bad.lines[0].parts[0].formula.strokes = [[80, 'M0 0"/><script>']];
    expect(Typeset.safeParse(bad).success).toBe(false);
  });
});
