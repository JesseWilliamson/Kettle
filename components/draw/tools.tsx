"use client";

// The controls on the canvas. They run the engine's own actions and read its
// state; everything a learner seldom needs is behind the one menu.
import { useEffect, useState, type ComponentProps, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import {
  ALargeSmall,
  Circle,
  Copy,
  Diamond,
  Ellipsis,
  Eraser,
  Minus,
  MousePointer2,
  MoveUpRight,
  Pencil,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { closePad } from "@/lib/draw/panel";
import { paint, STROKES, TRANSPARENT, type Stroke } from "@/lib/draw/palette";
import {
  actionBringToFront,
  actionChangeBackgroundColor,
  actionChangeFontSize,
  actionChangeStrokeColor,
  actionChangeStrokeStyle,
  actionChangeStrokeWidth,
  actionCopy,
  actionCut,
  actionDeleteSelected,
  actionDuplicateSelection,
  actionFinalize,
  actionGroup,
  actionPaste,
  actionResetZoom,
  actionSelectAll,
  actionSendToBack,
  actionToggleGridMode,
  actionUngroup,
  actionZoomIn,
  actionZoomOut,
  actionZoomToFit,
  hasBackground,
  isTextElement,
  useApp,
  useExcalidrawAppState,
  type ToolType,
} from "@excalidraw/excalidraw";

const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";
type Tool = { type: ToolType; name: string; key: string; icon: LucideIcon };
const tools: Tool[] = [
  { type: "selection", name: "Select", key: "V", icon: MousePointer2 },
  { type: "freedraw", name: "Pen", key: "P", icon: Pencil },
  { type: "eraser", name: "Eraser", key: "E", icon: Eraser },
  { type: "arrow", name: "Arrow", key: "A", icon: MoveUpRight },
];
const text: Tool = { type: "text", name: "Text", key: "T", icon: Type };
const shapes: Tool[] = [
  { type: "line", name: "Line", key: "L", icon: Minus },
  { type: "rectangle", name: "Rectangle", key: "R", icon: Square },
  { type: "ellipse", name: "Ellipse", key: "O", icon: Circle },
  { type: "diamond", name: "Diamond", key: "D", icon: Diamond },
];

const names: Record<Stroke, string> = {
  $ink: "Ink",
  $accent: "Accent",
  $red: "Red",
  $orange: "Orange",
  $green: "Green",
  $purple: "Purple",
};
/** Each width for the pen and for lines, which look alike side by side. */
const widths = [
  { name: "Thin", pen: 0.6, line: 1.25 },
  { name: "Medium", pen: 1, line: 2 },
  { name: "Thick", pen: 2, line: 4 },
];
const styles = [
  { name: "Solid", value: "solid", dash: undefined },
  { name: "Dashed", value: "dashed", dash: "5 4" },
  { name: "Dotted", value: "dotted", dash: "0.5 4" },
] as const;
const sizes = [
  { name: "Small", value: 16, icon: "size-3.5" },
  { name: "Medium", value: 20, icon: "size-4.5" },
  { name: "Large", value: 28, icon: "size-5.5" },
];

/** App-menu__left and properties-*: the engine keeps a text open while these are used. */
const bar = "pointer-events-auto flex items-center gap-0.5 rounded-[12px] border border-input bg-popover p-1 shadow-soft";
const Tap = ({ className, ...props }: ComponentProps<typeof Button>) => (
  <Button
    type="button"
    variant="ghost"
    size="icon"
    className={cn(
      "size-8 rounded-[7px] max-sm:size-8 aria-pressed:bg-brand-soft aria-pressed:text-brand-ink pointer-coarse:size-11 pointer-coarse:rounded-[9px] pointer-coarse:max-[380px]:size-10",
      className,
    )}
    {...props}
  />
);

export function Tools({ onClear }: { onClear: () => void }) {
  const app = useApp();
  const state = useExcalidrawAppState();
  // The history changes without the state of the canvas.
  const [, setHistory] = useState(0);
  useEffect(() => app.history.onHistoryChangedEmitter.on(() => setHistory((n) => n + 1)), [app]);
  const now = state.activeTool.type;
  const [shape, setShape] = useState(shapes[1]);
  const selected = app.scene.getSelectedElements(state);
  const one = state.editingTextElement ?? selected[0];
  const width = one?.strokeWidth ?? state.currentItemStrokeWidth;
  const level = Math.max(0, widths.findIndex((w) => w.pen === width || w.line === width));

  // Whichever way a tool was chosen: the shapes button shows the last one, and
  // a line is as thick as a stroke of the pen.
  useEffect(() => {
    const chosen = shapes.find((s) => s.type === now);
    if (chosen) setShape(chosen);
    const to = now === "freedraw" ? widths[level].pen : widths[level].line;
    if ((chosen || now === "freedraw" || now === "arrow") && to !== state.currentItemStrokeWidth)
      app.setAppState({ currentItemStrokeWidth: to });
  }, [now]);

  const choose = (tool: Tool) => (e: MouseEvent) => {
    app.setActiveTool({ type: tool.type });
    // With a mouse the keys work on the canvas again; from the keyboard you stay in the toolbar.
    if (e.detail) app.focusContainer();
  };
  const run = app.actionManager.executeAction.bind(app.actionManager);
  const button = (tool: Tool) => (
    <Tap key={tool.type} aria-label={tool.name} title={`${tool.name} (${tool.key})`} aria-pressed={now === tool.type} onClick={choose(tool)}>
      <tool.icon />
    </Tap>
  );
  const drawingShape = shapes.some((s) => s.type === now);
  // The keys pressed in a control are the control's own, except for shortcuts such as Undo.
  const own = (e: KeyboardEvent) => void (e.ctrlKey || e.metaKey || e.stopPropagation());

  return (
    <div className="pointer-events-none absolute inset-0 z-4" onKeyDown={own}>
      <div className="absolute top-2 right-2 flex gap-0.5 [&>*]:pointer-events-auto">
        <Tap
          aria-label="Undo"
          title={`Undo (${mod}Z)`}
          className="disabled:opacity-35"
          disabled={app.history.isUndoStackEmpty}
          onClick={() => run(app.actionManager.actions.undo)}
        >
          <Undo2 />
        </Tap>
        <Tap
          aria-label="Redo"
          title={`Redo (${mod}Shift+Z)`}
          className="disabled:opacity-35"
          disabled={app.history.isRedoStackEmpty}
          onClick={() => run(app.actionManager.actions.redo)}
        >
          <Redo2 />
        </Tap>
        <More onClear={onClear} />
      </div>
      <div className="absolute inset-x-1 bottom-3 flex flex-col items-center gap-2">
        {state.multiElement ? (
          <div className={bar}>
            <Button type="button" variant="ghost" className="pointer-coarse:h-11" onClick={() => run(actionFinalize)}>
              Finish the line
            </Button>
          </div>
        ) : (
          now === "selection" &&
          selected.length > 0 &&
          state.cursorButton !== "down" && (
            <div className={bar} role="toolbar" aria-label="Selected">
              <Tap aria-label="Duplicate" title={`Duplicate (${mod}D)`} onClick={() => run(actionDuplicateSelection)}>
                <Copy />
              </Tap>
              <Tap aria-label="Delete" title="Delete" onClick={() => run(actionDeleteSelected)}>
                <Trash2 />
              </Tap>
            </div>
          )
        )}
        <div className={cn(bar, "App-menu__left")} role="toolbar" aria-label="Drawing tools">
          {tools.map(button)}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Tap aria-label="Shapes" title="Shapes" aria-pressed={drawingShape}>
                <shape.icon />
              </Tap>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" sideOffset={10} className="min-w-[170px]" onCloseAutoFocus={(e) => e.preventDefault()}>
              {shapes.map((s) => (
                <Item key={s.type} icon={<s.icon />} shortcut={s.key} onSelect={() => app.setActiveTool({ type: s.type })}>
                  {s.name}
                </Item>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {button(text)}
          <i className="mx-1 h-[15px] w-px bg-border" />
          <Look level={level} />
        </div>
      </div>
      <Context />
    </div>
  );
}

const Item = ({
  icon,
  shortcut,
  children,
  ...props
}: { icon?: ReactNode; shortcut?: string } & ComponentProps<typeof DropdownMenuItem>) => (
  <DropdownMenuItem className="pointer-coarse:h-11" {...props}>
    {icon}
    {children}
    {shortcut && <DropdownMenuShortcut className="pointer-coarse:hidden">{shortcut}</DropdownMenuShortcut>}
  </DropdownMenuItem>
);

/** The colour, width and style of what is drawn next, or of what is selected. */
function Look({ level }: { level: number }) {
  const app = useApp();
  const state = useExcalidrawAppState();
  const run = app.actionManager.executeAction.bind(app.actionManager);
  const editing = state.editingTextElement;
  const selected = editing ? [editing] : app.scene.getSelectedElements(state);
  const one = selected[0];
  const stroke = one?.strokeColor ?? state.currentItemStrokeColor;
  const fill = one?.backgroundColor ?? state.currentItemBackgroundColor;
  const style = one?.strokeStyle ?? state.currentItemStrokeStyle;
  const size = one && isTextElement(one) ? one.fontSize : state.currentItemFontSize;
  const tool = state.activeTool.type;
  const types = selected.length ? selected.map((e) => e.type) : [tool];
  const words = types.includes("text");
  const lines = types.some((t) => t !== "text");
  const fills = types.some(hasBackground) && !types.every((t) => t === "freedraw" || t === "line");
  const filled = fill !== TRANSPARENT;
  const color = (name: Stroke) => {
    run(actionChangeStrokeColor, "ui", { currentItemStrokeColor: name });
    if (filled) run(actionChangeBackgroundColor, "ui", { currentItemBackgroundColor: name + "-soft" });
  };
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Tap className="properties-trigger" aria-label="Colour and width" title="Colour and width">
          <span
            className="pointer-events-none size-[17px] rounded-full border-2 border-popover shadow-[0_0_0_1px_var(--input)]"
            style={{ background: paint(stroke) }}
          />
        </Tap>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={10}
        collisionPadding={8}
        className="App-menu__left properties-content flex w-auto flex-col gap-3 p-3"
      >
        <Choices label="Colour">
          {STROKES.map((name) => (
            <Choice key={name} name={names[name]} on={stroke === name} onChoose={() => color(name)}>
              <span className="size-[18px] rounded-full" style={{ background: paint(name) }} />
            </Choice>
          ))}
        </Choices>
        {lines && (
          <div className="flex gap-3">
            <Choices label="Width">
              {widths.map((w, i) => (
                <Choice
                  key={w.name}
                  name={w.name}
                  on={level === i}
                  onChoose={() => {
                    const pen = types.every((t) => t === "freedraw");
                    run(actionChangeStrokeWidth, "ui", pen ? w.pen : w.line);
                  }}
                >
                  <Line width={[1.25, 2.5, 5][i]} />
                </Choice>
              ))}
            </Choices>
            {!types.every((t) => t === "freedraw") && (
              <Choices label="Line">
                {styles.map((s) => (
                  <Choice key={s.value} name={s.name} on={style === s.value} onChoose={() => run(actionChangeStrokeStyle, "ui", s.value)}>
                    <Line width={2} dash={s.dash} />
                  </Choice>
                ))}
              </Choices>
            )}
          </div>
        )}
        {fills && (
          <Choices label="Fill">
            {[false, true].map((soft) => (
              <Choice
                key={String(soft)}
                name={soft ? "Filled" : "No fill"}
                on={filled === soft}
                onChoose={() =>
                  run(actionChangeBackgroundColor, "ui", {
                    currentItemBackgroundColor: soft ? stroke + "-soft" : TRANSPARENT,
                  })
                }
              >
                <span
                  className="size-4 rounded-[4px] border-[1.5px] border-current"
                  style={soft ? { background: `color-mix(in srgb, ${paint(stroke)} 24%, transparent)` } : undefined}
                />
              </Choice>
            ))}
          </Choices>
        )}
        {words && (
          <Choices label="Text size">
            {sizes.map((s) => (
              <Choice key={s.name} name={s.name} on={size === s.value} onChoose={() => run(actionChangeFontSize, "ui", s.value)}>
                <ALargeSmall className={s.icon} />
              </Choice>
            ))}
          </Choices>
        )}
      </PopoverContent>
    </Popover>
  );
}

const Line = ({ width, dash }: { width: number; dash?: string }) => (
  <svg viewBox="0 0 20 20" className="size-5" aria-hidden="true">
    <path d="M3 10h14" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeDasharray={dash} />
  </svg>
);
const Choices = ({ label, children }: { label: string; children: ReactNode }) => (
  <div role="group" aria-label={label}>
    <p className="mb-1 text-xs text-muted-foreground" aria-hidden="true">
      {label}
    </p>
    <div className="flex gap-0.5">{children}</div>
  </div>
);
const Choice = ({ name, on, onChoose, children }: { name: string; on: boolean; onChoose: () => void; children: ReactNode }) => (
  <Tap aria-label={name} title={name} aria-pressed={on} onClick={onChoose}>
    {children}
  </Tap>
);

function More({ onClear }: { onClear: () => void }) {
  const app = useApp();
  const state = useExcalidrawAppState();
  const run = app.actionManager.executeAction.bind(app.actionManager);
  const empty = !app.scene.getNonDeletedElements().length;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Tap aria-label="More" title="More">
          <Ellipsis />
        </Tap>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <Item shortcut={mod + "+"} onSelect={(e) => (e.preventDefault(), run(actionZoomIn))}>
          Zoom in
        </Item>
        <Item shortcut={mod + "−"} onSelect={(e) => (e.preventDefault(), run(actionZoomOut))}>
          Zoom out
        </Item>
        <Item shortcut={mod + "0"} disabled={state.zoom.value === 1} onSelect={() => run(actionResetZoom)}>
          Actual size
        </Item>
        <Item shortcut="Shift+1" disabled={empty} onSelect={() => run(actionZoomToFit)}>
          Show the whole drawing
        </Item>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          className="h-[34px] rounded-[7px] text-[13.5px] pointer-coarse:h-11"
          checked={state.gridModeEnabled}
          onCheckedChange={() => run(actionToggleGridMode)}
        >
          Grid
        </DropdownMenuCheckboxItem>
        {state.penDetected && (
          <DropdownMenuCheckboxItem
            className="h-[34px] rounded-[7px] text-[13.5px] pointer-coarse:h-11"
            checked={!state.penMode}
            onCheckedChange={() => app.togglePenMode(null)}
          >
            Draw with a finger
          </DropdownMenuCheckboxItem>
        )}
        <DropdownMenuSeparator />
        <Item disabled={empty} onSelect={onClear}>
          Clear
        </Item>
        <Item onSelect={closePad}>Hide</Item>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The menu at the pointer, or where a finger was held. */
function Context() {
  const app = useApp();
  const { contextMenu, selectedElementIds } = useExcalidrawAppState();
  const run = app.actionManager.executeAction.bind(app.actionManager);
  const close = () => app.setAppState({ contextMenu: null });
  if (!contextMenu) return null;
  const count = Object.keys(selectedElementIds).length;
  const grouped = app.scene.getSelectedElements({ selectedElementIds }).some((e) => e.groupIds.length);
  const paste = (
    <Item shortcut={mod + "V"} onSelect={() => run(actionPaste)}>
      Paste
    </Item>
  );
  return (
    <DropdownMenu open onOpenChange={(open) => !open && close()}>
      <DropdownMenuTrigger asChild>
        <span className="absolute size-0" style={{ top: contextMenu.top, left: contextMenu.left }} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        collisionPadding={8}
        aria-label="Drawing"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          app.focusContainer();
        }}
      >
        {contextMenu.type === "element" ? (
          <>
            <Item shortcut={mod + "X"} onSelect={() => run(actionCut)}>
              Cut
            </Item>
            <Item shortcut={mod + "C"} onSelect={() => run(actionCopy)}>
              Copy
            </Item>
            {paste}
            <Item shortcut={mod + "D"} onSelect={() => run(actionDuplicateSelection)}>
              Duplicate
            </Item>
            <DropdownMenuSeparator />
            {count > 1 && !grouped && (
              <Item shortcut={mod + "G"} onSelect={() => run(actionGroup)}>
                Group
              </Item>
            )}
            {grouped && (
              <Item shortcut={mod + "Shift+G"} onSelect={() => run(actionUngroup)}>
                Ungroup
              </Item>
            )}
            <Item onSelect={() => run(actionBringToFront)}>Bring to front</Item>
            <Item onSelect={() => run(actionSendToBack)}>Send to back</Item>
            <DropdownMenuSeparator />
            <Item variant="destructive" shortcut="Del" onSelect={() => run(actionDeleteSelected)}>
              Delete
            </Item>
          </>
        ) : (
          <>
            {paste}
            <Item shortcut={mod + "A"} onSelect={() => run(actionSelectAll)}>
              Select all
            </Item>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
