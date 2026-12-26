import { isTextElement } from "../element";
import { newElementWith } from "../element/mutateElement";
import { layOutText } from "../element/setText";
import { KEYS } from "../keys";
import { getSelectedElements } from "../scene";
import { CaptureUpdateAction } from "../store";
import type { ExcalidrawElement } from "../element/types";
import type { AppState } from "../types";
import { register } from "./register";

/** One text whose box somebody made narrower. */
const fits = (
  elements: readonly ExcalidrawElement[],
  appState: Readonly<AppState>,
) => {
  const selectedElements = getSelectedElements(elements, appState);
  return (
    selectedElements.length === 1 &&
    isTextElement(selectedElements[0]) &&
    !selectedElements[0].autoResize
  );
};

export const actionTextAutoResize = register({
  name: "autoResize",
  predicate: fits,
  perform: (elements, appState, _, app) => {
    const selectedElements = getSelectedElements(elements, appState);

    return {
      appState,
      elements: elements.map((element) => {
        if (element.id === selectedElements[0].id && isTextElement(element)) {
          const metrics = layOutText(element, undefined, element.originalText);

          return newElementWith(element, {
            autoResize: true,
            width: metrics.width,
            height: metrics.height,
            text: metrics.text,
            typeset: metrics.typeset,
          });
        }
        return element;
      }),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  keyTest: (event, appState, elements) =>
    event.altKey &&
    !event[KEYS.CTRL_OR_CMD] &&
    !event.shiftKey &&
    event.code === "KeyW" &&
    fits(elements, appState),
});
