import rough from "roughjs/bin/rough";
import type {
  ExcalidrawFrameLikeElement,
  NonDeletedExcalidrawElement,
  NonDeletedSceneElementsMap,
} from "../element/types";
import type { Bounds } from "../element/bounds";
import { getCommonBounds } from "../element/bounds";
import { arrayToMap, distance, toBrandedType } from "../utils";
import type { AppState } from "../types";
import { DEFAULT_EXPORT_PADDING } from "../constants";
import { getDefaultAppState } from "../appState";
import { getElementsOverlappingFrame, getRootElements } from "../frame";
import type { RenderableElementsMap } from "./types";
import { syncInvalidIndices } from "../fractionalIndex";
import { renderStaticScene } from "../renderer/staticScene";
import { Fonts } from "../fonts";
import { withColors } from "@/lib/draw/palette";
import { loadPainter } from "@/lib/maths/load";

const getFrameRenderingConfig = (
  exportingFrame: ExcalidrawFrameLikeElement | null,
  frameRendering: AppState["frameRendering"] | null,
): AppState["frameRendering"] => {
  frameRendering = frameRendering || getDefaultAppState().frameRendering;
  return {
    enabled: exportingFrame ? true : frameRendering.enabled,
    outline: exportingFrame ? false : frameRendering.outline,
    name: exportingFrame ? false : frameRendering.name,
    clip: exportingFrame ? true : frameRendering.clip,
  };
};

export const exportToCanvas = async (
  elements: readonly NonDeletedExcalidrawElement[],
  appState: Pick<AppState, "exportScale"> & Partial<AppState>,
  {
    exportBackground,
    exportPadding = DEFAULT_EXPORT_PADDING,
    viewBackgroundColor,
    exportingFrame,
    colors,
  }: {
    exportBackground: boolean;
    exportPadding?: number;
    viewBackgroundColor: string;
    exportingFrame?: ExcalidrawFrameLikeElement | null;
    /** the colours to paint with, whatever the theme on screen is */
    colors: Record<string, string>;
  },
  createCanvas: (
    width: number,
    height: number,
  ) => { canvas: HTMLCanvasElement; scale: number } = (width, height) => {
    const canvas = document.createElement("canvas");
    canvas.width = width * appState.exportScale;
    canvas.height = height * appState.exportScale;
    return { canvas, scale: appState.exportScale };
  },
  loadFonts: () => Promise<void> = async () => {
    await Fonts.loadElementsFonts(elements);
  },
) => {
  // Copies, as shapes are cached by element: the ones on screen have the
  // colours of the screen.
  elements = elements.map((element) => ({ ...element }));

  // load font faces before continuing, by default leverages browsers' [FontFace API](https://developer.mozilla.org/en-US/docs/Web/API/FontFace)
  await loadFonts();
  if (elements.some((e) => e.type === "text" && e.typeset)) {
    await loadPainter();
  }

  const frameRendering = getFrameRenderingConfig(
    exportingFrame ?? null,
    appState.frameRendering ?? null,
  );
  // for canvas export, don't clip if exporting a specific frame as it would
  // clip the corners of the content
  if (exportingFrame) {
    frameRendering.clip = false;
  }

  const elementsForRender = exportingFrame
    ? getElementsOverlappingFrame(elements, exportingFrame)
    : elements;

  if (exportingFrame) {
    exportPadding = 0;
  }

  const [minX, minY, width, height] = getCanvasSize(
    exportingFrame ? [exportingFrame] : getRootElements(elementsForRender),
    exportPadding,
  );

  const { canvas, scale = 1 } = createCanvas(width, height);

  const defaultAppState = getDefaultAppState();

  withColors(colors, () =>
    renderStaticScene({
      canvas,
      rc: rough.canvas(canvas),
      elementsMap: toBrandedType<RenderableElementsMap>(
        arrayToMap(elementsForRender),
      ),
      allElementsMap: toBrandedType<NonDeletedSceneElementsMap>(
        arrayToMap(syncInvalidIndices(elements)),
      ),
      visibleElements: elementsForRender,
      scale,
      appState: {
        ...defaultAppState,
        offsetTop: 0,
        offsetLeft: 0,
        width,
        height,
        ...appState,
        frameRendering,
        viewBackgroundColor: exportBackground ? viewBackgroundColor : null,
        scrollX: -minX + exportPadding,
        scrollY: -minY + exportPadding,
        zoom: defaultAppState.zoom,
        shouldCacheIgnoreZoom: false,
      },
      renderConfig: {
        canvasBackgroundColor: viewBackgroundColor,
        renderGrid: false,
        isExporting: true,
        elementsPendingErasure: new Set(),
      },
    }),
  );

  return canvas;
};

// calculate smallest area to fit the contents in
const getCanvasSize = (
  elements: readonly NonDeletedExcalidrawElement[],
  exportPadding: number,
): Bounds => {
  const [minX, minY, maxX, maxY] = getCommonBounds(elements);
  const width = distance(minX, maxX) + exportPadding * 2;
  const height = distance(minY, maxY) + exportPadding * 2;

  return [minX, minY, width, height];
};
