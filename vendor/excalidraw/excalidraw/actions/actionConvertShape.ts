import { ROUNDNESS } from "../constants";
import { newElementWith } from "../element/mutateElement";
import { updateBoundElements } from "../element/binding";
import { getBoundTextElement, redrawTextBoundingBox } from "../element/textElement";
import type { ExcalidrawElement } from "../element/types";
import { isUsingAdaptiveRadius } from "../element/typeChecks";
import { getSelectedElements } from "../scene";
import { CaptureUpdateAction } from "../store";
import type { AppState } from "../types";
import { arrayToMap } from "../utils";
import { register } from "./register";

const SHAPES = ["rectangle", "diamond", "ellipse"] as const;
type Shape = (typeof SHAPES)[number];
const isShape = (el: ExcalidrawElement) =>
  (SHAPES as readonly string[]).includes(el.type);

/** The selected shapes, when nothing else is selected. */
const convertible = (
  elements: readonly ExcalidrawElement[],
  appState: Readonly<AppState>,
) => {
  const selected = getSelectedElements(elements, appState);
  return selected.length && selected.every((el) => isShape(el) && !el.locked)
    ? selected
    : null;
};

/** Tab makes the selected shapes the next kind, as upstream's popup does. */
export const actionConvertShape = register({
  name: "convertShape",
  predicate: (elements, appState) => !!convertible(elements, appState),
  perform: (elements, appState, value: "previous" | "next" = "next") => {
    const selected = convertible(elements, appState);
    if (!selected) {
      return false;
    }
    const step = value === "previous" ? SHAPES.length - 1 : 1;
    const type =
      SHAPES[(SHAPES.indexOf(selected[0].type as Shape) + step) % SHAPES.length];
    const changed = new Set(selected.map((el) => el.id));
    const next = elements.map((el) => {
      if (changed.has(el.id)) {
        return newElementWith(el, {
          type,
          roundness: el.roundness && {
            type: isUsingAdaptiveRadius(type)
              ? ROUNDNESS.ADAPTIVE_RADIUS
              : ROUNDNESS.PROPORTIONAL_RADIUS,
          },
        } as Partial<typeof el>);
      }
      // the text inside is laid out again below, on a copy
      return el.type === "text" && el.containerId && changed.has(el.containerId)
        ? newElementWith(el, {}, true)
        : el;
    });
    const map = arrayToMap(next) as Parameters<typeof updateBoundElements>[1];
    for (const el of next) {
      if (changed.has(el.id)) {
        const text = getBoundTextElement(el, map);
        if (text) {
          redrawTextBoundingBox(text, el, map, false);
        }
        updateBoundElements(
          el as Parameters<typeof updateBoundElements>[0],
          map,
        );
      }
    }
    return {
      elements: next,
      appState,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
});
