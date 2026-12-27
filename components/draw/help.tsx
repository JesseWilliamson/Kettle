"use client";

// Every shortcut of the pad.
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useApp } from "@excalidraw/excalidraw";
import { keysOf, mac, REDO, TO_BACK, TO_FRONT } from "./parts";

const groups: [string, [string, ...string[]][]][] = [
  ["Tools", [
    ["Hand", "H"],
    ["Select", "V", "1"],
    ["Rectangle", "R", "2"],
    ["Diamond", "D", "3"],
    ["Ellipse", "O", "4"],
    ["Arrow", "A", "5"],
    ["Next kind of arrow", "A again"],
    ["Line", "L", "6"],
    ["Pen", "P", "X", "7"],
    ["Text", "T", "8"],
    ["Eraser", "E", "0"],
    ["Colour from the screen, for lines", "Shift+S"],
    ["Colour from the screen, for backgrounds", "I", "Shift+G"],
    ["Keep the tool after drawing", "Q"],
    ["Colour", "S"],
    ["Background", "G"],
    ["Font", "Shift+F"],
    ["Curved line or arrow", "Click for each point"],
    ["Write in a shape", "Enter"],
    ["A formula in a text", "$x^2$"],
    ["Change a rectangle, diamond or ellipse", "Tab", "Shift+Tab"],
    ["Edit the points of a line", "Ctrl+Enter"],
    ["Don’t attach an arrow", mac ? "Hold ⌘" : "Hold Ctrl"],
  ]],
  ["View", [
    ["Zoom in", "Ctrl++"],
    ["Zoom out", "Ctrl+−"],
    ["Actual size", "Ctrl+0"],
    ["Show the whole drawing", "Shift+1"],
    ["Show the selection", "Shift+2", "Shift+3"],
    ["Move around", "Space+drag", "Wheel"],
    ["Up or down a page", "PgUp", "PgDn"],
    ["Left or right a page", "Shift+PgUp", "Shift+PgDn"],
    ["Grid", "Ctrl+'"],
    ["Snap to objects", "Alt+S"],
    ["Shortcuts", "?"],
  ]],
  ["Editing", [
    ["Undo", "Ctrl+Z"],
    ["Redo", ...(REDO as [string])],
    ["Select all", "Ctrl+A"],
    ["Add to the selection", "Shift+click"],
    ["Select inside a group", "Ctrl+click"],
    ["Cut, copy, paste", "Ctrl+X", "Ctrl+C", "Ctrl+V"],
    ["Paste as plain text", "Ctrl+Shift+V"],
    ["Copy as image", "Shift+Alt+C"],
    ["Copy style", "Ctrl+Alt+C"],
    ["Paste style", "Ctrl+Alt+V"],
    ["Duplicate", "Ctrl+D", "Alt+drag"],
    ["Delete", "Del"],
    ["Clear", "Ctrl+Delete"],
    ["Group", "Ctrl+G"],
    ["Ungroup", "Ctrl+Shift+G"],
    ["Send backward", "Ctrl+["],
    ["Bring forward", "Ctrl+]"],
    ["Send to back", TO_BACK],
    ["Bring to front", TO_FRONT],
    ["Align", "Ctrl+Shift+arrow"],
    ["Distribute", "Alt+H", "Alt+V"],
    ["Flip", "Shift+H", "Shift+V"],
    ["Lock or unlock", "Ctrl+Shift+L"],
    ["Fit the box to its text", "Alt+W"],
    ["Text smaller or larger", "Ctrl+Shift+<", "Ctrl+Shift+>"],
  ]],
];

export function Help({ open, onClose }: { open: boolean; onClose: () => void }) {
  const app = useApp();
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="flex max-h-[min(720px,calc(100dvh-2rem))] flex-col gap-0 rounded-[16px] border-input bg-popover p-0 shadow-pop sm:max-w-[760px]"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          app.focusContainer();
        }}
      >
        <DialogTitle className="px-5 pt-5 pb-1 text-base">Shortcuts for drawing</DialogTitle>
        <DialogDescription className="px-5 pb-3 text-[13px]">They work while the canvas has the focus.</DialogDescription>
        <div className="grid items-start gap-x-6 gap-y-4 overflow-y-auto px-5 pb-5 outline-none sm:grid-cols-2" tabIndex={0}>
          {groups.map(([title, rows]) => (
            <section key={title} className={title === "Editing" ? "sm:col-start-2 sm:row-span-2 sm:row-start-1" : undefined}>
              <h3 className="mb-1 text-[13px] font-semibold">{title}</h3>
              <dl className="rounded-[12px] border text-[13px]">
                {rows.map(([name, ...keys]) => (
                  <div key={name} className="flex min-h-8 items-center justify-between gap-3 border-b px-2.5 py-1 last:border-b-0">
                    <dt>{name}</dt>
                    <dd className="flex flex-wrap justify-end gap-1">
                      {keys.map((key) => (
                        <kbd key={key} className="rounded-[5px] border bg-secondary px-1.5 font-sans text-[11.5px] leading-[1.6] whitespace-nowrap text-muted-foreground">
                          {keysOf(key)}
                        </kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
