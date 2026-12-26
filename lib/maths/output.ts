// What drives MathJax's layout. Its own SVG output does the same and more, but
// brings a font of 1.4 MB along; this one takes only the font it is given.
import { CommonOutputJax } from "@mathjax/src/js/output/common.js";
import { SvgWrapperFactory } from "@mathjax/src/js/output/svg/WrapperFactory.js";
import type { LiteElement } from "@mathjax/src/js/adaptors/lite/Element.js";
import { Mistake } from "@/lib/diagram/expression";

type Wrapper = { getOuterBBox(): { w: number; h: number; d: number }; toSVG(parents: LiteElement[]): void };
/** The types of the base class name twelve classes of its SVG output; here it is only started. */
const Base = CommonOutputJax as unknown as new (options: object, factory: unknown, font: unknown) => {
  container: LiteElement;
  options: Record<string, unknown>;
  html(kind: string, properties: object, children: LiteElement[], namespace?: string): LiteElement;
  adaptor: { append(parent: LiteElement, child: LiteElement): LiteElement };
};

export class Places extends Base {
  static NAME = "SVG";
  static OPTIONS = { ...CommonOutputJax.OPTIONS, fontCache: "none", blacker: 0 };
  /** What the wrappers write to for things wider than their line, which there are none of here. */
  minwidth = 0;
  shift = 0;
  /** In thousandths: how wide, how far above the foot of the line and how far below. */
  size = { w: 0, up: 0, down: 0 };

  constructor(font: unknown) {
    super({ fontData: font, linebreaks: { inline: false } }, SvgWrapperFactory, font);
  }
  get forceInlineBreaks() {
    return false;
  }
  getInitialScale() {
    return 1;
  }
  svg(kind: string, properties = {}, children: LiteElement[] = []) {
    return this.html(kind, properties, children, "http://www.w3.org/2000/svg");
  }
  processMath(wrapper: Wrapper, parent: LiteElement) {
    this.container = parent;
    const { w, h, d } = wrapper.getOuterBBox();
    this.size = { w: w * 1000, up: h * 1000, down: d * 1000 };
    wrapper.toSVG([this.adaptor.append(parent, this.svg("g"))]);
  }
  unknownText(text: string): never {
    throw new Mistake(`“${text}” can’t be set in a formula. Write it outside the $ signs.`);
  }
}
