"use client";

// Every shortcut of the pad.
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useApp } from "@excalidraw/excalidraw";
import { mod } from "./parts";

const mac = mod === "⌘";
const front = mac ? "⌘Alt+" : "Ctrl+Shift+";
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
    ["Pen", "P", "7"],
    ["Text", "T", "8"],
    ["Eraser", "E", "0"],
    ["Keep the tool after drawing", "Q"],
    ["Colour", "S"],
    ["Background", "G"],
    ["Font", "Shift+F"],
    ["Curved line or arrow", "Click for each point"],
    ["Write in a shape", "Enter"],
    ["Edit the points of a line", mod + "Enter"],
    ["Don’t attach an arrow", "Hold " + (mac ? "⌘" : "Ctrl")],
  ]],
  ["View", [
    ["Zoom in", mod + "+"],
    ["Zoom out", mod + "−"],
    ["Actual size", mod + "0"],
    ["Show the whole drawing", "Shift+1"],
    ["Show the selection", "Shift+2"],
    ["Move around", "Space+drag", "Wheel"],
    ["Up or down a page", "PgUp", "PgDn"],
    ["Grid", mod + "'"],
    ["Snap to objects", "Alt+S"],
    ["Shortcuts", "?"],
  ]],
  ["Editing", [
    ["Undo", mod + "Z"],
    ["Redo", mod + "Shift+Z"],
    ["Select all", mod + "A"],
    ["Add to the selection", "Shift+click"],
    ["Select inside a group", mod + "click"],
    ["Cut, copy, paste", mod + "X", mod + "C", mod + "V"],
    ["Copy as image", "Shift+Alt+C"],
    ["Copy style", mod + "Alt+C"],
    ["Paste style", mod + "Alt+V"],
    ["Duplicate", mod + "D", "Alt+drag"],
    ["Delete", "Del"],
    ["Group", mod + "G"],
    ["Ungroup", mod + "Shift+G"],
    ["Send backward", mod + "["],
    ["Bring forward", mod + "]"],
    ["Send to back", front + "["],
    ["Bring to front", front + "]"],
    ["Align", mod + "Shift+arrow"],
    ["Flip", "Shift+H", "Shift+V"],
    ["Lock or unlock", mod + "Shift+L"],
    ["Text smaller or larger", mod + "Shift+<", mod + "Shift+>"],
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
                          {key}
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
