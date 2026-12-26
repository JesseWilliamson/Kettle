// What the app uses of the drawing engine: components/draw/ and lib/draw/.
export {
  default as App,
  useApp,
  useExcalidrawAppState,
} from "./components/App";
export { restore } from "./data/restore";
export { exportToCanvas } from "./scene/export";
export { newElementWith } from "./element/mutateElement";
export {
  hasBoundTextElement,
  isElbowArrow,
  isLinearElement,
  isTextElement,
} from "./element/typeChecks";
export {
  getBoundTextElement,
  shouldAllowVerticalAlign,
  suppportsHorizontalAlign,
} from "./element/textElement";
export { getSelectedElements, getTargetElements } from "./scene/selection";
export {
  canChangeRoundness,
  canHaveArrowheads,
  hasBackground,
  hasStrokeColor,
  hasStrokeStyle,
  hasStrokeWidth,
} from "./scene/comparisons";
export { CaptureUpdateAction } from "./store";
export {
  actionChangeArrowhead,
  actionChangeArrowType,
  actionChangeBackgroundColor,
  actionChangeFillStyle,
  actionChangeFontFamily,
  actionChangeFontSize,
  actionChangeOpacity,
  actionChangeRoundness,
  actionChangeSloppiness,
  actionChangeStrokeColor,
  actionChangeStrokeStyle,
  actionChangeStrokeWidth,
  actionChangeTextAlign,
  actionChangeVerticalAlign,
  getFormValue,
} from "./actions/actionProperties";
export {
  actionResetZoom,
  actionToggleHandTool,
  actionZoomIn,
  actionZoomOut,
  actionZoomToFit,
  actionZoomToFitSelection,
} from "./actions/actionCanvas";
export { actionCopy, actionCut, actionPaste } from "./actions/actionClipboard";
export { actionDeleteSelected } from "./actions/actionDeleteSelected";
export { actionDuplicateSelection } from "./actions/actionDuplicateSelection";
export { actionFinalize } from "./actions/actionFinalize";
export { actionGroup, actionUngroup } from "./actions/actionGroup";
export { actionSelectAll } from "./actions/actionSelectAll";
export { actionToggleGridMode } from "./actions/actionToggleGridMode";
export {
  actionBringForward,
  actionBringToFront,
  actionSendBackward,
  actionSendToBack,
} from "./actions/actionZindex";
export {
  actionAlignBottom,
  actionAlignHorizontallyCentered,
  actionAlignLeft,
  actionAlignRight,
  actionAlignTop,
  actionAlignVerticallyCentered,
} from "./actions/actionAlign";
export {
  distributeHorizontally as actionDistributeHorizontally,
  distributeVertically as actionDistributeVertically,
} from "./actions/actionDistribute";
export { actionFlipHorizontal, actionFlipVertical } from "./actions/actionFlip";
export {
  actionCopyStyles,
  actionPasteStyles,
  copiedStyles,
} from "./actions/actionStyles";
export {
  actionToggleElementLock,
  actionUnlockAllElements,
} from "./actions/actionElementLock";
export { actionToggleObjectsSnapMode } from "./actions/actionToggleObjectsSnapMode";
export {
  actionBindText,
  actionUnbindText,
  actionWrapTextInContainer,
} from "./actions/actionBoundText";
export { actionConvertShape } from "./actions/actionConvertShape";
export { actionTextAutoResize } from "./actions/actionTextAutoResize";
export { actionToggleLinearEditor } from "./actions/actionLinearEditor";
export type { AppState, ExcalidrawImperativeAPI, ToolType } from "./types";
export type { ExcalidrawElement } from "./element/types";
