"use client";

// How a row is drawn, and what else can be done with it.
import { useState, type ComponentProps, type CSSProperties, type ReactNode } from "react";
import { ArrowDown, ArrowUp, FolderMinus, Lock, Move, MoveHorizontal, MoveVertical, Trash2 } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { StrokeStyleDashedIcon, StrokeStyleDottedIcon, StrokeStyleSolidIcon, StrokeWidthBaseIcon, StrokeWidthBoldIcon, StrokeWidthExtraBoldIcon, DotsHorizontalIcon, DuplicateIcon } from "@/components/draw/excalidraw-icons";
import { paint, STROKES } from "@/lib/draw/palette";
import { useLook } from "@/lib/draw/theme";
import { endOf, step } from "@/lib/plot/folders";
import { shownName } from "@/lib/plot/read";
import { FILLED } from "@/lib/plot/paint";
import { SHADE, type Column, type Look, type Maths, type Picture, type Row } from "@/lib/plot/state";
import { Act, Choices, Entry, Pop, Section, Tap, usePadState, usePlot, type Choice } from "./parts";

const NAMES: Record<string, string> = {
  $ink: "Ink", $accent: "Accent", $brown: "Brown", $red: "Red", $pink: "Pink", $grape: "Grape", $purple: "Purple",
  $blue: "Blue", $cyan: "Cyan", $teal: "Teal", $green: "Green", $yellow: "Yellow", $orange: "Orange",
};
const WIDTHS: Choice<number | undefined>[] = [
  { value: 0, name: "Thin", icon: StrokeWidthBaseIcon },
  { value: undefined, name: "Medium", icon: StrokeWidthBoldIcon },
  { value: 2, name: "Thick", icon: StrokeWidthExtraBoldIcon },
];
const LINES: Choice<Look["line"]>[] = [
  { value: undefined, name: "Solid", icon: StrokeStyleSolidIcon },
  { value: "dashed", name: "Dashed", icon: StrokeStyleDashedIcon },
  { value: "dotted", name: "Dotted", icon: StrokeStyleDottedIcon },
];
const Glyph = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    {children}
  </svg>
);
const DOTS: Choice<Look["dot"]>[] = [
  { value: undefined, name: "Dot", icon: <Glyph><circle cx="10" cy="10" r="4" fill="currentColor" stroke="none" /></Glyph> },
  { value: "open", name: "Ring", icon: <Glyph><circle cx="10" cy="10" r="3.8" /></Glyph> },
  { value: "cross", name: "Cross", icon: <Glyph><path d="m6.5 6.5 7 7m0-7-7 7" /></Glyph> },
];
const Square = ({ filled }: { filled?: boolean }) => (
  <Glyph>
    <path d="M4 14c2.500-7 9.500-7 12 0Z" fill={filled ? "currentColor" : "none"} fillOpacity=".35" strokeLinejoin="round" />
  </Glyph>
);
const SHADING: Choice<boolean | undefined>[] = [
  { value: undefined, name: "Shaded", icon: <Square filled /> },
  { value: true, name: "Outline only", icon: <Square /> },
];

type Drag = Maths["drag"] | Column["drag"];
const WAYS: Choice<Drag>[] = [
  { value: "x", name: "Only sideways", icon: <MoveHorizontal /> },
  { value: "y", name: "Only up and down", icon: <MoveVertical /> },
];
/** A point goes where its formula lets it, unless told otherwise; those of a table stay, unless told otherwise. */
const DRAGS = {
  maths: [{ value: undefined, name: "As its formula allows", icon: <Move /> }, ...WAYS, { value: "none", name: "Not at all", icon: <Lock /> }] as Choice<Drag>[],
  table: [{ value: undefined, name: "Not at all", icon: <Lock /> }, { value: "xy", name: "Any way", icon: <Move /> }, ...WAYS] as Choice<Drag>[],
};

/** How much there is of something, from `least` to all of it. */
function Share({ label, value, least, onChange }: { label: string; value: number; least: number; onChange: (v: number) => void }) {
  const { pad } = usePlot();
  return (
    <label className="flex items-center gap-2.5 text-xs text-muted-foreground">
      <span className="w-14">{label}</span>
      <input
        type="range"
        className="plot-slider min-w-0 flex-1 rounded-full outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand"
        style={{ "--share": (value - least) / (1 - least), "--line": "var(--brand)" } as CSSProperties}
        aria-valuetext={`${Math.round(value * 100)}%`}
        min={least}
        max={1}
        step={0.05}
        value={value}
        onPointerDown={() => pad.settle()}
        onPointerUp={() => pad.settle()}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className="w-9 text-right tabular-nums">{Math.round(value * 100)}%</span>
    </label>
  );
}

const Wrong = ({ children }: { children?: string }) =>
  children && (
    <p className="max-w-[232px] pt-1 text-[12.5px] leading-[1.4] text-warn pointer-coarse:max-w-[306px]" role="status">
      {children}
    </p>
  );
/** Something to write about a row, beside its name, and what is wrong with it below. */
function Line({ label, name, wrong, ...entry }: { label: string; name: string; wrong?: string } & Omit<ComponentProps<typeof Entry>, "label" | "className">) {
  return (
    <div>
      <label className="flex items-center gap-2.5 text-xs text-muted-foreground">
        <span className="w-14">{name}</span>
        <Entry label={label} className="min-w-0 flex-1 text-foreground" {...entry} />
      </label>
      <Wrong>{wrong}</Wrong>
    </div>
  );
}

function Colors({ value, onChoose }: { value?: string; onChoose: (color: string) => void }) {
  // The accent may change while it is open.
  useLook();
  return (
    <Section label="Colour" className="w-[232px] gap-1 pointer-coarse:w-[306px]">
      {STROKES.map((color) => (
        <Act
          key={color}
          name={NAMES[color]}
          aria-pressed={value === color}
          className="size-[29px] rounded-[6px] outline-offset-2 aria-pressed:outline-[1.5px] aria-pressed:outline-brand aria-pressed:outline-solid pointer-coarse:size-10 pointer-coarse:rounded-[8px]"
          onClick={() => onChoose(color)}
        >
          <span className="absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--foreground)_14%,transparent)]" style={{ background: paint(color) }} aria-hidden="true" />
        </Act>
      ))}
    </Section>
  );
}

/** What a row is made of, to offer only what changes something. */
function kindsOf(pad: ReturnType<typeof usePlot>["pad"], id: string, column?: number) {
  const { work } = pad;
  const flat = (work.flat.get(id)?.drawn ?? []).filter((d) => column === undefined || d.column === column);
  const solid = (work.solid.get(id)?.built ?? []).filter((d) => column === undefined || d.column === column);
  return {
    line: flat.some((d) => d.as === "line" || d.as === "lines") || solid.some((d) => d.as === "trail"),
    dots: flat.some((d) => d.as === "points"),
    points: flat.some((d) => d.as === "points") || solid.some((d) => d.as === "points"),
    shade: flat.some((d) => d.as === "inside" || (d.as === "line" && d.shade) || (d.as === "lines" && d.closed)),
    mesh: solid.some((d) => d.as === "mesh"),
    filled: solid.some((d) => d.as === "mesh" && d.filled),
  };
}

/** The button at the end of a row, and what it opens. */
export function RowMenu({ row }: { row: Row }) {
  const { touch } = usePlot();
  return (
    <Pop
      name="Look"
      side={touch ? "top" : "right"}
      align={touch ? "end" : "start"}
      trigger={
        <Tap className="size-7 text-muted-foreground aria-expanded:bg-accent" aria-label="More" title="More">
          {DotsHorizontalIcon}
        </Tap>
      }
    >
      {(close) => <Panel row={row} close={close} />}
    </Pop>
  );
}

function Panel({ row, close }: { row: Row; close: () => void }) {
  const { pad } = usePlot();
  const draws = usePadState((s) => s.draws.has(row.id));
  const up = usePadState((s) => !!step(s.plot.rows, row.id, -1));
  const down = usePadState((s) => !!step(s.plot.rows, row.id, 1));
  const rows = usePadState((s) => s.plot.rows);
  const folders = row.kind === "folder" ? [] : rows.filter((r) => r.kind === "folder");
  const [column, setColumn] = useState(1);
  const table = row.kind === "table" ? row : undefined;
  const at = table ? Math.min(column, table.columns.length - 1) : undefined;
  const look: Look | Column | undefined = row.kind === "maths" ? row : table && at ? table.columns[at] : undefined;
  const kinds = kindsOf(pad, row.id, at);
  const reading = usePadState((s) => s.readings[row.id]);
  const space = usePadState((s) => s.plot.space);
  const set = (next: Partial<Look> & Partial<Pick<Column, "joined">> & { drag?: Drag }, merge?: string) => {
    if (table && at) pad.column(row.id, at, next as Partial<Column>, merge && `${merge} ${row.id} ${at}`);
    else pad.patch<Maths>(row.id, next as Partial<Maths>, merge && `${merge} ${row.id}`);
  };
  const drag = (look as { drag?: Drag } | undefined)?.drag;
  const drags = space ? undefined : table ? (kinds.dots && !reading?.columns?.[at ?? 1] ? DRAGS.table : undefined) : reading?.moves || drag ? DRAGS.maths : undefined;
  const usual = kinds.filled ? FILLED : 1;
  const own = row.kind === "maths" || row.kind === "picture" ? row : undefined;
  const click = own && (
    <Line
      label="What a click on it does"
      name="On click"
      maxLength={400}
      placeholder="a -> a + 1"
      value={own.click ?? ""}
      wrong={own.click ? reading?.amiss?.click : undefined}
      onChange={(v) => pad.patch<Maths | Picture>(row.id, { click: v.trim() || undefined })}
    />
  );
  return (
    <>
      {table && table.columns.length > 2 && (
        <Section label="Column">
          {table.columns.slice(1).map((c, i) => (
            <Tap key={i} className="w-auto min-w-8 px-2 text-[13px] pointer-coarse:w-auto pointer-coarse:min-w-11" aria-pressed={at === i + 1} onClick={() => setColumn(i + 1)}>
              {shownName(c.latex.replace(/[{}\\ ]/g, "")) || i + 1}
            </Tap>
          ))}
        </Section>
      )}
      {look && draws && (
        <>
          <div>
            <Colors value={look.tint ? undefined : look.color} onChoose={(color) => set({ color, tint: undefined })} />
            <Entry
              label="Colour by a formula"
              className="mt-1.5 w-full"
              maxLength={200}
              placeholder="Or a formula: rgb(255, 40a, 0)"
              value={look.tint ?? ""}
              onChange={(tint) => set({ tint: tint.trim() || undefined })}
            />
            {look.tint && <Wrong>{reading?.amiss?.tint?.[at ?? 0]}</Wrong>}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-3">
            <Choices label={kinds.line || kinds.mesh ? "Width" : "Size"} options={WIDTHS} value={look.width} onChoose={(width) => set({ width })} />
            {kinds.line && <Choices label="Line" options={LINES} value={look.line} onChoose={(line) => set({ line })} />}
            {kinds.dots && <Choices label="Points" options={DOTS} value={look.dot} onChoose={(dot) => set({ dot })} />}
            {kinds.shade && <Choices label="Area" options={SHADING} value={look.hollow || undefined} onChoose={(hollow) => set({ hollow })} />}
            {table && (
              <Choices
                label="Joined"
                options={[
                  { value: undefined, name: "Points only", icon: <Glyph><circle cx="5" cy="13" r="1.8" fill="currentColor" stroke="none" /><circle cx="10" cy="7" r="1.8" fill="currentColor" stroke="none" /><circle cx="15" cy="11" r="1.8" fill="currentColor" stroke="none" /></Glyph> },
                  { value: true, name: "Joined by a line", icon: <Glyph><path d="m5 13 5-6 5 4" /><circle cx="5" cy="13" r="1.8" fill="currentColor" stroke="none" /><circle cx="10" cy="7" r="1.8" fill="currentColor" stroke="none" /><circle cx="15" cy="11" r="1.8" fill="currentColor" stroke="none" /></Glyph> },
                ]}
                value={(look as Column).joined || undefined}
                onChoose={(joined) => set({ joined })}
              />
            )}
          </div>
          {drags && <Choices label="Drag its points" options={drags} value={drag} onChoose={(drag) => set({ drag })} />}
          <div className="flex flex-col gap-2 pointer-coarse:gap-4">
            <Share label="Opacity" least={0.1} value={look.opacity ?? usual} onChange={(v) => set({ opacity: Math.abs(v - usual) < 1e-6 ? undefined : Math.min(v, 0.99) }, "opacity")} />
            {kinds.shade && !look.hollow && <Share label="Shading" least={0} value={look.fill ?? SHADE} onChange={(fill) => set({ fill: Math.abs(fill - SHADE) < 1e-6 ? undefined : fill }, "fill")} />}
          </div>
          <div className="flex flex-col gap-2">
            <Line label="Label on the plot" name="Label" maxLength={200} placeholder="a = {a}" value={look.label ?? ""} onChange={(label) => set({ label: label.trim() || undefined })} />
            {!table && click}
          </div>
        </>
      )}
      {row.kind === "picture" && (
        <div className="flex w-[232px] flex-col gap-2 pointer-coarse:w-[306px]">
          <Share label="Opacity" least={0.1} value={row.opacity ?? 1} onChange={(v) => pad.patch<Picture>(row.id, { opacity: v < 1 ? v : undefined }, `opacity ${row.id}`)} />
          {click}
        </div>
      )}
      {!!folders.length && (
        <Section label="Folder" className="max-w-[232px] pointer-coarse:max-w-[306px]">
          {[undefined, ...folders].map((f) => (
            <Tap
              key={f?.id ?? "none"}
              className="w-auto max-w-full min-w-8 px-2 text-[13px] pointer-coarse:w-auto pointer-coarse:min-w-11"
              aria-pressed={row.in === f?.id}
              onClick={() => row.in !== f?.id && pad.move(row.id, f ? { folder: f.id } : { before: rows[endOf(rows, rows.findIndex((r) => r.id === row.in))]?.id })}
            >
              <span className="truncate">{f ? f.text.trim() || "Folder" : "None"}</span>
            </Tap>
          ))}
        </Section>
      )}
      <div className={cn("flex items-center gap-0.5", (draws || row.kind === "picture") && "-mx-3 -mb-1 border-t px-3 pt-2")}>
        <Act name="Move up" hint="Alt+↑" disabled={!up} onClick={() => pad.step(row.id, -1)}>
          <ArrowUp />
        </Act>
        <Act name="Move down" hint="Alt+↓" disabled={!down} onClick={() => pad.step(row.id, 1)}>
          <ArrowDown />
        </Act>
        <Act
          name="Duplicate"
          onClick={() => {
            close();
            pad.duplicate(row.id);
          }}
        >
          {DuplicateIcon}
        </Act>
        {row.kind === "folder" && (
          <Act
            name="Take the rows out"
            onClick={() => {
              close();
              pad.ungroup(row.id);
            }}
          >
            <FolderMinus />
          </Act>
        )}
        {table && table.columns.length > 2 && at && (
          <Button variant="ghost" size="sm" className="ml-auto text-[13px] pointer-coarse:h-11" onClick={() => pad.patch(row.id, { columns: table.columns.filter((_, i) => i !== at) })}>
            Delete the column
          </Button>
        )}
        <Act
          name="Delete"
          className={cn("hover:text-danger", !(table && table.columns.length > 2) && "ml-auto")}
          onClick={() => {
            close();
            pad.remove(row.id);
          }}
        >
          <Trash2 />
        </Act>
      </div>
    </>
  );
}
