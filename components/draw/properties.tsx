"use client";

// The options of the tool in hand, or of what is selected, in Excalidraw's
// order. One list of parts, shown as a panel, as icons down the left side, or
// as icons above the toolbar.
import { useRef, type CSSProperties, type ReactNode, type SyntheticEvent } from "react";
import { cn } from "cn";
import { ARROWHEADS, levelOf, widthOf, WIDTHS } from "@/lib/draw/options";
import { TRANSPARENT } from "@/lib/draw/palette";
import {
  actionAlignBottom,
  actionAlignHorizontallyCentered,
  actionAlignLeft,
  actionAlignRight,
  actionAlignTop,
  actionAlignVerticallyCentered,
  actionBringForward,
  actionBringToFront,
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
  actionCopyStyles,
  actionDeleteSelected,
  actionDistributeHorizontally,
  actionDistributeVertically,
  actionDuplicateSelection,
  actionFlipHorizontal,
  actionFlipVertical,
  actionGroup,
  actionPasteStyles,
  actionSendBackward,
  actionSendToBack,
  actionToggleElementLock,
  actionToggleLinearEditor,
  actionUngroup,
  canChangeRoundness,
  canHaveArrowheads,
  copiedStyles,
  getBoundTextElement,
  getFormValue,
  getTargetElements,
  hasBackground,
  hasBoundTextElement,
  hasStrokeColor,
  hasStrokeStyle,
  hasStrokeWidth,
  isElbowArrow,
  isTextElement,
  shouldAllowVerticalAlign,
  suppportsHorizontalAlign,
  type AppState,
  type ExcalidrawElement,
} from "@excalidraw/excalidraw";
import { ColorPop, Colors } from "./colors";
import {
  AdjustmentsIcon,
  AlignBottomIcon,
  AlignLeftIcon,
  AlignRightIcon,
  AlignTopIcon,
  ArrangeIcon,
  BringForwardIcon,
  BringToFrontIcon,
  CenterHorizontallyIcon,
  CenterVerticallyIcon,
  CodeIcon,
  DistributeHorizontallyIcon,
  DistributeVerticallyIcon,
  DuplicateIcon,
  EdgeRoundIcon,
  EdgeSharpIcon,
  ElbowArrowIcon,
  FlipHorizontalIcon,
  FlipVerticalIcon,
  FontFamilyNormalIcon,
  FontSizeExtraLargeIcon,
  FontSizeLargeIcon,
  FontSizeMediumIcon,
  FontSizeSmallIcon,
  FreedrawIcon,
  GroupIcon,
  LineEditorIcon,
  LockedIcon,
  PaintIcon,
  PasteIcon,
  RoundArrowIcon,
  SendBackwardIcon,
  SendToBackIcon,
  SharpArrowIcon,
  StrokeStyleDashedIcon,
  StrokeStyleDottedIcon,
  StrokeStyleSolidIcon,
  StrokeWidthBaseIcon,
  StrokeWidthBoldIcon,
  StrokeWidthExtraBoldIcon,
  TextAlignBottomIcon,
  TextAlignCenterIcon,
  TextAlignLeftIcon,
  TextAlignMiddleIcon,
  TextAlignRightIcon,
  TextAlignTopIcon,
  TextSizeIcon,
  TrashIcon,
  UngroupIcon,
  UnlockedIcon,
} from "./excalidraw-icons";
import { FillIcon, HeadIcon, SloppyIcon } from "./icons";
import { Act, bar, Choices, Pop, Section, TO_BACK, TO_FRONT, useActions, type Engine } from "./parts";

const fills = [
  { value: "hachure", name: "Hachure", icon: <FillIcon fill="hachure" /> },
  { value: "cross-hatch", name: "Cross-hatch", icon: <FillIcon fill="cross-hatch" /> },
  { value: "solid", name: "Solid", icon: <FillIcon fill="solid" /> },
];
const widths = WIDTHS.map((w, i) => ({ value: i, name: w.name, icon: [StrokeWidthBaseIcon, StrokeWidthBoldIcon, StrokeWidthExtraBoldIcon][i] }));
const styles = [
  { value: "solid", name: "Solid line", icon: StrokeStyleSolidIcon },
  { value: "dashed", name: "Dashed", icon: StrokeStyleDashedIcon },
  { value: "dotted", name: "Dotted", icon: StrokeStyleDottedIcon },
];
const sloppiness = ["Architect", "Artist", "Cartoonist"].map((name, value) => ({ value, name, icon: <SloppyIcon level={value} /> }));
const edges = [
  { value: "sharp", name: "Sharp", icon: EdgeSharpIcon },
  { value: "round", name: "Round", icon: EdgeRoundIcon },
];
const arrowTypes = [
  { value: "sharp", name: "Sharp arrow", icon: SharpArrowIcon },
  { value: "round", name: "Curved arrow", icon: RoundArrowIcon },
  { value: "elbow", name: "Elbow arrow", icon: ElbowArrowIcon },
] as const;
const headNames = [
  "None", "Arrow", "Triangle", "Triangle, outline", "Circle", "Circle, outline", "Diamond", "Diamond, outline", "Bar",
  "Crow’s foot, one", "Crow’s foot, many", "Crow’s foot, one or many",
];
const fonts = [
  { value: 5, name: "Hand-drawn", icon: FreedrawIcon },
  { value: 20, name: "Normal", icon: FontFamilyNormalIcon },
  { value: 8, name: "Code", icon: CodeIcon },
];
const sizes = [
  { value: 16, name: "Small", icon: FontSizeSmallIcon },
  { value: 20, name: "Medium size", icon: FontSizeMediumIcon },
  { value: 28, name: "Large", icon: FontSizeLargeIcon },
  { value: 36, name: "Extra large", icon: FontSizeExtraLargeIcon },
];
const aligns = [
  { value: "left", name: "Left", icon: TextAlignLeftIcon },
  { value: "center", name: "Centre", icon: TextAlignCenterIcon },
  { value: "right", name: "Right", icon: TextAlignRightIcon },
];
const verticals = [
  { value: "top", name: "Top", icon: TextAlignTopIcon },
  { value: "middle", name: "Middle", icon: TextAlignMiddleIcon },
  { value: "bottom", name: "Bottom", icon: TextAlignBottomIcon },
];

/** Whether there is anything to choose for. */
export const hasOptions = (app: Engine, state: AppState) =>
  !!state.editingTextElement ||
  !!app.scene.getSelectedElements(state).length ||
  !["selection", "eraser", "hand"].includes(state.activeTool.type);

/** The parts that apply to the tool or the selection. */
function useParts() {
  const { app, state, run, can } = useActions();
  const all = app.scene.getNonDeletedElementsMap();
  const elements = app.scene.getNonDeletedElements();
  const targets = getTargetElements(all, state);
  const tool = state.activeTool.type;
  type Type = Parameters<typeof hasBackground>[0];
  const any = (test: (type: Type) => boolean) => test(tool as Type) || targets.some((e) => test(e.type));
  // A shape with its own text counts as one.
  const single = targets.length === 2 && targets.some((e) => hasBoundTextElement(e));
  const editing = !!(state.editingTextElement || state.newElement);
  const selected = targets.length > 0 && !editing;
  const several = selected && targets.length > 1 && !single;

  /** What the selected have in common, or what is drawn next. */
  function value<T extends string | number>(of: (e: ExcalidrawElement) => T | null | undefined, applies: (e: ExcalidrawElement) => boolean, next: T): T | undefined {
    return getFormValue<T>(elements, state, (e) => of(e) ?? null, applies, (some) => (some ? null : next)) ?? undefined;
  }
  /** For text, also the text in a shape. */
  const textOf = (e: ExcalidrawElement) => (isTextElement(e) ? e : getBoundTextElement(e, all));
  const words = <T extends string | number>(of: (e: NonNullable<ReturnType<typeof textOf>>) => T, next: T) =>
    value<T>((e) => { const text = textOf(e); return text && of(text); }, (e) => !!textOf(e), next);

  const background = value((e) => e.backgroundColor, (e) => hasBackground(e.type), state.currentItemBackgroundColor);
  const width = value(widthOf, (e) => hasStrokeWidth(e.type), levelOf(state.currentItemStrokeWidth) ?? 1);
  const opacity = value((e) => e.opacity, () => true, state.currentItemOpacity);
  const head = (end: "start" | "end") => {
    const next = end === "start" ? state.currentItemStartArrowhead : state.currentItemEndArrowhead;
    return value((e) => (e.type === "arrow" ? ((end === "start" ? e.startArrowhead : e.endArrowhead) ?? "none") : null), (e) => e.type === "arrow", next ?? "none");
  };
  const arrowType = value((e) => (e.type !== "arrow" ? null : isElbowArrow(e) ? "elbow" : e.roundness ? "round" : "sharp"), (e) => e.type === "arrow", state.currentItemArrowType);
  const pen = targets.length ? targets.every((e) => e.type === "freedraw") : tool === "freedraw";

  const stroke = {
    kind: "stroke" as const,
    value: value((e) => e.strokeColor, (e) => hasStrokeColor(e.type), state.currentItemStrokeColor),
    onChoose: (color: string) => run(actionChangeStrokeColor, { currentItemStrokeColor: color }),
  };
  const fill = {
    kind: "background" as const,
    value: background,
    onChoose: (color: string) => run(actionChangeBackgroundColor, { currentItemBackgroundColor: color }),
  };
  const filled =
    (hasBackground(tool as Type) && state.currentItemBackgroundColor !== TRANSPARENT) ||
    targets.some((e) => hasBackground(e.type) && e.backgroundColor !== TRANSPARENT);
  const arrow = any((t) => t === "arrow");
  const text = any((t) => t === "text");
  const lock = targets.every((e) => e.locked) && targets.length > 0;

  const look = (
    <>
      {filled && (
        <Choices label="Fill" options={fills} value={value((e) => e.fillStyle, (e) => hasBackground(e.type), state.currentItemFillStyle)} onChoose={(v) => run(actionChangeFillStyle, v)} />
      )}
      {any(hasStrokeWidth) && (
        <Choices label="Width" options={widths} value={width} onChoose={(level) => run(actionChangeStrokeWidth, pen ? WIDTHS[level].pen : WIDTHS[level].line)} />
      )}
      {any(hasStrokeStyle) && (
        <>
          <Choices label="Line" options={styles} value={value((e) => e.strokeStyle, (e) => hasStrokeStyle(e.type), state.currentItemStrokeStyle)} onChoose={(v) => run(actionChangeStrokeStyle, v)} />
          <Choices label="Sloppiness" options={sloppiness} value={value((e) => e.roughness, (e) => hasStrokeStyle(e.type), state.currentItemRoughness)} onChoose={(v) => run(actionChangeSloppiness, v)} />
        </>
      )}
      {any(canChangeRoundness) && (
        <Choices
          label="Edges"
          options={edges}
          value={value((e) => (e.roundness ? "round" : "sharp"), (e) => canChangeRoundness(e.type), state.currentItemRoundness)}
          onChoose={(v) => run(actionChangeRoundness, v)}
        />
      )}
    </>
  );
  const arrows = (
    <>
      <Choices label="Arrow" options={arrowTypes} value={arrowType as (typeof arrowTypes)[number]["value"]} onChoose={(v) => run(actionChangeArrowType, v)} />
      {any(canHaveArrowheads) && (
        <Section label="Ends">
          <Head start value={head("start")} />
          <Head value={head("end")} />
        </Section>
      )}
    </>
  );
  const letters = (
    <>
      <Choices label="Font" options={fonts} value={words((t) => t.fontFamily, state.currentItemFontFamily)} onChoose={(v) => run(actionChangeFontFamily, v)} />
      <Choices label="Size" options={sizes} value={words((t) => t.fontSize, state.currentItemFontSize)} onChoose={(v) => run(actionChangeFontSize, v)} />
      {(tool === "text" || suppportsHorizontalAlign(targets, all)) && (
        <Choices label="Align text" options={aligns} value={words((t) => t.textAlign, state.currentItemTextAlign)} onChoose={(v) => run(actionChangeTextAlign, v)} />
      )}
      {shouldAllowVerticalAlign(targets, all) && (
        <Choices label="In the shape" options={verticals} value={words((t) => t.verticalAlign, "middle")} onChoose={(v) => run(actionChangeVerticalAlign, v)} />
      )}
    </>
  );
  const seen = <Opacity value={opacity} />;
  const layers = (
    <Section label="Layers">
      <Act name="Send to back" hint={TO_BACK} onClick={() => run(actionSendToBack)}>{SendToBackIcon}</Act>
      <Act name="Send backward" hint="Ctrl+[" onClick={() => run(actionSendBackward)}>{SendBackwardIcon}</Act>
      <Act name="Bring forward" hint="Ctrl+]" onClick={() => run(actionBringForward)}>{BringForwardIcon}</Act>
      <Act name="Bring to front" hint={TO_FRONT} onClick={() => run(actionBringToFront)}>{BringToFrontIcon}</Act>
    </Section>
  );
  const align = several && can(actionAlignLeft) && (
    <Section label="Align" className="grid w-max grid-cols-4">
      <Act name="Align left" hint="Ctrl+Shift+←" onClick={() => run(actionAlignLeft)}>{AlignLeftIcon}</Act>
      <Act name="Centre horizontally" onClick={() => run(actionAlignHorizontallyCentered)}>{CenterHorizontallyIcon}</Act>
      <Act name="Align right" hint="Ctrl+Shift+→" onClick={() => run(actionAlignRight)}>{AlignRightIcon}</Act>
      {targets.length > 2 ? (
        <Act name="Distribute horizontally" hint="Alt+H" onClick={() => run(actionDistributeHorizontally)}>{DistributeHorizontallyIcon}</Act>
      ) : (
        <span />
      )}
      <Act name="Align top" hint="Ctrl+Shift+↑" onClick={() => run(actionAlignTop)}>{AlignTopIcon}</Act>
      <Act name="Centre vertically" onClick={() => run(actionAlignVerticallyCentered)}>{CenterVerticallyIcon}</Act>
      <Act name="Align bottom" hint="Ctrl+Shift+↓" onClick={() => run(actionAlignBottom)}>{AlignBottomIcon}</Act>
      {targets.length > 2 && <Act name="Distribute vertically" hint="Alt+V" onClick={() => run(actionDistributeVertically)}>{DistributeVerticallyIcon}</Act>}
    </Section>
  );
  const duplicate = selected && <Act name="Duplicate" hint="Ctrl+D" onClick={() => run(actionDuplicateSelection)}>{DuplicateIcon}</Act>;
  const remove = selected && <Act name="Delete" hint="Del" onClick={() => run(actionDeleteSelected)}>{TrashIcon}</Act>;
  const others = (
    <>
      {can(actionGroup) && <Act name="Group" hint="Ctrl+G" onClick={() => run(actionGroup)}>{GroupIcon}</Act>}
      {can(actionUngroup) && <Act name="Ungroup" hint="Ctrl+Shift+G" onClick={() => run(actionUngroup)}>{UngroupIcon}</Act>}
      <Act name="Flip horizontally" hint="Shift+H" onClick={() => run(actionFlipHorizontal)}>{FlipHorizontalIcon}</Act>
      <Act name="Flip vertically" hint="Shift+V" onClick={() => run(actionFlipVertical)}>{FlipVerticalIcon}</Act>
      <Act name="Copy style" hint="Ctrl+Alt+C" onClick={() => run(actionCopyStyles)}>{PaintIcon}</Act>
      <Act name="Paste style" hint="Ctrl+Alt+V" disabled={copiedStyles === "{}"} onClick={() => run(actionPasteStyles)}>{PasteIcon}</Act>
      {can(actionToggleLinearEditor) && <Act name="Edit the points" hint="Ctrl+Enter" onClick={() => run(actionToggleLinearEditor)}>{LineEditorIcon}</Act>}
      <Act name={lock ? "Unlock" : "Lock"} hint="Ctrl+Shift+L" onClick={() => run(actionToggleElementLock)}>{lock ? UnlockedIcon : LockedIcon}</Act>
    </>
  );
  return {
    selected,
    colors: any(hasStrokeColor) && stroke,
    fill: any(hasBackground) && fill,
    look: any(hasStrokeWidth) && look,
    arrows: arrow && arrows,
    arrowType,
    letters: (text || targets.some((e) => hasBoundTextElement(e))) && letters,
    seen,
    layers,
    align,
    duplicate,
    remove,
    others: selected && others,
  };
}

function Head({ value, start }: { value: string | undefined; start?: boolean }) {
  const { run } = useActions();
  const name = start ? "Start of the arrow" : "End of the arrow";
  return (
    <Pop
      name={name}
      className="w-[70px] border border-input pointer-coarse:w-[88px]"
      icon={value ? <HeadIcon head={value} start={start} /> : <span className="h-px w-3 bg-current" />}
    >
      {(close) => (
        <Section label={name} className="grid grid-cols-4">
          {ARROWHEADS.map((head, i) => (
            <Act
              key={headNames[i]}
              name={headNames[i]}
              className="w-11"
              aria-pressed={value === (head ?? "none")}
              onClick={() => {
                run(actionChangeArrowhead, { position: start ? "start" : "end", type: head });
                close();
              }}
            >
              <HeadIcon head={head} start={start} />
            </Act>
          ))}
        </Section>
      )}
    </Pop>
  );
}

function Opacity({ value }: { value: number | undefined }) {
  const { run } = useActions();
  const moved = useRef(false);
  const done = (e: SyntheticEvent<HTMLInputElement>) => {
    if (moved.current) run(actionChangeOpacity, { opacity: Number(e.currentTarget.value) });
    moved.current = false;
  };
  return (
    <div role="group" aria-label="Opacity" className="min-w-[160px]">
      <p className="mb-2 flex justify-between text-xs text-muted-foreground" aria-hidden="true">
        Opacity <span className="tabular-nums">{value ?? "–"}</span>
      </p>
      <input
        type="range"
        className="h-4 w-full cursor-pointer accent-brand pointer-coarse:h-9"
        aria-label="Opacity"
        min={10}
        max={100}
        step={10}
        value={value ?? 100}
        onChange={(e) => {
          moved.current = true;
          run(actionChangeOpacity, { opacity: Number(e.target.value), live: true });
        }}
        onPointerUp={done}
        onKeyUp={done}
        onBlur={done}
      />
    </div>
  );
}

/** Every option at once. */
export function PropertiesPanel({ className, style }: { className?: string; style?: CSSProperties }) {
  const p = useParts();
  return (
    <div
      role="region"
      aria-label="Options"
      data-options
      style={style}
      className={cn(bar, "App-menu__left flex w-[212px] flex-col gap-3 overflow-y-auto p-3 pointer-coarse:w-max [scrollbar-width:thin]", className)}
    >
      {p.colors && <Colors {...p.colors} />}
      {p.fill && <Colors {...p.fill} />}
      {p.look}
      {p.arrows}
      {p.letters}
      {p.seen}
      {p.layers}
      {p.align}
      {p.selected && (
        <Section label="Actions">
          {p.duplicate}
          {p.remove}
          {p.others}
        </Section>
      )}
    </div>
  );
}

/** The same behind a few icons. */
export function PropertiesStrip({ row, className, style }: { row?: boolean; className?: string; style?: CSSProperties }) {
  const p = useParts();
  const pop = (id: string, name: string, icon: ReactNode, inside: ReactNode) => (
    <Pop id={id} name={name} icon={icon}>
      {inside}
    </Pop>
  );
  return (
    <div
      role="region"
      aria-label="Options"
      data-options
      style={style}
      className={cn(
        bar,
        "App-menu__left flex gap-0.5 p-1 [scrollbar-width:none] [&>*]:flex-none",
        row ? "overflow-x-auto max-[380px]:p-0.5" : "flex-col overflow-y-auto",
        className,
      )}
    >
      {p.colors && <ColorPop {...p.colors} />}
      {p.fill && <ColorPop {...p.fill} />}
      {p.look && pop("look", "Width and style", AdjustmentsIcon, (
        // Side by side over the toolbar, where height is short.
        <div className={cn("flex gap-3", row ? "max-w-[290px] flex-wrap max-[380px]:gap-x-0.5" : "flex-col")}>{p.look}{p.seen}</div>
      ))}
      {p.arrows && pop("arrow", "Arrow options", (arrowTypes.find((a) => a.value === p.arrowType) ?? arrowTypes[0]).icon, p.arrows)}
      {p.letters && pop("font", "Text options", TextSizeIcon, <>{p.letters}{!p.look && p.seen}</>)}
      {pop("arrange", p.selected ? "Arrange" : "Layers", ArrangeIcon, (
        <>
          {p.layers}
          {p.align}
          {p.others && (
            <Section label="Actions" className="grid w-max grid-cols-4">
              {p.others}
            </Section>
          )}
        </>
      ))}
      {!row && p.duplicate}
      {p.remove}
    </div>
  );
}
