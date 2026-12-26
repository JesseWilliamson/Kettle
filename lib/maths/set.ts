// LaTeX to a formula in the handwriting. MathJax finds where everything goes,
// with a font of ours: its letters are as wide and high as those of Excalifont,
// so what it lays out is what is drawn. Of its drawing only places are taken.
// Large, so load it with lib/maths/load.ts and only when there is maths.
import { mathjax } from "@mathjax/src/js/mathjax.js";
import { TeX } from "@mathjax/src/js/input/tex.js";
import { liteAdaptor, type LiteAdaptor } from "@mathjax/src/js/adaptors/liteAdaptor.js";
import type { LiteElement } from "@mathjax/src/js/adaptors/lite/Element.js";
import { RegisterHTMLHandler } from "@mathjax/src/js/handlers/html.js";
import "@mathjax/src/js/input/tex/base/BaseConfiguration.js";
import "@mathjax/src/js/input/tex/ams/AmsConfiguration.js";
import "@mathjax/src/js/input/tex/boldsymbol/BoldsymbolConfiguration.js";
import "@mathjax/src/js/input/tex/cancel/CancelConfiguration.js";
import { CommonMathJaxTexFontMixin } from "@mathjax/mathjax-tex-font/js/common.js";
import { SvgFontData } from "@mathjax/src/js/output/svg/FontData.js";
import { MmlMath } from "@mathjax/src/js/core/MmlTree/MmlNodes/math.js";
import { Mistake } from "@/lib/diagram/expression";
import { checked } from "./check";
import type { Formula } from "./formula";
import { FRAME } from "./frame";
import { HAND } from "./hand";
import { accents, boxOf, UPRIGHT } from "./letters";
import { Places } from "./output";
import { AXIS, PEN, SHAPES, SIGNS } from "./signs";

/** What MathJax adds above and below the box of something stretched sideways. */
const EDGE = 70;
/** How much thicker the outline of a letter that isn't ours gets. */
const THICKER = 22;

const frame = JSON.parse(FRAME);
const Base = CommonMathJaxTexFontMixin(SvgFontData as never) as unknown as typeof SvgFontData & { defaultParams: object };
class HandFont extends Base {
  static override NAME = "Hand";
  static override defaultChars = frame.chars;
  static override defaultDelimiters = frame.delimiters;
  static override defaultParams = { ...Base.defaultParams, axis_height: AXIS / 1000, x_height: 0.4, num1: 0.75, num2: 0.5, num3: 0.5, denom1: 0.76, denom2: 0.5, sup1: 0.46, sup2: 0.42, sup3: 0.36, sub1: 0.18, sub2: 0.26 };
}

// --- MathJax ----------------------------------------------------------------------
const adaptor: LiteAdaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
// Small letters a little bigger than a book's: a label is small already.
MmlMath.defaults.scriptsizemultiplier = 0.78;
class Refused extends Error {}
const places = new Places(HandFont);
const typesetter = mathjax.document("", {
  InputJax: new TeX({
    packages: ["base", "ams", "boldsymbol", "cancel"],
    maxBuffer: 5000,
    formatError: (_: unknown, e: Error) => {
      throw new Refused(e.message);
    },
  }),
  OutputJax: places,
});

// --- from its drawing to letters and strokes ----------------------------------------
/** Thousandths, y upwards as in the drawing. */
type At = { x: number; y: number; k: number };
const kindOf = (node: LiteElement) => adaptor.kind(node);
const numbersIn = (text: string | null) => (text?.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g) ?? []).map(Number);

function placed(node: LiteElement, at: At): At {
  let { x, y, k } = at;
  for (const [, name, inside] of (adaptor.getAttribute(node, "transform") ?? "").matchAll(/(\w+)\(([^)]*)\)/g)) {
    const [a, b = 0] = numbersIn(inside);
    if (name === "translate") [x, y] = [x + a * k, y + b * k];
    else if (name === "scale") k *= a;
  }
  return { x, y, k };
}
/** A path of ours or of MathJax, at a place. `flip` is for one with y upwards. */
function moved(path: string, { x, y, k }: At, flip = false) {
  let i = 0;
  let horizontal = false;
  return path.replace(/[A-Za-z]|-?\d+(?:\.\d+)?/g, (v) => {
    if (/[A-Za-z]/.test(v)) {
      [i, horizontal] = [v === "V" ? 1 : 0, v === "H"];
      return v;
    }
    const value = horizontal || i++ % 2 === 0 ? x + Number(v) * k : -y + (flip ? -1 : 1) * Number(v) * k;
    return (/^-/.test(String(Math.round(value))) ? "" : " ") + Math.round(value);
  }).replace(/([A-Za-z]) /g, "$1");
}

function drawingOf(root: LiteElement): Formula {
  const letters: number[] = [];
  const bold: number[] = [];
  const pens = new Map<number, string>();
  const shapes: [number, string][] = [];
  let [up, down, right] = [0, 0, 0];
  const reach = (x: number, top: number, bottom: number) => {
    [up, down, right] = [Math.max(up, -top), Math.max(down, bottom), Math.max(right, x)];
  };
  const pen = (path: string, k: number) => {
    const thick = Math.round(PEN * k);
    pens.set(thick, (pens.get(thick) ?? "") + path);
    const { left: _, right: r, top, bottom } = boxOf(path);
    reach(r + thick / 2, bottom - thick / 2, top + thick / 2);
  };
  const letter = (code: number, heavy: boolean, { x, y, k }: At) => {
    if (!HAND[code]) {
      pen(moved(SIGNS[code][1], { x, y, k }), heavy ? k * 1.6 : k);
      return;
    }
    (heavy ? bold : letters).push(code, Math.round(x), Math.round(-y), Math.round(k * 1000));
    const [, [, bottom, r, top]] = HAND[code];
    reach(x + r * k, -y - top * k, -y - bottom * k);
  };
  /** A ruled line, as a hand draws it: nearly straight. */
  const rule = (x0: number, x1: number, y: number, k: number) => {
    const long = x1 - x0;
    const turn = Math.sin(long * 0.7 + x0 * 0.31 + y * 0.17);
    const off = Math.min(13, long * 0.01) * turn;
    pen(`M${Math.round(x0)} ${Math.round(-y + off)}Q${Math.round(x0 + long * 0.45)} ${Math.round(-y - off * 1.4)} ${Math.round(x1)} ${Math.round(-y - off * 0.6)}`.replace(/ -/g, "-"), Math.max(k, 0.8));
  };
  const visit = (node: LiteElement, above: At, inside: string) => {
    const kind = kindOf(node);
    if (kind === "#text" || kind === "#comment") return;
    const at = placed(node, above);
    const n = (name: string) => Number(adaptor.getAttribute(node, name) ?? 0);
    if (kind === "path") {
      const d = (adaptor.getAttribute(node, "d") ?? "").replace(/^M(?==)|Z$/g, "");
      const code = parseInt(adaptor.getAttribute(node, "data-c") ?? "0", 16);
      if (!d) return;
      const [which, ...values] = d.split(" ");
      const v = values.map(Number);
      if (which === "=l") letter(v[0], !!v[1], at);
      else if (which === "=a") {
        letter(v[0], false, at);
        const [width, [, , , top]] = HAND[v[0]];
        pen(moved(accents[v[1]], { x: at.x + (width / 2) * at.k, y: at.y + (v[1] === 0x327 ? 0 : top + 40) * at.k, k: at.k }), at.k);
      } else if (which === "=s") pen(moved(SHAPES[code === 0x20d7 ? 0x2192 : code]({ left: v[0], right: v[1], top: -v[2], bottom: -v[3] }), at), at.k);
      else {
        shapes.push([Math.round(THICKER * at.k), moved(d, at, true)]);
        const box = boxOf(d);
        reach(at.x + box.right * at.k, -at.y - box.top * at.k, -at.y - box.bottom * at.k);
      }
    } else if (kind === "svg") {
      // Something stretched: one path, and the box it fills.
      const path = adaptor.childNodes(node)[0] as LiteElement;
      const code = parseInt(adaptor.getAttribute(path, "data-c") ?? "0", 16);
      const same = ({ 0x2013: 0xaf, 0x2225: 0x2016, 0x2223: 0x7c } as Record<number, number>)[code] ?? code;
      const v = numbersIn((adaptor.getAttribute(path, "d") ?? "").slice(3));
      const half = PEN / 2;
      const [top, bottom] = [n("y") + n("height"), n("y")];
      if (!SHAPES[same]) throw new Mistake("That formula can’t be drawn. Write it more simply.");
      if (UPRIGHT.includes(code)) pen(moved(SHAPES[same]({ left: v[0], right: v[1], top: half - top, bottom: -bottom - half }), at), at.k);
      else if (same === 0xaf) rule(at.x + (n("x") + half) * at.k, at.x + (n("x") + n("width") - half) * at.k, at.y + ((top + bottom) / 2) * at.k, at.k);
      else pen(moved(SHAPES[same]({ left: n("x") + half, right: n("x") + n("width") - half, top: EDGE - top + half, bottom: -bottom - EDGE - half }), at), at.k);
    } else if (kind === "rect") {
      const [x, y, w, h] = [n("x"), n("y"), n("width"), n("height")];
      if (adaptor.getAttribute(node, "fill") === "none") {
        const [a, b, c, d] = [at.x + x * at.k, at.x + (x + w) * at.k, at.y + y * at.k, at.y + (y + h) * at.k].map(Math.round);
        pen(`M${a} ${-c}L${b} ${-c}L${b} ${-d}L${a} ${-d}Z`, at.k);
      } else if (w > h) rule(at.x + (x + (inside === "msqrt" || inside === "mroot" ? 0 : PEN / 2)) * at.k, at.x + (x + w - PEN / 2) * at.k, at.y + (y + h / 2) * at.k, at.k);
    } else if (kind === "line") {
      const [a, b, c, d] = [at.x + n("x1") * at.k, at.y + n("y1") * at.k, at.x + n("x2") * at.k, at.y + n("y2") * at.k].map(Math.round);
      pen(`M${a} ${-b}L${c} ${-d}`, at.k);
    } else if (kind === "g" || kind === "a") {
      const own = adaptor.getAttribute(node, "data-mml-node") ?? inside;
      for (const child of adaptor.childNodes(node) as LiteElement[]) visit(child, at, own);
    } else throw new Mistake("That formula can’t be drawn. Write it more simply.");
  };
  for (const g of adaptor.childNodes(root) as LiteElement[]) visit(g, { x: 0, y: 0, k: 1 }, "");
  reach(places.size.w, -places.size.up, places.size.down);
  if (![right, up, down].every(Number.isFinite)) throw new Mistake("That formula can’t be drawn. Write it more simply.");
  return {
    w: Math.round(right), up: Math.round(up), down: Math.round(down),
    ...(letters.length ? { letters } : {}),
    ...(bold.length ? { bold } : {}),
    ...(pens.size ? { strokes: [...pens] } : {}),
    ...(shapes.length ? { shapes } : {}),
  };
}

const MOST = { w: 45_000, h: 30_000 };
const made = new Map<string, Formula>();
/** Sets one formula. Throws a Mistake that says what is wrong with it. */
export function setFormula(source: string, display = false): Formula {
  const key = (display ? "$$" : "$") + source;
  const before = made.get(key);
  if (before) return before;
  const tex = checked(source);
  let formula: Formula;
  try {
    formula = drawingOf(typesetter.convert(tex, { display, em: 1, ex: 0.4, containerWidth: 1e5 }) as LiteElement);
  } catch (e) {
    if (e instanceof Mistake) throw e;
    if (!(e instanceof Refused)) console.error("maths", e);
    throw new Mistake(`$${source.trim().slice(0, 60)}$: ${e instanceof Refused ? e.message.replace(/\.?$/, ".") : "it can’t be set. Write it more simply."}`);
  }
  if (formula.w > MOST.w || formula.up + formula.down > MOST.h) throw new Mistake("That formula is too big for a picture. Show less of it.");
  if (made.size > 300) made.clear();
  made.set(key, formula);
  return formula;
}
