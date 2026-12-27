"use client";

// The rows of the plot: formulas, notes and tables.
import { memo, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { convertAsciiMathToLatex } from "mathlive";
import { Plus, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { minus, written } from "@/lib/plot/numbers";
import { pastedFormulas, pastedTable } from "@/lib/plot/paste";
import { isBlank, shownName } from "@/lib/plot/read";
import { isEmptyRow, type Maths, type Note, type Range, type Row } from "@/lib/plot/state";
import { Dot, Warning } from "./dot";
import { Field, type FieldHandle } from "./field";
import { RowMenu } from "./look";
import { Tap, usePadState, usePlot } from "./parts";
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
  const [drag, setDrag] = useState<{ id: string; by: number; to: number }>();
  const alone = rows.length === 1 && rows[0].kind === "maths" && isEmptyRow(rows[0]);
  const last = rows.at(-1)!;

  /** Moves a row by what is at its left. A press that goes nowhere is a click there. */
  const hold = (e: PointerEvent<HTMLElement>, id: string) => {
    if (e.button || rows.length < 2) return;
    const own = e.currentTarget;
    const { clientY: start, pointerId } = e;
    const all = [...root.current!.children].filter((c) => c instanceof HTMLElement && c.dataset.row) as HTMLElement[];
    const boxes = all.map((el) => el.getBoundingClientRect());
    const from = all.findIndex((el) => el.dataset.row === id);
    let now: { id: string; by: number; to: number } | undefined;
    const move = (m: globalThis.PointerEvent) => {
      if (m.pointerId !== pointerId) return;
      const by = m.clientY - start;
      if (!now) {
        if (Math.abs(by) < 6) return;
        own.setPointerCapture(pointerId);
      }
      const middle = (boxes[from].top + boxes[from].bottom) / 2 + by;
      let to = from;
      while (to > 0 && middle < boxes[to - 1].bottom - boxes[to - 1].height / 2) to--;
      while (to < boxes.length - 1 && middle > boxes[to + 1].top + boxes[to + 1].height / 2) to++;
      setDrag((now = { id, by, to }));
    };
    const end = (u: globalThis.PointerEvent) => {
      if (u.pointerId !== pointerId) return;
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", end);
      removeEventListener("pointercancel", end);
      setDrag(undefined);
      if (!now) return;
      if (u.type === "pointerup") pad.move(id, now.to);
      const swallow = (click: Event) => (click.stopPropagation(), click.preventDefault());
      addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => removeEventListener("click", swallow, true));
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
  };
  const from = drag ? rows.findIndex((r) => r.id === drag.id) : -1;
  const shift = (index: number): number => {
    if (!drag || index === from) return drag?.by ?? 0;
    const high = root.current?.querySelector<HTMLElement>(`[data-row="${drag.id}"]`)?.offsetHeight ?? 0;
    return index > from && index <= drag.to ? -high : index < from && index >= drag.to ? high : 0;
  };
  return (
    <ul ref={root} aria-label="Formulas" className="flex flex-col p-1">
      {rows.map((row, i) => (
        <RowLine
          key={row.id}
          row={row}
          index={i}
          count={rows.length}
          alone={alone}
          by={drag ? shift(i) : undefined}
          held={drag?.id === row.id}
          onHold={hold}
        />
      ))}
      {stuck && (
        <li className="px-3 py-2 text-[13px] text-warn" role="alert">
          This is too much to work out at once. Take something out of the last formula you changed.
        </li>
      )}
      {alone ? (
        <li className="flex flex-wrap gap-1.5 px-2 pt-1 pb-2 pl-10 pointer-coarse:pl-3" aria-label="Examples">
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
        !(last.kind === "maths" && isEmptyRow(last)) && (
          <li>
            <button
              type="button"
              className="flex h-9 w-full items-center gap-1 rounded-[8px] px-1 text-left text-[13.5px] text-faint transition-colors hover:bg-accent hover:text-foreground pointer-coarse:h-11"
              onClick={() => pad.addMaths()}
            >
              <span className="grid w-7 flex-none place-items-center pointer-coarse:w-11">
                <Plus className="size-4" aria-hidden="true" />
              </span>
              Add a formula
            </button>
          </li>
        )
      )}
    </ul>
  );
}

type LineProps = { row: Row; index: number; count: number; alone: boolean; by?: number; held: boolean; onHold: (e: PointerEvent<HTMLElement>, id: string) => void };
const RowLine = memo(function RowLine({ row, index, count, alone, by, held, onHold }: LineProps) {
  const { pad, touch } = usePlot();
  const lead = usePadState((s) => s.lead === row.id);
  const el = useRef<HTMLLIElement>(null);
  const focus = usePadState((s) => (s.focus?.id === row.id ? s.focus : undefined));
  useEffect(() => {
    if (focus) el.current?.scrollIntoView({ block: "nearest" });
  }, [focus]);
  const step = (to: "up" | "down") => {
    const { rows } = pad.store.getState().plot;
    const next = rows[rows.findIndex((r) => r.id === row.id) + (to === "up" ? -1 : 1)];
    if (next) pad.focus(next.id, "end", next.kind === "table" && to === "up" ? [0, Math.max(0, ...next.columns.map((c) => c.cells.length - 1))] : undefined);
  };
  const Kind = { maths: MathsRow, note: NoteRow, table: TableLine }[row.kind] as (props: { row: any; step: typeof step; alone: boolean }) => ReactNode;
  return (
    <li
      ref={el}
      data-row={row.id}
      className={cn(
        "group relative flex min-w-0 items-start gap-1 rounded-[9px] px-1 py-px transition-[background-color] duration-120",
        lead && !alone ? "bg-secondary/70" : !touch && "hover:bg-secondary/35",
        by !== undefined && !held && "transition-[translate]",
        held && "z-10 bg-popover shadow-pop",
      )}
      style={by !== undefined ? { translate: `0 ${by}px` } : undefined}
      onPointerDown={() => pad.lead(row.id)}
      onKeyDown={(e) => {
        const to = { ArrowUp: -1, ArrowDown: 1 }[e.key];
        if (!e.altKey || !to) return;
        e.preventDefault();
        const next = index + to;
        if (next < 0 || next >= count) return;
        pad.move(row.id, next);
        // Moving takes the focus from it.
        requestAnimationFrame(() => pad.focus(row.id));
      }}
    >
      <div className="flex h-10 w-7 flex-none touch-none items-center justify-center pointer-coarse:h-12 pointer-coarse:w-11" onPointerDown={(e) => onHold(e, row.id)}>
        <Lead row={row} />
      </div>
      <Kind row={row} step={step} alone={alone} />
      {!alone && (
        <div
          className={cn(
            "flex h-10 flex-none items-center transition-opacity focus-within:opacity-100 group-hover:opacity-100 has-[[aria-expanded=true]]:opacity-100 pointer-coarse:h-12",
            !lead && (touch ? "hidden" : "opacity-0"),
          )}
        >
          {row.kind !== "note" && <RowMenu row={row} index={index} count={count} />}
          <Tap
            className="size-7 text-muted-foreground"
            aria-label="Delete"
            title="Delete"
            onClick={() => pad.remove(row.id)}
          >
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
  if (row.kind !== "maths" || isEmptyRow(row)) return null;
  if (reading?.slider !== undefined) return <PlayButton id={row.id} />;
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
  const message = wrong ?? (blank || (inside && !late) ? undefined : reading?.wrong);
  return (
    <div className="min-w-0 flex-1">
      <div className="flex min-h-10 min-w-0 items-center gap-2 py-0.5 pointer-coarse:min-h-12">
        <Field
          ref={field}
          className="flex-1"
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
        {value !== undefined && slider === undefined && !same(value, row.latex) && (
          <output className="flex-none rounded-[7px] border bg-background/40 px-2 py-0.5 text-[13.5px] tabular-nums select-text">= {value}</output>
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

/** A value that says no more than the formula does: (2, 3) for (2, 3). */
const same = (value: string, latex: string) => value.replace(/\s/g, "").replaceAll("−", "-") === latex.replace(/\\(left|right|,|:|;|!| )|\s/g, "");

const Chip = ({ onClick, name, children }: { onClick: () => void; name?: string; children: ReactNode }) => (
  <Button aria-label={name} variant="outline" size="sm" className="h-7 min-w-8 rounded-[8px] px-2.5 text-[12.5px] pointer-coarse:h-11 pointer-coarse:min-w-11 pointer-coarse:text-[14px]" onClick={onClick}>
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
