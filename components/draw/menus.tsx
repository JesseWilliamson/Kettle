"use client";

// The main menu of the pad and the one at the pointer.
import { useContext, type CSSProperties } from "react";
import { Eye, EyeOff, GraduationCap, PanelRightClose, Settings } from "lucide-react";
import { toast } from "@/components/toaster";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { isHidden } from "@/lib/draw/hand";
import { drawings, type Mark } from "@/lib/draw/pads";
import { closePad } from "@/lib/draw/panel";
import { isTeachers } from "@/lib/plot/hand";
import { copyImage, saveImage } from "@/lib/draw/save";
import {
  actionBindText,
  actionBringForward,
  actionBringToFront,
  actionCopy,
  actionCopyStyles,
  actionCut,
  actionDeleteSelected,
  actionDuplicateSelection,
  actionFlipHorizontal,
  actionFlipVertical,
  actionGroup,
  actionPaste,
  actionPasteStyles,
  actionResetZoom,
  actionSelectAll,
  actionSendBackward,
  actionSendToBack,
  actionTextAutoResize,
  actionToggleElementLock,
  actionToggleGridMode,
  actionToggleLinearEditor,
  actionToggleObjectsSnapMode,
  actionUnbindText,
  actionUngroup,
  actionUnlockAllElements,
  actionWrapTextInContainer,
  actionZoomToFit,
  actionZoomToFitSelection,
  copiedStyles,
} from "@excalidraw/excalidraw";
import {
  ExportImageIcon,
  HelpIcon,
  PngIcon,
  TrashIcon,
  ZoomAreaIcon,
} from "./excalidraw-icons";
import { Check, Item, Popups, TO_BACK, TO_FRONT, Tap, useActions, type Engine } from "./parts";

const refused = (e: unknown) => {
  console.error("drawing", e);
  toast("The picture couldn’t be made.", { tone: "error" });
};
/** What is selected, or everything. */
function chosen(app: Engine) {
  const selected = app.scene.getSelectedElements({ selectedElementIds: app.state.selectedElementIds, includeBoundTextElement: true });
  return selected.length ? selected : app.scene.getNonDeletedElements();
}
export const copyAsImage = (app: Engine) => {
  const elements = chosen(app);
  if (elements.length) copyImage(elements).then(() => toast("Copied as an image"), refused);
};

export function MainMenu({ onClear, onHelp, ...props }: { onClear: () => void; onHelp: () => void; className?: string; style?: CSSProperties }) {
  const { app, state, run } = useActions();
  const { keys } = useContext(Popups);
  const empty = !app.scene.getNonDeletedElements().length;
  const some = app.scene.getSelectedElements(state).length > 0;
  const taught = app.scene.getNonDeletedElements().filter(isTeachers);
  const hidden = taught.some((e) => isHidden(e as unknown as Mark));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Tap aria-label="Menu" title="Menu" {...props}>
          <Settings />
        </Tap>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="end"
        sideOffset={8}
        collisionPadding={8}
        className="min-w-[230px]"
        onCloseAutoFocus={(e) => {
          if (keys.current) return;
          e.preventDefault();
          app.focusContainer();
        }}
      >
        <Item icon={ExportImageIcon} disabled={empty} onSelect={() => void saveImage(chosen(app)).catch(refused)}>
          {some ? "Save selection as image" : "Save as image"}
        </Item>
        <Item icon={PngIcon} shortcut="Shift+Alt+C" disabled={empty} onSelect={() => copyAsImage(app)}>
          {some ? "Copy selection as image" : "Copy as image"}
        </Item>
        <DropdownMenuSeparator />
        <Item icon={ZoomAreaIcon} shortcut="Shift+1" disabled={empty} onSelect={() => run(actionZoomToFit)}>
          Show the whole drawing
        </Item>
        {some && (
          <Item inset shortcut="Shift+2" onSelect={() => run(actionZoomToFitSelection)}>
            Show the selection
          </Item>
        )}
        <Item inset shortcut="Ctrl+0" disabled={state.zoom.value === 1} onSelect={() => run(actionResetZoom)}>
          Actual size
        </Item>
        <DropdownMenuSeparator />
        <Check shortcut="Ctrl+'" checked={state.gridModeEnabled} onCheckedChange={() => run(actionToggleGridMode)}>
          Grid
        </Check>
        <Check shortcut="Alt+S" checked={state.objectsSnapModeEnabled} onCheckedChange={() => run(actionToggleObjectsSnapMode)}>
          Snap to objects
        </Check>
        {state.penDetected && (
          <Check checked={!state.penMode} onCheckedChange={() => app.togglePenMode(null)}>
            Draw with a finger
          </Check>
        )}
        <DropdownMenuSeparator />
        <Item icon={HelpIcon} shortcut="?" onSelect={onHelp}>
          Shortcuts
        </Item>
        {taught.length > 0 && (
          <>
            <Item icon={hidden ? <Eye /> : <EyeOff />} onSelect={() => drawings.live()?.teachers(hidden ? "show" : "hide")}>
              {hidden ? "Show" : "Hide"} the teacher’s marks
            </Item>
            <Item icon={<GraduationCap />} onSelect={() => drawings.live()?.teachers("remove")}>
              Remove the teacher’s marks
            </Item>
          </>
        )}
        <Item icon={TrashIcon} shortcut="Ctrl+Delete" disabled={empty} onSelect={onClear}>
          Clear
        </Item>
        <Item icon={<PanelRightClose />} onSelect={closePad}>
          Hide
        </Item>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The menu at the pointer, or where a finger was held. */
export function Context() {
  const { app, state, run, can } = useActions();
  const { contextMenu } = state;
  if (!contextMenu) return null;
  const locked = app.scene.getSelectedElements(state).every((e) => e.locked);
  const paste = (
    <Item shortcut="Ctrl+V" onSelect={() => run(actionPaste)}>
      Paste
    </Item>
  );
  const picture = (
    <Item shortcut="Shift+Alt+C" disabled={!app.scene.getNonDeletedElements().length} onSelect={() => copyAsImage(app)}>
      Copy as image
    </Item>
  );
  return (
    <DropdownMenu open onOpenChange={(open) => !open && app.setAppState({ contextMenu: null })}>
      <DropdownMenuTrigger asChild>
        <span className="absolute size-0" style={{ top: contextMenu.top, left: contextMenu.left }} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        collisionPadding={8}
        aria-label="Drawing"
        className="min-w-[220px]"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          app.focusContainer();
        }}
      >
        {contextMenu.type === "element" ? (
          <>
            <Item shortcut="Ctrl+X" onSelect={() => run(actionCut)}>
              Cut
            </Item>
            <Item shortcut="Ctrl+C" onSelect={() => run(actionCopy)}>
              Copy
            </Item>
            {paste}
            {picture}
            <DropdownMenuSeparator />
            <Item shortcut="Ctrl+Alt+C" onSelect={() => run(actionCopyStyles)}>
              Copy style
            </Item>
            <Item shortcut="Ctrl+Alt+V" disabled={copiedStyles === "{}"} onSelect={() => run(actionPasteStyles)}>
              Paste style
            </Item>
            <DropdownMenuSeparator />
            {can(actionGroup) && (
              <Item shortcut="Ctrl+G" onSelect={() => run(actionGroup)}>
                Group
              </Item>
            )}
            {can(actionUngroup) && (
              <Item shortcut="Ctrl+Shift+G" onSelect={() => run(actionUngroup)}>
                Ungroup
              </Item>
            )}
            {can(actionTextAutoResize) && <Item shortcut="Alt+W" onSelect={() => run(actionTextAutoResize)}>Fit the box to its text</Item>}
            {can(actionBindText) && <Item onSelect={() => run(actionBindText)}>Put the text in the shape</Item>}
            {can(actionUnbindText) && <Item onSelect={() => run(actionUnbindText)}>Take the text out</Item>}
            {can(actionWrapTextInContainer) && <Item onSelect={() => run(actionWrapTextInContainer)}>Put a box around the text</Item>}
            {can(actionToggleLinearEditor) && (
              <Item shortcut="Ctrl+Enter" onSelect={() => run(actionToggleLinearEditor)}>
                Edit the points
              </Item>
            )}
            <Item shortcut="Ctrl+[" onSelect={() => run(actionSendBackward)}>
              Send backward
            </Item>
            <Item shortcut="Ctrl+]" onSelect={() => run(actionBringForward)}>
              Bring forward
            </Item>
            <Item shortcut={TO_BACK} onSelect={() => run(actionSendToBack)}>Send to back</Item>
            <Item shortcut={TO_FRONT} onSelect={() => run(actionBringToFront)}>Bring to front</Item>
            <DropdownMenuSeparator />
            <Item shortcut="Shift+H" onSelect={() => run(actionFlipHorizontal)}>
              Flip horizontally
            </Item>
            <Item shortcut="Shift+V" onSelect={() => run(actionFlipVertical)}>
              Flip vertically
            </Item>
            <DropdownMenuSeparator />
            <Item shortcut="Ctrl+D" onSelect={() => run(actionDuplicateSelection)}>
              Duplicate
            </Item>
            <Item shortcut="Ctrl+Shift+L" onSelect={() => run(actionToggleElementLock)}>
              {locked ? "Unlock" : "Lock"}
            </Item>
            <Item variant="destructive" shortcut="Del" onSelect={() => run(actionDeleteSelected)}>
              Delete
            </Item>
          </>
        ) : (
          <>
            {paste}
            {picture}
            <DropdownMenuSeparator />
            <Item shortcut="Ctrl+A" onSelect={() => run(actionSelectAll)}>
              Select all
            </Item>
            {can(actionUnlockAllElements) && <Item onSelect={() => run(actionUnlockAllElements)}>Unlock everything</Item>}
            <DropdownMenuSeparator />
            <Check shortcut="Ctrl+'" checked={state.gridModeEnabled} onCheckedChange={() => run(actionToggleGridMode)}>
              Grid
            </Check>
            <Check shortcut="Alt+S" checked={state.objectsSnapModeEnabled} onCheckedChange={() => run(actionToggleObjectsSnapMode)}>
              Snap to objects
            </Check>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
