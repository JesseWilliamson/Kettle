// What the app uses of the drawing engine: components/draw/ and lib/draw/.
export {
  default as App,
  useApp,
  useExcalidrawAppState,
} from "./components/App";
export { restore } from "./data/restore";
export { exportToCanvas } from "./scene/export";
export { newElementWith } from "./element/mutateElement";
export { isTextElement } from "./element/typeChecks";
export { hasBackground } from "./scene/comparisons";
export { CaptureUpdateAction } from "./store";
export {
  actionChangeBackgroundColor,
  actionChangeFontSize,
  actionChangeStrokeColor,
  actionChangeStrokeStyle,
  actionChangeStrokeWidth,
} from "./actions/actionProperties";
export {
  actionResetZoom,
  actionZoomIn,
  actionZoomOut,
  actionZoomToFit,
} from "./actions/actionCanvas";
export { actionCopy, actionCut, actionPaste } from "./actions/actionClipboard";
export { actionDeleteSelected } from "./actions/actionDeleteSelected";
export { actionDuplicateSelection } from "./actions/actionDuplicateSelection";
export { actionFinalize } from "./actions/actionFinalize";
export { actionGroup, actionUngroup } from "./actions/actionGroup";
export { actionSelectAll } from "./actions/actionSelectAll";
export { actionToggleGridMode } from "./actions/actionToggleGridMode";
export { actionBringToFront, actionSendToBack } from "./actions/actionZindex";
export type { AppState, ExcalidrawImperativeAPI, ToolType } from "./types";
export type { ExcalidrawElement } from "./element/types";
