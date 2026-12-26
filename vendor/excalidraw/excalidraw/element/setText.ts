// Text with maths in it. A text element that has `$…$` in its source keeps that
// source in `text` and `originalText`, and in `typeset` how it is set: lines of
// words and finished formulas (lib/maths/lines.ts), in thousandths of the font
// size. So size, angle, colour, undo, copies and files work as for any text.
import { formulasIn, heightOf, layLines, type Typeset } from "@/lib/maths/lines";
import { holdsMaths } from "@/lib/maths/find";
import { setFormula, typesetterReady } from "@/lib/maths/load";
import { getVerticalOffset } from "../fonts";
import { getFontString } from "../utils";
import { getLineWidth, measureText } from "./textMeasurements";
import { wrapText } from "./textWrapping";
import type { ExcalidrawTextElement } from "./types";

type Laid = {
  text: string;
  width: number;
  height: number;
  typeset: Typeset | null;
};

const setLines = (
  element: ExcalidrawTextElement,
  source: string,
  maxWidth: number | undefined,
): Typeset | undefined => {
  const { fontSize, fontFamily, lineHeight, typeset } = element;
  const font = getFontString({ fontSize: 100, fontFamily });
  const up = (getVerticalOffset(fontFamily, 1, lineHeight) || 0) * 1000;
  const known =
    typeset && source === element.originalText
      ? formulasIn(typeset)
      : undefined;
  if (!known && !typesetterReady()) {
    return undefined;
  }
  const set = layLines(
    source,
    (tex, display, nth) => (known ? known.get(nth) : setFormula(tex, display)),
    {
      measure: (words) => getLineWidth(words, font) * 10,
      up,
      down: lineHeight * 1000 - up,
    },
    maxWidth === undefined ? undefined : (maxWidth / fontSize) * 1000,
  );
  // The same as before stays the same object, so that nothing has changed.
  return set && typeset && JSON.stringify(set) === JSON.stringify(typeset)
    ? typeset
    : set;
};

/**
 * What a text shows and the room it takes, wrapped to `maxWidth` if there is
 * one. Maths is set anew only when `maths` is "set", after an edit; "keep" lays
 * out what is set already, so an old drawing with a $ in it stays as it is; and
 * "source" shows what was typed.
 */
export const layOutText = (
  element: ExcalidrawTextElement,
  maxWidth: number | undefined,
  source: string,
  maths: "set" | "keep" | "source" = "keep",
): Laid => {
  if (
    maths !== "source" &&
    (maths === "set" || element.typeset) &&
    holdsMaths(source)
  ) {
    const typeset = setLines(element, source, maxWidth);
    if (typeset) {
      return {
        text: source,
        width: (typeset.w * element.fontSize) / 1000,
        height: (heightOf(typeset) * element.fontSize) / 1000,
        typeset,
      };
    }
  }
  const font = getFontString(element);
  const text =
    maxWidth === undefined ? source : wrapText(source, font, maxWidth);
  return {
    text,
    ...measureText(text, font, element.lineHeight),
    typeset: null,
  };
};
