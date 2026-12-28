"use client";

// The rows of the plot: formulas, notes, tables, and folders for them.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { convertAsciiMathToLatex } from "mathlive";
import { ChevronRight, Dices, GraduationCap, MousePointerClick, Volume2, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { paint } from "@/lib/draw/palette";
import { useLook } from "@/lib/draw/theme";
import { folderOf, listed, type Place } from "@/lib/plot/folders";
import { isTeachers } from "@/lib/plot/hand";
import { minus, written } from "@/lib/plot/numbers";
import { openTone, type Tone } from "@/lib/plot/tones";
import { pastedFormulas, pastedTable } from "@/lib/plot/paste";
import { isBlank, shownName } from "@/lib/plot/read";
import { isEmptyRow, type Folder, type Maths, type Note, type Picture, type Range, type Row } from "@/lib/plot/state";
import { Dot, FolderDot, Warning } from "./dot";
import { Field, type FieldHandle } from "./field";
import { RowMenu } from "./look";
import { Entry, numberOf, Tap, usePadState, usePlot } from "./parts";
import { PlayButton, SliderLine } from "./slider";
import { Table } from "./table";

/** Long enough to finish a word. */
const LATE_MS = 1300;
const EXAMPLES: [shown: string, ...latex: string[]][] = [
  ["y = x²", "y=x^{2}"],
  ["y = a sin x", "y=a\\sin x", "a=2"],
  ["x² + y² = 25", "x^{2}+y^{2}=25"],
  ["y < x + 2", "y<x+2"],
  ["r = sin 2θ", "r=\\sin2\\theta"],
  ["z = sin x + cos y", "z=\\sin x+\\cos y"],
];

export function List() {
  const { pad, touch, setKeypad } = usePlot();
  const rows = usePadState((s) => s.plot.rows);
  const stuck = usePadState((s) => s.stuck);
  const root = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<Drag>();
  const alone = rows.length === 1 && rows[0].kind === "maths" && isEmptyRow(rows[0]);
  const last = rows.at(-1)!;
  const shown = useMemo(() => listed(rows), [rows]);
  useEffect(() => {
    pad.reveal = (id) => [...root.current!.children].find((c) => c instanceof HTMLElement && c.dataset.row === id)?.scrollIntoView({ block: "nearest" });
    return () => void (pad.reveal = undefined);
  }, [pad]);
  const number = useMemo(() => new Map(rows.map((r, i) => [r.id, i + 1])), [rows]);

  /** Moves a row, or a folder with what is in it, by what is at its left. A press that goes nowhere is a click there. */
  const hold = (e: PointerEvent<HTMLElement>, id: string) => {
    if (e.button || shown.length < 2) return;
    const own = e.currentTarget;
    const { clientX: across, clientY: start, pointerId } = e;
    const all = [...root.current!.children].filter((c) => c instanceof HTMLElement && c.dataset.row) as HTMLElement[];
    const boxes = new Map(all.map((el) => [el.dataset.row!, el.getBoundingClientRect()]));
    const block = shown.filter((r) => r.id === id || r.in === id);
    const others = shown.filter((r) => !block.includes(r));
    const from = shown.indexOf(block[0]);
    const [top, bottom] = [boxes.get(id)!.top, boxes.get(block.at(-1)!.id)!.bottom];
    const middle = (r: Row) => (boxes.get(r.id)!.top + boxes.get(r.id)!.bottom) / 2;
    let now: Drag | undefined;
    const move = (m: globalThis.PointerEvent) => {
      if (m.pointerId !== pointerId) return;
      const [by, side] = [m.clientY - start, m.clientX - across];
      if (!now) {
        if (Math.abs(by) < 6) return;
        own.setPointerCapture(pointerId);
      }
      // It has passed another once its edge is beyond that one's middle.
      let at = others.filter((r, i) => (i < from ? middle(r) <= top + by : middle(r) < bottom + by)).length;
      if (block[0].kind === "folder") while (others[at]?.in) at++;
      setDrag((now = { ids: block.map((r) => r.id), by, high: bottom - top, before: others[at]?.id, folder: block[0].kind === "folder" ? undefined : folderAt(rows, others, at, block[0].in, side) }));
    };
    const end = (u: globalThis.PointerEvent) => {
      if (u.pointerId !== pointerId) return;
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", end);
      removeEventListener("pointercancel", end);
      setDrag(undefined);
      if (!now) return;
      if (u.type === "pointerup") pad.move(id, now);
      const swallow = (click: Event) => (click.stopPropagation(), click.preventDefault());
      addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => removeEventListener("click", swallow, true));
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
  };
  const from = drag ? shown.findIndex((r) => r.id === drag.ids[0]) : -1;
  const to = drag ? (drag.before === undefined ? shown.length : shown.findIndex((r) => r.id === drag.before)) : -1;
  const shift = (id: string, index: number) => {
    if (!drag) return;
    if (drag.ids.includes(id)) return drag.by;
    return index > from && index < to ? -drag.high : index < from && index >= to ? drag.high : 0;
  };
  return (
    <ul ref={root} aria-label="Formulas" className="flex flex-col">
      {shown.map((row, i) => (
        <RowLine
          key={row.id}
          row={row}
          number={number.get(row.id)!}
          inside={drag?.ids[0] === row.id ? !!drag.folder : !!row.in}
          alone={alone}
          by={shift(row.id, i)}
          held={!!drag?.ids.includes(row.id)}
          onHold={hold}
        />
      ))}
      {stuck && (
        <li className="border-b px-3 py-2 text-[13px] text-warn" role="alert">
          This is too much to work out at once. Take something out of the last formula you changed.
        </li>
      )}
      {alone ? (
        <li className="flex flex-wrap gap-1.5 p-3" aria-label="Examples">
          {EXAMPLES.map(([shown, ...latex]) => (
            <button
              key={shown}
              type="button"
              className="h-7 rounded-full border border-input px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground pointer-coarse:h-11 pointer-coarse:px-3.5 pointer-coarse:text-[14px]"
              onClick={() => (pad.write(...latex), touch && setKeypad(false))}
            >
              {shown}
            </button>
          ))}
        </li>
      ) : (
        !(last.kind === "maths" && isEmptyRow(last) && !last.in) && (
          <li>
            <button
              type="button"
              aria-label="Add a formula"
              title="Add a formula"
              className="group/next flex h-12 w-full cursor-text border-b outline-none focus-visible:bg-accent"
              onClick={() => pad.addMaths()}
            >
              <span className={cn(gutter, "text-faint opacity-60 transition-opacity group-hover/next:opacity-100")}>
                <Count>{rows.length + 1}</Count>
              </span>
            </button>
          </li>
        )
      )}
    </ul>
  );
}
type Drag = Place & { ids: string[]; by: number; high: number };
/** What a row that is dropped at this place would be in. Right below a folder that can be either: a little to the right is in, to the left is out. */
function folderAt(rows: readonly Row[], others: readonly Row[], at: number, own: string | undefined, side: number) {
  const [above, below] = [others[at - 1], others[at]];
  if (below?.in) return below.in;
  const folder = above?.kind === "folder" ? above : above && folderOf(rows, above);
  if (!folder) return;
  const empty = above === folder && !folder.closed;
  return side > 24 || (side > -24 && (empty || folder.id === own)) ? folder.id : undefined;
}

/** The strip at the left of the rows, with their numbers. */
const gutter = "relative flex w-11 flex-none items-start justify-center border-r bg-sidebar";
const Count = ({ children }: { children: ReactNode }) => (
  <span className="pointer-events-none absolute top-0.5 left-1 text-[10px] leading-[1.4] tabular-nums" aria-hidden="true">
    {children}
  </span>
);

type LineProps = { row: Row; number: number; /** Of a folder. */ inside: boolean; alone: boolean; by?: number; held: boolean; onHold: (e: PointerEvent<HTMLElement>, id: string) => void };
const RowLine = memo(function RowLine({ row, number, inside, alone, by, held, onHold }: LineProps) {
  const { pad, touch } = usePlot();
  const lead = usePadState((s) => s.lead === row.id);
  const el = useRef<HTMLLIElement>(null);
  const focus = usePadState((s) => (s.focus?.id === row.id ? s.focus : undefined));
  useEffect(() => {
    if (focus) el.current?.scrollIntoView({ block: "nearest" });
  }, [focus]);
  const step = (to: "up" | "down") => {
    const rows = listed(pad.store.getState().plot.rows);
    const next = rows[rows.findIndex((r) => r.id === row.id) + (to === "up" ? -1 : 1)];
    if (next) pad.focus(next.id, "end", next.kind === "table" && to === "up" ? [0, Math.max(0, ...next.columns.map((c) => c.cells.length - 1))] : undefined);
    else if (to === "down" && !isEmptyRow(row)) pad.addMaths();
  };
  const Kind = { maths: MathsRow, note: NoteRow, table: TableLine, folder: FolderRow, picture: PictureRow }[row.kind] as (props: { row: any; step: typeof step; alone: boolean }) => ReactNode;
  return (
    <li
      ref={el}
      data-row={row.id}
      className={cn("group relative flex min-w-0 border-b bg-background", by !== undefined && !held && "transition-[translate]", held && "z-10 border-t shadow-pop", inside && "pl-2.5")}
      style={by !== undefined ? { translate: `0 ${by}px` } : undefined}
      onPointerDown={() => pad.lead(row.id)}
      onKeyDown={(e) => {
        const to = ({ ArrowUp: -1, ArrowDown: 1 } as const)[e.key as "ArrowUp"];
        if (!e.altKey || !to) return;
        e.preventDefault();
        pad.step(row.id, to);
        // Moving takes the focus from it.
        requestAnimationFrame(() => pad.focus(row.id));
      }}
    >
      <div
        className={cn(gutter, "touch-none transition-colors duration-120", inside && "border-l", lead && !alone ? "bg-brand-soft text-brand-ink" : "text-faint")}
        onPointerDown={(e) => onHold(e, row.id)}
      >
        <Count>{number}</Count>
        {isTeachers(row) && (
          <span className="absolute top-[3px] right-[3px] text-brand" role="img" aria-label="By the teacher" title="By the teacher">
            <GraduationCap className="size-3" />
          </span>
        )}
        <div className="flex h-12 items-center">
          <Lead row={row} />
        </div>
      </div>
      <div className="flex min-w-0 flex-1 py-0.5 pl-2.5 pointer-coarse:pr-2">
        <Kind row={row} step={step} alone={alone} />
      </div>
      {!alone && (
        <div
          className={cn(
            "flex h-11 flex-none items-center pr-1 transition-opacity focus-within:opacity-100 group-hover:opacity-100 has-[[aria-expanded=true]]:opacity-100 pointer-coarse:h-12 pointer-coarse:pr-0",
            !lead && (touch ? "hidden" : "opacity-0"),
          )}
        >
          {row.kind !== "note" && <RowMenu row={row} />}
          <Tap className="size-7 text-muted-foreground" aria-label="Delete" title={row.kind === "folder" ? "Delete with all in it" : "Delete"} onClick={() => pad.remove(row.id)}>
            <X />
          </Tap>
        </div>
      )}
    </li>
  );
});

/** At the left of a row: its colour, what is wrong with it, or a slider's button. */
function Lead({ row }: { row: Row }) {
  const space = usePadState((s) => s.plot.space);
  const reading = usePadState((s) => s.readings[row.id]);
  const draws = usePadState((s) => s.draws.has(row.id));
  const wrong = usePadState((s) => s.wrong[row.id]);
  if (row.kind === "folder") return <FolderDot row={row} />;
  if (row.kind === "picture") return reading?.wrong ? <Warning title={reading.wrong} /> : draws ? <Dot row={row} /> : null;
  if (row.kind !== "maths" || isEmptyRow(row)) return null;
  if (reading?.slider !== undefined) return <PlayButton id={row.id} />;
  if (reading?.acts && !reading.needs) return row.every ? <PlayButton id={row.id} /> : <DoButton id={row.id} what="acts" name="Do it" />;
  if (reading?.tone) return <ToneButton tone={reading.tone} />;
  if (reading?.space && !space) return null;
  if (wrong || (reading?.wrong && !reading.unfinished && !reading.needs)) return <Warning title={wrong || reading.wrong!} />;
  return draws ? <Dot row={row} /> : null;
}

function MathsRow({ row, step, alone }: { row: Maths; step: (to: "up" | "down") => void; alone: boolean }) {
  const { pad, touch, setKeypad } = usePlot();
  const reading = usePadState((s) => s.readings[row.id]);
  const wrong = usePadState((s) => s.wrong[row.id]);
  const space = usePadState((s) => s.plot.space);
  const lead = usePadState((s) => s.lead === row.id);
  const focus = usePadState((s) => (s.focus?.id === row.id ? s.focus : undefined));
  const field = useRef<FieldHandle>(null);
  const [inside, setInside] = useState(false);
  useLayoutEffect(() => {
    if (focus) field.current?.focus(focus.at);
  }, [focus]);
  // What isn't finished is said once somebody stops, not while they type.
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    const t = setTimeout(() => setLate(true), LATE_MS);
    return () => clearTimeout(t);
  }, [row.latex]);
  const blank = isBlank(row.latex);
  const { needs, value, slider, ranges, fit, name } = reading ?? {};
  const shown = value !== undefined && slider === undefined && !same(value, row.latex);
  const message = wrong ?? (blank || (inside && !late) ? undefined : reading?.wrong);
  return (
    <div className="min-w-0 flex-1" onClickCapture={(e) => touch && e.target instanceof Element && e.target.closest("math-field") && setKeypad(true)}>
      {/* A value goes below the formula if there is no room for both. */}
      <div className="flex min-h-10 min-w-0 flex-wrap items-center gap-x-2 py-0.5 pointer-coarse:min-h-12">
        <Field
          ref={field}
          className="flex-[1_1_9.5rem]"
          label={blank ? "Empty formula" : "Formula"}
          placeholder={alone ? "Type a formula" : undefined}
          value={row.latex}
          onChange={(latex) => pad.setLatex(row.id, latex)}
          onFocus={() => {
            setInside(true);
            pad.lead(row.id);
            if (touch) setKeypad(true);
          }}
          onBlur={() => setInside(false)}
          onEnter={() => pad.addMaths(row.id)}
          onEmptied={() => pad.remove(row.id, "before")}
          onLeave={(to) => (to === "up" || to === "down") && step(to)}
          onKey={(key, empty) => {
            if (key !== '"' || !empty) return false;
            pad.addNote(row.id);
            return true;
          }}
          onPaste={(text) => {
            const cells = pastedTable(text);
            if (cells) return pad.addTable(cells, row.id), true;
            const lines = pastedFormulas(text);
            if (lines.length < 2) return false;
            const all = lines.map((l) => (/[\\^_{]/.test(l) ? l : convertAsciiMathToLatex(l)));
            if (blank) pad.setLatex(row.id, all.shift()!);
            for (const latex of all.reverse()) pad.addMaths(row.id, latex);
            return true;
          }}
        />
        {(shown || reading?.random || reading?.swatch || reading?.click) && (
          <div className="my-0.5 ml-auto flex max-w-full min-w-0 items-center gap-1">
            {shown && (
              <output className="truncate rounded-[7px] border bg-background/40 px-2 py-0.5 text-[13.5px] tabular-nums select-text" title={/^\[/.test(value!) ? value : undefined}>
                = {value}
              </output>
            )}
            {reading?.swatch && <Swatches all={reading.swatch} />}
            {reading?.click && <DoButton id={row.id} what="click" name="What a click on it does" />}
            {reading?.random && (
              <Tap className="size-7 flex-none text-muted-foreground" aria-label="Other random numbers" title="Other random numbers" onClick={pad.shake}>
                <Dices />
              </Tap>
            )}
          </div>
        )}
      </div>
      {slider !== undefined && <SliderLine row={row} value={slider} name={shownName(name!)} />}
      {fit && (
        <p className="flex flex-wrap gap-x-4 gap-y-0.5 pb-2 pl-0.5 text-[13px] tabular-nums select-text">
          {fit.params.map((p) => (
            <span key={p.name}>
              <i className="font-serif">{shownName(p.name)}</i> = {minus(written(p.value, 5))}
            </span>
          ))}
          <span className="text-muted-foreground" title="How well it fits: 1 is through every point.">
            r² = {written(fit.r2, 4)}
          </span>
        </p>
      )}
      {(row.logs || (fit && lead)) && (
        <div className="flex flex-wrap gap-1.5 pb-2 pl-0.5">
          {fit?.over && (
            <Chip name="Show how far off each point is" onClick={() => pad.addResiduals(row.id)}>
              Residuals
            </Chip>
          )}
          {(row.logs || fit?.curved) && (
            <Chip name="Go by the logarithms" pressed={!!row.logs} onClick={() => pad.patch<Maths>(row.id, { logs: !row.logs || undefined })}>
              By logarithms
            </Chip>
          )}
        </div>
      )}
      {reading?.acts && !reading.needs && (lead || row.every) && <Repeat row={row} />}
      {ranges && (lead || row.ranges) && <Ranges row={row} ranges={ranges} />}
      {needs?.length && !blank ? (
        <div className="flex flex-wrap items-center gap-1.5 pb-1.5 pl-0.5 text-[13px] text-muted-foreground">
          <span>{needs.length > 1 ? "Add sliders:" : "Add a slider:"}</span>
          {needs.map((n) => (
            <Chip key={n} name={`Add a slider for ${shownName(n)}`} onClick={() => pad.addSliders([n], row.id)}>
              <i className="font-serif text-[15px] leading-none">{shownName(n)}</i>
            </Chip>
          ))}
          {needs.length > 1 && <Chip onClick={() => pad.addSliders(needs, row.id)}>All</Chip>}
        </div>
      ) : reading?.space && !space ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pb-1.5 pl-0.5 text-[13px] text-muted-foreground">
          This one is in 3D.
          <Chip onClick={() => pad.change({ space: true })}>Show it in 3D</Chip>
        </div>
      ) : (
        message && (
          <p className={cn("pb-2 pl-0.5 text-[13px] leading-[1.4]", reading?.unfinished && !wrong ? "text-muted-foreground" : "text-warn")} role="status">
            {message}
          </p>
        )
      )}
    </div>
  );
}

/** The colours a row gives, as they are on the plot. */
function Swatches({ all }: { all: string[] }) {
  useLook();
  const first = all.slice(0, 6);
  return (
    <span className="flex gap-1" role="img" aria-label={first.join(", ")} title={first.join(", ")}>
      {first.map((hex, i) => (
        <span key={i} className="size-5 rounded-[6px] border border-input" style={{ background: paint("$" + hex) }} />
      ))}
    </span>
  );
}
/** Does an action once, or what a click on something does: for the keys, and where it is hard to hit. */
function DoButton({ id, what, name }: { id: string; what: "acts" | "click"; name: string }) {
  const { pad } = usePlot();
  return (
    <Tap className={cn("size-7 flex-none text-muted-foreground", what === "acts" && "rounded-full pointer-coarse:size-11")} aria-label={name} title={name} onClick={() => pad.act(id, what)}>
      <MousePointerClick />
    </Tap>
  );
}
/** Whether an action goes on by itself once it is started, and how soon again. */
function Repeat({ row }: { row: Maths }) {
  const { pad } = usePlot();
  const set = (every?: number) => {
    pad.play(row.id, false);
    pad.patch<Maths>(row.id, { every });
  };
  const valid = (text: string) => {
    const v = numberOf(text);
    return v !== undefined && v >= 0.02 && v <= 3600;
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 pb-2 pl-0.5 text-[13px] text-muted-foreground">
      <Chip name="Do it again and again" pressed={!!row.every} onClick={() => set(row.every ? undefined : 1)}>
        Repeat
      </Chip>
      {row.every && (
        <>
          every
          <Entry label="Seconds between" className="w-14 text-center tabular-nums" inputMode="decimal" value={written(row.every)} valid={valid} onChange={(v) => set(numberOf(v))} />s
        </>
      )}
    </div>
  );
}
/** Heard while it is on. It is never on by itself. */
function ToneButton({ tone }: { tone: Tone }) {
  const [on, setOn] = useState(false);
  const now = useRef<ReturnType<typeof openTone>>(undefined);
  useEffect(() => {
    if (on) now.current?.set(tone);
  }, [on, tone]);
  useEffect(() => () => now.current?.close(), []);
  const toggle = () => {
    now.current?.close();
    now.current = on ? undefined : openTone();
    setOn(!on);
  };
  return (
    <Tap className="size-7 rounded-full text-muted-foreground pointer-coarse:size-11" aria-label={on ? "Stop the tone" : "Play the tone"} aria-pressed={on} title={on ? "Stop the tone" : "Play the tone"} onClick={toggle}>
      <Volume2 />
    </Tap>
  );
}

/** A value that says no more than the formula does: (2, 3) for (2, 3). */
const same = (value: string, latex: string) => value.replace(/\s/g, "").replaceAll("−", "-") === latex.replace(/\\(left|right|,|:|;|!| )|\s/g, "");

const Chip = ({ onClick, name, pressed, children }: { onClick: () => void; name?: string; pressed?: boolean; children: ReactNode }) => (
  <Button aria-label={name} title={name} aria-pressed={pressed} variant="outline" size="sm" className="h-7 aria-pressed:border-transparent aria-pressed:bg-brand-soft! aria-pressed:text-brand-ink! min-w-8 rounded-[8px] px-2.5 text-[12.5px] pointer-coarse:h-11 pointer-coarse:min-w-11 pointer-coarse:text-[14px]" onClick={onClick}>
    {children}
  </Button>
);

/** What t, θ, u and v run over. */
function Ranges({ row, ranges }: { row: Maths; ranges: { name: string; range: Range }[] }) {
  const { pad, touch, setKeypad } = usePlot();
  const set = (name: string, end: 0 | 1, latex: string) => {
    const next = [...(row.ranges?.[name] ?? ranges.find((r) => r.name === name)!.range)] as Range;
    next[end] = latex;
    pad.patch<Maths>(row.id, { ranges: { ...row.ranges, [name]: next } }, `range ${row.id} ${name} ${end}`);
  };
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 pb-1.5 text-[14px] text-muted-foreground">
      {ranges.map(({ name, range }) => {
        const shown = shownName(name);
        const now = row.ranges?.[name] ?? range;
        const end = (which: 0 | 1) => (
          <Field
            className="plot-end min-w-9 rounded-[7px] border border-input px-1.5 text-foreground focus-within:border-brand"
            label={which ? `${shown} to` : `${shown} from`}
            value={now[which]}
            onChange={(latex) => set(name, which, latex)}
            onFocus={() => touch && setKeypad(true)}
            onEnter={() => pad.focus(row.id)}
          />
        );
        return (
          <span key={name} className="flex items-center gap-1.5">
            {end(0)} ≤ <i className="font-serif text-[16px] text-foreground">{shown}</i> ≤ {end(1)}
          </span>
        );
      })}
    </div>
  );
}

function NoteRow({ row, step }: { row: Note; step: (to: "up" | "down") => void }) {
  const { pad, setKeypad } = usePlot();
  const box = useRef<HTMLTextAreaElement>(null);
  const focus = usePadState((s) => (s.focus?.id === row.id ? s.focus : undefined));
  useEffect(() => {
    if (focus) box.current?.focus();
  }, [focus]);
  return (
    <textarea
      ref={box}
      aria-label="Note"
      placeholder="Note"
      rows={1}
      maxLength={4000}
      className="field-sizing-content min-h-10 min-w-0 flex-1 resize-none bg-transparent py-2.5 pr-1 text-[14px] leading-[1.45] outline-none placeholder:text-faint pointer-coarse:min-h-12 pointer-coarse:text-base"
      value={row.text}
      onChange={(e) => pad.patch<Note>(row.id, { text: e.target.value }, "note " + row.id)}
      onFocus={() => (pad.lead(row.id), setKeypad(false))}
      onKeyDown={(e) => {
        const { selectionStart: at, selectionEnd: to, value } = e.currentTarget;
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.key === "Enter" && !e.shiftKey) pad.addMaths(row.id);
        else if (e.key === "Backspace" && !value && !e.repeat) pad.remove(row.id, "before");
        else if (e.key === "ArrowUp" && !value.slice(0, at).includes("\n")) step("up");
        else if (e.key === "ArrowDown" && !value.slice(to).includes("\n")) step("down");
        else if (e.key === "Escape") e.currentTarget.blur();
        else return;
        e.preventDefault();
      }}
    />
  );
}

/** A picture, and where it is once it is in hand. */
function PictureRow({ row, step }: { row: Picture; step: (to: "up" | "down") => void }) {
  const { pad } = usePlot();
  const reading = usePadState((s) => s.readings[row.id]);
  const lead = usePadState((s) => s.lead === row.id);
  const focus = usePadState((s) => (s.focus?.id === row.id ? s.focus : undefined));
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focus) box.current?.focus();
  }, [focus]);
  const part = (key: "x" | "y" | "w" | "h", label: string, name: string) => (
    <label className="flex min-w-0 items-center gap-1.5">
      <span className="w-3 text-right font-serif text-[15px] italic" aria-hidden="true">{name}</span>
      <Entry
        label={label}
        className="w-full"
        maxLength={200}
        placeholder={key === "h" ? "Auto" : undefined}
        value={row[key] ?? ""}
        onChange={(v) => pad.patch<Picture>(row.id, { [key]: v.trim() || (key === "h" ? undefined : key === "w" ? "6" : "0") })}
      />
    </label>
  );
  return (
    <div className="min-w-0 flex-1 py-1.5">
      <div className="flex items-center gap-2.5">
        <img src={row.src} alt="" className="size-9 flex-none rounded-[7px] border border-input object-cover" />
        <input
          ref={box}
          aria-label="Name of the picture"
          placeholder="Picture"
          maxLength={100}
          autoComplete="off"
          className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-faint pointer-coarse:h-11 pointer-coarse:text-base"
          value={row.name}
          onChange={(e) => pad.patch<Picture>(row.id, { name: e.target.value }, "picture " + row.id)}
          onFocus={() => pad.lead(row.id)}
          onKeyDown={(e) => {
            if (e.altKey || e.ctrlKey || e.metaKey) return;
            if (e.key === "Enter") pad.addMaths(row.id);
            else if (e.key === "ArrowUp") step("up");
            else if (e.key === "ArrowDown") step("down");
            else if (e.key === "Escape") e.currentTarget.blur();
            else return;
            e.preventDefault();
          }}
        />
        {reading?.click && <DoButton id={row.id} what="click" name="What a click on it does" />}
      </div>
      {lead && (
        <div className="pt-1.5 text-muted-foreground">
          <div className="grid grid-cols-2 gap-1.5">
            {part("x", "Middle, across", "x")}
            {part("y", "Middle, up", "y")}
            {part("w", "Width", "w")}
            {part("h", "Height", "h")}
          </div>
          <p className="pt-1.5 text-[12.5px]">Drag it on the plot to move it.</p>
        </div>
      )}
      {reading?.wrong && (
        <p className="pt-1.5 text-[13px] leading-[1.4] text-warn" role="status">
          {reading.wrong}
        </p>
      )}
    </div>
  );
}

function FolderRow({ row, step }: { row: Folder; step: (to: "up" | "down") => void }) {
  const { pad, setKeypad } = usePlot();
  const box = useRef<HTMLInputElement>(null);
  const focus = usePadState((s) => (s.focus?.id === row.id ? s.focus : undefined));
  const holds = usePadState((s) => s.plot.rows.filter((r) => r.in === row.id).length);
  useEffect(() => {
    if (focus) box.current?.focus();
  }, [focus]);
  return (
    <div className="flex min-h-11 min-w-0 flex-1 items-center gap-1 pointer-coarse:min-h-12">
      <Tap
        className="-ml-1.5 size-7 text-muted-foreground"
        aria-label={row.closed ? "Open the folder" : "Close the folder"}
        aria-expanded={!row.closed}
        title={row.closed ? "Open" : "Close"}
        onClick={() => pad.patch<Folder>(row.id, { closed: !row.closed || undefined })}
      >
        <ChevronRight className={cn("transition-[rotate]", !row.closed && "rotate-90")} />
      </Tap>
      <input
        ref={box}
        aria-label="Name of the folder"
        placeholder="Folder"
        maxLength={200}
        autoComplete="off"
        className="min-w-0 flex-1 bg-transparent text-[14px] font-medium outline-none placeholder:font-normal placeholder:text-faint pointer-coarse:h-11 pointer-coarse:text-base"
        value={row.text}
        onChange={(e) => pad.patch<Folder>(row.id, { text: e.target.value }, "folder " + row.id)}
        onFocus={() => (pad.lead(row.id), setKeypad(false))}
        onKeyDown={(e) => {
          if (e.altKey || e.ctrlKey || e.metaKey) return;
          if (e.key === "Enter") {
            if (row.closed) pad.patch<Folder>(row.id, { closed: undefined });
            pad.addMaths(row.id);
          } else if (e.key === "Backspace" && !row.text && !e.repeat) holds ? pad.ungroup(row.id) : pad.remove(row.id, "before");
          else if (e.key === "ArrowUp") step("up");
          else if (e.key === "ArrowDown") step("down");
          else if (e.key === "Escape") e.currentTarget.blur();
          else return;
          e.preventDefault();
        }}
      />
      {row.closed && <span className="text-xs text-faint tabular-nums" title={`${holds} in it`}>{holds}</span>}
    </div>
  );
}

function TableLine({ row, step }: { row: Row & { kind: "table" }; step: (to: "up" | "down") => void }) {
  const reading = usePadState((s) => s.readings[row.id]);
  const wrong = usePadState((s) => s.wrong[row.id]) ?? reading?.wrong;
  return (
    <div className="min-w-0 flex-1 pt-1.5">
      <Table row={row} column={step} />
      {wrong && (
        <p className="pb-2 pl-0.5 text-[13px] leading-[1.4] text-warn" role="status">
          {wrong}
        </p>
      )}
    </div>
  );
}
