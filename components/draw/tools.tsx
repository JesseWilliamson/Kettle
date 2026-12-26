"use client";

// The controls on the canvas, laid out as Excalidraw's with the toolbar at the
// bottom: options at the left, zoom and undo in one bottom corner, the menu in the other.
// They run the engine's own actions and read its state.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { currentAppearance } from "@/lib/appearance";
import { layout, type ToolName } from "@/lib/draw/layout";
import { levelOf, WIDTHS } from "@/lib/draw/options";
import { actionChangeBackgroundColor, actionChangeStrokeColor, actionFinalize, actionResetZoom, actionZoomIn, actionZoomOut } from "@excalidraw/excalidraw";
import {
  ArrowIcon,
  DiamondIcon,
  DotsHorizontalIcon,
  EllipseIcon,
  EraserIcon,
  FreedrawIcon,
  HandIcon,
  LineIcon,
  LockedIcon,
  RectangleIcon,
  RedoIcon,
  SelectionIcon,
  TextIcon,
  UndoIcon,
  UnlockedIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "./excalidraw-icons";
import { pickFromScreen } from "./colors";
import { Help } from "./help";
import { Context, copyAsImage, MainMenu } from "./menus";
import { Act, bar, Item, Popups, REDO, Tap, titled, useActions, useBack, useTouch, type Panel } from "./parts";
import { hasOptions, PropertiesPanel, PropertiesStrip } from "./properties";

const tools: Record<Exclude<ToolName, "lock">, { name: string; letter: string; digit?: string; icon: ReactNode; filled?: boolean }> = {
  hand: { name: "Hand", letter: "H", icon: HandIcon },
  selection: { name: "Select", letter: "V", digit: "1", icon: SelectionIcon, filled: true },
  rectangle: { name: "Rectangle", letter: "R", digit: "2", icon: RectangleIcon, filled: true },
  diamond: { name: "Diamond", letter: "D", digit: "3", icon: DiamondIcon, filled: true },
  ellipse: { name: "Ellipse", letter: "O", digit: "4", icon: EllipseIcon, filled: true },
  arrow: { name: "Arrow", letter: "A", digit: "5", icon: ArrowIcon },
  line: { name: "Line", letter: "L", digit: "6", icon: LineIcon },
  freedraw: { name: "Pen", letter: "P", digit: "7", icon: FreedrawIcon },
  text: { name: "Text", letter: "T", digit: "8", icon: TextIcon },
  eraser: { name: "Eraser", letter: "E", digit: "0", icon: EraserIcon },
};
type Drawing = keyof typeof tools;
const LOCK = "Keep the tool after drawing";
/** What a focused button needs itself. Letters and digits go on to the canvas, whose tools they choose. */
const OWN = ["Enter", " ", "Escape", "Tab", "Home", "End", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "PageUp", "PageDown"];

export type Asked = { panel: Panel } | null;

export function Tools({ onClear, asked }: { onClear: () => void; asked: Asked }) {
  const { app, state, run } = useActions();
  const touch = useTouch();
  const at = useMemo(() => layout({ width: state.width, height: state.height, touch }), [state.width, state.height, touch]);
  const [open, setOpen] = useState<string | null>(null);
  const keys = useRef(false);
  const options = hasOptions(app, state);
  // The history changes without the state of the canvas.
  const [, setHistory] = useState(0);
  useEffect(() => app.history.onHistoryChangedEmitter.on(() => setHistory((n) => n + 1)), [app]);
  const now = state.activeTool.type;

  // A line is as thick as a stroke of the pen, whichever way the tool was chosen.
  useEffect(() => {
    const width = WIDTHS[levelOf(state.currentItemStrokeWidth) ?? 1];
    const to = now === "freedraw" ? width.pen : width.line;
    if (to !== state.currentItemStrokeWidth && !["selection", "hand", "eraser"].includes(now)) app.setAppState({ currentItemStrokeWidth: to });
  }, [now]);

  useEffect(() => {
    if (!asked) return;
    keys.current = false;
    if (asked.panel === "clear") return onClear();
    if (asked.panel === "pick-stroke" || asked.panel === "pick-background") {
      const kind = asked.panel === "pick-stroke" ? "stroke" : "background";
      if (!pickFromScreen) return setOpen(options ? kind : null);
      return void pickFromScreen(currentAppearance().accent).then((color) => {
        if (color && kind === "stroke") run(actionChangeStrokeColor, { currentItemStrokeColor: color });
        else if (color) run(actionChangeBackgroundColor, { currentItemBackgroundColor: color });
      });
    }
    if (asked.panel === "font" && at.form === "panel")
      app.excalidrawContainerValue.container?.querySelector<HTMLElement>('[data-options] [aria-label="Font"] button')?.focus();
    else setOpen(asked.panel);
  }, [asked]);

  // Copying as an image has a key as well; it isn't one of the engine's actions.
  useEffect(() => {
    const canvas = app.excalidrawContainerValue.container;
    const listen = (e: globalThis.KeyboardEvent) => {
      if (!e.shiftKey || !e.altKey || e.ctrlKey || e.metaKey || e.code !== "KeyC" || e.target instanceof HTMLTextAreaElement) return;
      e.preventDefault();
      e.stopPropagation();
      copyAsImage(app);
    };
    canvas?.addEventListener("keydown", listen);
    return () => canvas?.removeEventListener("keydown", listen);
  }, [app]);

  // Menus and popovers are outside the canvas, but their events come by here: those are all their own, except for shortcuts such as Undo.
  const own = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey) return;
    if (!e.currentTarget.contains(e.target as Node) || OWN.includes(e.key)) e.stopPropagation();
  };
  const popups = useMemo(() => ({ open, setOpen, side: at.form === "row" ? ("top" as const) : ("right" as const), keys }), [open, at.form]);

  const undo = (
    <div className="flex gap-0.5" role="group" aria-label="History">
      <Act name="Undo" hint="Ctrl+Z" disabled={app.history.isUndoStackEmpty} onClick={() => run(app.actionManager.actions.undo)}>
        {UndoIcon}
      </Act>
      <Act name="Redo" hint={REDO[0]} disabled={app.history.isRedoStackEmpty} onClick={() => run(app.actionManager.actions.redo)}>
        {RedoIcon}
      </Act>
    </div>
  );
  const percent = Math.round(state.zoom.value * 100);
  const corner = (
    <div className="flex gap-2">
      <div className={cn(bar, "flex gap-0.5 p-0.5")} role="group" aria-label="Zoom">
        <Act name="Zoom out" hint="Ctrl+−" onClick={() => run(actionZoomOut)}>
          {ZoomOutIcon}
        </Act>
        <Act name={`${percent} %, back to actual size`} hint="Ctrl+0" className="w-12 text-xs tabular-nums pointer-coarse:w-13" onClick={() => run(actionResetZoom)}>
          {percent}%
        </Act>
        <Act name="Zoom in" hint="Ctrl++" onClick={() => run(actionZoomIn)}>
          {ZoomInIcon}
        </Act>
      </div>
      <div className={cn(bar, "p-0.5")}>{undo}</div>
    </div>
  );
  /** How much the toolbar and what is above it take at the bottom. */
  const below = 12 + at.tap + 10 + (at.beside ? 12 : at.tap + 22);
  const place = { top: 8, maxHeight: `calc(100% - ${8 + below}px)` };
  const menu = (
    <div className={cn(bar, "flex-none p-0.5")}>
      <MainMenu onClear={onClear} onHelp={() => setOpen("help")} />
    </div>
  );

  return (
    <Popups.Provider value={popups}>
      <div
        className="pointer-events-none absolute inset-0 z-4"
        onKeyDown={own}
        onKeyDownCapture={() => void (keys.current = true)}
        onPointerDownCapture={() => void (keys.current = false)}
      >
        {options && at.form === "panel" && <PropertiesPanel className="absolute left-2" style={place} />}
        {options && at.form === "strip" && <PropertiesStrip className="absolute left-2" style={place} />}

        <div className={cn("absolute inset-x-0 bottom-3 flex flex-col items-center gap-2", touch ? "px-1" : "px-2")}>
          {state.multiElement && (
            <div className={cn(bar, "p-1")}>
              <Button type="button" variant="ghost" className="pointer-coarse:h-11" onClick={() => run(actionFinalize)}>
                Finish the line
              </Button>
            </div>
          )}
          {at.form === "row" ? (
            <div className="flex w-full items-end justify-between gap-2 max-[380px]:gap-1 max-[380px]:[&_button]:size-10">
              <div className={cn(bar, "flex-none p-1 max-[380px]:p-0.5")}>{undo}</div>
              {options && <PropertiesStrip row className="min-w-0" />}
            </div>
          ) : (
            !at.beside && (
              <div className="flex w-full justify-between">
                {corner}
                {!at.menuBeside && menu}
              </div>
            )
          )}
          <div className="flex max-w-full items-center gap-1.5">
            <Toolbar tools={at.tools} more={at.more} tap={at.tap} />
            {at.form === "row" && <MainMenu className={cn(bar, "flex-none")} style={{ width: at.tap, height: at.tap + 10 }} onClear={onClear} onHelp={() => setOpen("help")} />}
          </div>
        </div>
        {at.beside && <div className="absolute bottom-3 left-2">{corner}</div>}
        {at.menuBeside && <div className="absolute right-2 bottom-3">{menu}</div>}
        <Context />
        <Help open={open === "help"} onClose={() => setOpen(null)} />
      </div>
    </Popups.Provider>
  );
}

/** The key of a tool, in its corner. */
const Badge = ({ children }: { children: string }) => (
  <span className="absolute right-[3px] bottom-px text-[9px] leading-[1.2] font-normal text-muted-foreground opacity-80 pointer-coarse:hidden" aria-hidden="true">
    {children}
  </span>
);

function Toolbar({ tools: list, more, tap }: { tools: ToolName[]; more: ToolName[]; tap: number }) {
  const { app, state } = useActions();
  const back = useBack();
  const now = state.activeTool.type;
  const locked = state.activeTool.locked;
  const size = { width: tap, height: tap };
  const hidden = more.find((t) => t === now) as Drawing | undefined;
  /** One stop for the Tab key: the arrows go on from there. */
  const stop = list.includes(now as ToolName) ? now : hidden ? "more" : "selection";
  const move = (e: KeyboardEvent<HTMLElement>) => {
    const all = [...e.currentTarget.querySelectorAll("button")];
    const from = all.indexOf(e.target as HTMLButtonElement);
    const to = { ArrowRight: from + 1, ArrowLeft: from - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to === undefined || from < 0) return;
    e.preventDefault();
    all[(to + all.length) % all.length].focus();
  };
  const button = (type: Drawing): ReactNode => {
    const { name, letter, digit, icon, filled } = tools[type];
    return (
      <Tap
        key={type}
        style={size}
        className={filled ? "aria-pressed:[&_svg]:fill-current" : undefined}
        tabIndex={stop === type ? 0 : -1}
        aria-label={name}
        aria-keyshortcuts={digit ? `${letter} ${digit}` : letter}
        title={titled(name, digit ? `${letter} or ${digit}` : letter)}
        aria-pressed={now === type}
        onClick={(e) => {
          app.setActiveTool({ type });
          back(e);
        }}
      >
        {icon}
        <Badge>{letter}</Badge>
      </Tap>
    );
  };
  return (
    <div className={cn(bar, "flex max-w-full items-center gap-0.5 p-1")} role="toolbar" aria-label="Drawing tools" onKeyDown={move}>
      {list.includes("lock") && (
        <>
          <Act name={LOCK} hint="Q" style={size} tabIndex={-1} aria-pressed={locked} onClick={() => app.toggleLock()}>
            {locked ? LockedIcon : UnlockedIcon}
            <Badge>Q</Badge>
          </Act>
          <i className="mx-[3px] h-[15px] w-px flex-none bg-border" />
        </>
      )}
      {list.map((t) => t !== "lock" && button(t))}
      {more.length > 0 && <More more={more} hidden={hidden} locked={locked} size={size} tabIndex={stop === "more" ? 0 : -1} />}
    </div>
  );
}

/** The tools that don't fit. It shows the one in use. */
function More({ more, hidden, locked, size, tabIndex }: { more: ToolName[]; hidden?: Drawing; locked: boolean; size: object; tabIndex: number }) {
  const { app } = useActions();
  const icon = hidden ? tools[hidden].icon : DotsHorizontalIcon;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Tap style={size} tabIndex={tabIndex} aria-label={hidden ? `More tools, ${tools[hidden].name} in use` : "More tools"} title="More tools" aria-pressed={!!hidden}>
          {icon}
        </Tap>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="end"
        sideOffset={10}
        collisionPadding={8}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          app.focusContainer();
        }}
      >
        {more.map((t) => {
          if (t === "lock")
            return (
              <Item key={t} icon={locked ? LockedIcon : UnlockedIcon} shortcut="Q" onSelect={() => app.toggleLock()}>
                {locked ? "Put the tool down after drawing" : LOCK}
              </Item>
            );
          const { name, letter, digit, icon: tool } = tools[t];
          return (
            <Item key={t} icon={tool} shortcut={digit ? `${letter} or ${digit}` : letter} onSelect={() => app.setActiveTool({ type: t })}>
              {name}
            </Item>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
