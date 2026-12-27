"use client";

// Points as a table: the first column is x, and every other one is drawn against
// it. There is always an empty row at the end to go on in.
import { useEffect, useRef, type KeyboardEvent } from "react";
import { Plus } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { pastedTable } from "@/lib/plot/paste";
import { nextColor, type Table as TableRow } from "@/lib/plot/state";
import { shownName } from "@/lib/plot/read";
import { Dot } from "./dot";
import { Field, type FieldHandle } from "./field";
import { Act, Item, usePadState, usePlot } from "./parts";
import { plainTarget, release, take, type Target } from "./target";

const MOST_COLUMNS = 8;
const MOST_ROWS = 500;
const said = (latex: string) => shownName(latex.replace(/[{}\\ ]/g, "")) || "column";

const FITS: { name: string; as: string; model: (x: string, name: (letter: string) => string) => string }[] = [
  { name: "Line", as: "m x + b", model: (x, n) => `${n("m")}${x}+${n("b")}` },
  { name: "Parabola", as: "a x² + b x + c", model: (x, n) => `${n("a")}${x}^{2}+${n("b")}${x}+${n("c")}` },
  { name: "Cubic", as: "a x³ + b x² + c x + d", model: (x, n) => `${n("a")}${x}^{3}+${n("b")}${x}^{2}+${n("c")}${x}+${n("d")}` },
  { name: "Growth or decay", as: "a bˣ", model: (x, n) => `${n("a")}\\cdot ${n("b")}^{${x}}` },
  { name: "Power", as: "a xᵇ", model: (x, n) => `${n("a")}\\cdot ${x}^{${n("b")}}` },
  { name: "Logarithm", as: "a + b ln x", model: (x, n) => `${n("a")}+${n("b")}\\ln\\left(${x}\\right)` },
  { name: "Wave", as: "a sin(b x + c) + d", model: (x, n) => `${n("a")}\\sin\\left(${n("b")}${x}+${n("c")}\\right)+${n("d")}` },
];

/** Of how the numbers of a column are spread. */
const CHARTS = [["Histogram", "histogram"], ["Dots", "dotplot"], ["Box plot", "boxplot"]] as const;

export function Table({ row, column }: { row: TableRow; /** Moves the focus out of it. */ column: (to: "up" | "down") => void }) {
  const { pad, touch, setKeypad } = usePlot();
  const worked = usePadState((s) => s.readings[row.id]?.columns);
  const focus = usePadState((s) => (s.focus?.id === row.id ? s.focus : undefined));
  const root = useRef<HTMLTableElement>(null);
  const { columns } = row;
  const long = Math.max(0, ...columns.map((c, i) => (worked?.[i] ? 0 : c.cells.findLastIndex((v) => v.trim()) + 1)));
  const count = Math.min(MOST_ROWS, long + 1);
  const cell = (c: number, r: number) => root.current?.querySelector<HTMLInputElement>(`[data-cell="${c}:${r}"]`);
  const go = (c: number, r: number, at: "start" | "end" | "all" = "all") => {
    const input = cell(c, r);
    if (!input) return false;
    input.focus();
    if (at === "all") input.select();
    else input.setSelectionRange(...((at === "start" ? [0, 0] : [input.value.length, input.value.length]) as [number, number]));
    return true;
  };
  useEffect(() => {
    if (focus) go(...(focus.cell ?? [0, 0]));
  }, [focus]);
  const write = (c: number, r: number, text: string) => {
    const cells = [...columns[c].cells];
    while (cells.length < r) cells.push("");
    cells[r] = text;
    pad.column(row.id, c, { cells }, `cell ${row.id} ${c} ${r}`);
  };
  const paste = (c: number, r: number, cells: string[][]) =>
    pad.patch<TableRow>(row.id, {
      columns: [...columns, ...Array.from({ length: Math.max(0, Math.min(MOST_COLUMNS, c + cells[0].length) - columns.length) }, (_, i) => fresh(i))].map((column, at) => {
        if (at < c || at >= c + cells[0].length || worked?.[at]) return column;
        const next = [...column.cells];
        while (next.length < r) next.push("");
        cells.forEach((line, i) => (next[r + i] = line[at - c] ?? ""));
        return { ...column, cells: next.slice(0, MOST_ROWS) };
      }),
    });
  /** The next column: the name of the last one with the next letter. */
  const fresh = (more = 0) => {
    const last = columns.at(-1)!.latex;
    const letters = ["x", "y", "z", "w", "v", "u", "t", "s", "p", "q"];
    const [, first = "y", rest = "_{1}"] = /^([a-z])(.*)$/.exec(last) ?? [];
    const used = new Set(columns.map((c) => c.latex));
    const free = letters.slice(letters.indexOf(first) + 1).filter((l) => !used.has(l + rest));
    return { latex: (free[more] ?? "k") + rest, cells: [], color: nextColor([row]) };
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>, c: number, r: number) => {
    const input = e.currentTarget;
    const [from, to] = [input.selectionStart ?? 0, input.selectionEnd ?? 0];
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const all = from === 0 && to === input.value.length;
    let done = true;
    if (e.key === "Enter") go(c, r + 1);
    else if (e.key === "ArrowDown") go(c, r + 1) || column("down");
    else if (e.key === "ArrowUp") {
      if (r) go(c, r - 1);
      else heads.current[c]?.focus();
    } else if (e.key === "ArrowLeft" && (all || !to) && c) go(c - 1, r);
    else if (e.key === "ArrowRight" && (all || from === input.value.length) && c < columns.length - 1) go(c + 1, r);
    else if (e.key === "Backspace" && !input.value && !e.repeat) {
      if (columns.every((k, i) => worked?.[i] || !k.cells[r]?.trim()) && r < long) {
        pad.patch<TableRow>(row.id, { columns: columns.map((k) => ({ ...k, cells: k.cells.filter((_, i) => i !== r) })) });
        if (r) go(c, r - 1);
      } else if (!long && !r && !c) pad.remove(row.id, "before");
      else if (c) go(c - 1, r, "end");
      else if (r) go(columns.length - 1, r - 1, "end");
    } else done = false;
    if (done) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  const heads = useRef<(FieldHandle | null)[]>([]);
  const target = useRef<Target>(undefined);
  const line = "h-8 pointer-coarse:h-11";
  return (
    <div className="min-w-0 pb-1.5">
      <div className="w-fit max-w-full overflow-x-auto rounded-[9px] border border-input">
        <table className="border-collapse text-[14px]" ref={root}>
          <thead>
            <tr className="border-b border-input bg-secondary/60">
              {columns.map((c, i) => (
                <th key={i} className="min-w-[76px] border-r p-0 font-normal last:border-r-0">
                  <div className="flex items-center gap-0.5 pr-1.5 pl-1">
                    {i ? <Dot row={row} column={i} small /> : <span className="w-1.5" />}
                    <Field
                      ref={(handle) => void (heads.current[i] = handle)}
                      className="min-w-9 flex-1"
                      label={i ? `Name of column ${i + 1}` : "Name of the first column"}
                      value={c.latex}
                      onChange={(latex) => pad.column(row.id, i, { latex }, `head ${row.id} ${i}`)}
                      onFocus={() => (pad.lead(row.id), touch && setKeypad(true))}
                      onEnter={() => go(i, 0)}
                      onLeave={(to) => {
                        if (to === "down") go(i, 0);
                        else if (to === "up") column("up");
                        else heads.current[i + (to === "right" ? 1 : -1)]?.focus(to === "right" ? "start" : "end");
                      }}
                    />
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: count }, (_, r) => (
              <tr key={r} className="border-b last:border-b-0">
                {columns.map((c, i) => (
                  <td key={i} className="border-r p-0 last:border-r-0">
                    {worked?.[i] ? (
                      <span className={cn(line, "flex items-center px-2.5 text-muted-foreground tabular-nums")}>{worked[i][r]}</span>
                    ) : (
                      <input
                        data-cell={`${i}:${r}`}
                        aria-label={`${said(c.latex)}, row ${r + 1}`}
                        className={cn(line, "w-full min-w-[76px] bg-transparent px-2.5 tabular-nums outline-none focus:bg-brand-soft")}
                        inputMode={touch ? "none" : undefined}
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={200}
                        value={c.cells[r] ?? ""}
                        onChange={(e) => write(i, r, e.target.value)}
                        onKeyDown={(e) => onKeyDown(e, i, r)}
                        onPaste={(e) => {
                          const cells = pastedTable(e.clipboardData.getData("text/plain"), true);
                          if (!cells) return;
                          e.preventDefault();
                          paste(i, r, cells);
                        }}
                        onFocus={(e) => {
                          pad.lead(row.id);
                          take((target.current = plainTarget(e.currentTarget, () => go(i, r + 1))));
                          if (touch) setKeypad(true);
                        }}
                        onBlur={() => target.current && release(target.current)}
                      />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-1.5 flex items-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-7 rounded-[8px] px-2.5 text-[12.5px] pointer-coarse:h-11 pointer-coarse:px-3.5 pointer-coarse:text-[14px]" disabled={long < 2}>
              Best fit
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent data-plot-part align="start" className="min-w-[230px]" collisionPadding={8}>
            {FITS.map((f) => (
              <Item key={f.name} onSelect={() => pad.addFit(row.id, f.model, Math.max(1, columns.findIndex((c, i) => i > 0 && !c.hidden)))}>
                {f.name}
                <span className="ml-auto pl-4 text-xs text-muted-foreground">{f.as}</span>
              </Item>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-7 rounded-[8px] px-2.5 text-[12.5px] pointer-coarse:h-11 pointer-coarse:px-3.5 pointer-coarse:text-[14px]" disabled={long < 2}>
              Chart
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent data-plot-part align="start" className="min-w-[180px]" collisionPadding={8}>
            {CHARTS.map(([name, fn]) => (
              <Item key={fn} onSelect={() => pad.addMaths(row.id, `\\operatorname{${fn}}\\left(${(columns.slice(1).find((c) => !c.hidden && c.cells.some((v) => v.trim())) ?? columns[0]).latex}\\right)`)}>
                {name}
              </Item>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Act name="Add a column" className="size-7 text-muted-foreground" disabled={columns.length >= MOST_COLUMNS} onClick={() => pad.patch<TableRow>(row.id, { columns: [...columns, fresh()] })}>
          <Plus />
        </Act>
      </div>
    </div>
  );
}
