"use client";

// A table's rows and columns: a grip for each, with a menu and to move it by,
// and a "+" at the right and below. Shown where the pointer is, or the cursor.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, Eraser, GripHorizontal, GripVertical, PanelTop, Plus, SquareKanban, Trash2 } from "lucide-react";
import { TextSelection, type Command } from "prosemirror-state";
import { addColumnAfter, addColumnBefore, addRowAfter, addRowBefore, CellSelection, deleteCellSelection, deleteColumn, deleteRow, deleteTable, isInTable, moveTableColumn, moveTableRow, selectedRect, TableMap, toggleHeaderRow } from "prosemirror-tables";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { tableToDatabase } from "@/components/database/make";
import { schema } from "@/lib/editor/schema";
import { cn } from "cn";
import type { NoteEditor } from "./engine";
import { useUI } from "./overlays";

const { nodes } = schema;
type Place = { pos: number; row: number; col: number };
type Move = { way: "row" | "col"; to: number };

export function TableTools({ editor }: { editor: NoteEditor }) {
  const { view } = editor;
  const [over, setOver] = useState<Place | null>(null);
  const [menu, setMenu] = useState<"row" | "col" | null>(null);
  const [moving, setMoving] = useState<Move | null>(null);
  const [, redraw] = useState(0);
  const version = useUI(editor, (s) => (over ? s.version : 0));
  const inside = useUI(editor, (s) => s.focused && s.version && isInTable(view.state));
  const busy = useRef(false);
  busy.current = !!menu || !!moving;
  /** Where a cell's element is. */
  const placeOf = (cell: HTMLElement): Place | null => {
    const at = view.state.doc.resolve(view.posAtDOM(cell, 0));
    for (let d = at.depth; d > 1; d--)
      if (at.node(d).type === nodes.row) return { pos: at.before(d - 1), row: at.index(d - 1), col: at.index(d) };
    return null;
  };
  useEffect(() => {
    const area = view.dom.closest<HTMLElement>(".note-page")!;
    const look = (e: PointerEvent) => {
      if (busy.current || e.pointerType === "touch") return;
      const target = e.target as HTMLElement;
      if (target.closest(".ne-table-tool")) return;
      const cell = target.closest<HTMLElement>(".ne-table td, .ne-table th");
      if (cell && view.dom.contains(cell) && !cell.closest(".ne-still")) {
        const at = placeOf(cell);
        setOver((was) => (was && at && was.pos === at.pos && was.row === at.row && was.col === at.col ? was : at));
      } else if (!target.closest(".ne-table")) setOver(null);
    };
    const move = () => redraw((n) => n + 1);
    document.addEventListener("pointermove", look);
    area.addEventListener("scroll", move, true);
    window.addEventListener("resize", move);
    return () => {
      document.removeEventListener("pointermove", look);
      area.removeEventListener("scroll", move, true);
      window.removeEventListener("resize", move);
    };
  }, [editor]);
  void version;
  // Without a pointer that hovers, the cell with the cursor.
  let at = over;
  if (!at && inside) {
    const { $from } = view.state.selection;
    for (let d = $from.depth; d > 1; d--) if ($from.node(d).type === nodes.row) at = { pos: $from.before(d - 1), row: $from.index(d - 1), col: $from.index(d) };
  }
  if (!at) return null;
  const table = view.state.doc.nodeAt(at.pos);
  if (table?.type !== nodes.table || at.row >= table.childCount) return null;
  const map = TableMap.get(table);
  if (at.col >= map.width) return null;
  const dom = view.nodeDOM(at.pos) as HTMLElement | null;
  const scroll = dom?.firstElementChild;
  if (!dom || !scroll) return null;
  const cellAt = (row: number, col: number) => (view.nodeDOM(at.pos + 1 + map.map[row * map.width + col]) as HTMLElement | null)?.getBoundingClientRect();
  const cell = cellAt(at.row, at.col);
  if (!cell) return null;
  const all = dom.querySelector("table")!.getBoundingClientRect();
  const seen = scroll.getBoundingClientRect();
  const right = Math.min(all.right, seen.right);
  /** Selects the whole row or column, so that commands know it. */
  const choose = (way: "row" | "col") => {
    const $cell = view.state.doc.resolve(at.pos + 1 + map.map[at.row * map.width + at.col]);
    view.dispatch(view.state.tr.setSelection(way === "row" ? CellSelection.rowSelection($cell) : CellSelection.colSelection($cell)));
  };
  const run = (...commands: Command[]) => {
    for (const command of commands) command(view.state, view.dispatch, view);
    setOver(null);
    view.focus();
  };
  const align = (to: string | null): Command => (state, dispatch) => {
    const rect = selectedRect(state);
    const tr = state.tr;
    for (const pos of rect.map.cellsInRect({ ...rect, top: 0, bottom: rect.map.height })) tr.setNodeAttribute(rect.tableStart + pos, "align", to);
    dispatch?.(tr);
    return true;
  };
  /** After the last one. */
  const more = (way: "row" | "col") => {
    const pos = at.pos + 1 + map.map[map.map.length - 1];
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos + 1))));
    (way === "row" ? addRowAfter : addColumnAfter)(view.state, view.dispatch);
    const { bottom, map: now, tableStart, table } = selectedRect(view.state);
    const cell = way === "row" ? now.positionAt(bottom, 0, table) : now.positionAt(0, now.width - 1, table);
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(tableStart + cell + 1))).scrollIntoView());
    view.focus();
    setOver(null);
  };
  const press = (way: "row" | "col") => (e: React.PointerEvent) => {
    if (e.button) return;
    e.preventDefault();
    const start = { x: e.clientX, y: e.clientY };
    const from = way === "row" ? at.row : at.col;
    let to: number | null = null;
    const move = (e: PointerEvent) => {
      if (to === null && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return;
      to = from;
      for (let i = 0; i < (way === "row" ? map.height : map.width); i++) {
        const r = way === "row" ? cellAt(i, 0) : cellAt(0, i);
        if (r && (way === "row" ? e.clientY > r.top : e.clientX > r.left)) to = i;
      }
      setMoving({ way, to });
    };
    const end = (e: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      setMoving(null);
      if (to === null || e.type === "pointercancel") return void (choose(way), setMenu(way));
      if (to === from) return;
      const pos = at.pos + 1;
      (way === "row" ? moveRow(pos, from, to) : moveTableColumn({ from, to, pos, select: false }))(view.state, view.dispatch);
      setOver(null);
      view.focus();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };
  const header = table.firstChild!.firstChild?.type === nodes.head;
  const now = table.child(at.row).child(at.col).attrs.align as string | null;
  const place = moving && (moving.way === "row" ? cellAt(moving.to, 0) : cellAt(0, moving.to));
  const grip = "ne-table-tool fixed top-0 left-0 z-10 grid place-items-center rounded-[5px] border border-input bg-popover text-faint shadow-sm hover:bg-accent hover:text-foreground data-[state=open]:bg-brand data-[state=open]:text-white pointer-coarse:after:absolute pointer-coarse:after:-inset-3 [&_svg]:size-3.5";
  const plus = "ne-table-tool fixed top-0 left-0 z-10 grid place-items-center rounded-[5px] bg-secondary text-faint opacity-60 hover:opacity-100 hover:text-foreground [&_svg]:size-3.5";
  const shut = (open: boolean) => open || setMenu(null);
  const back = (e: Event) => (e.preventDefault(), view.focus());
  const visible = cell.left + cell.width / 2 > seen.left && cell.left + cell.width / 2 < seen.right;
  return createPortal(
    <div className="print:hidden">
      <DropdownMenu modal={false} open={menu === "col"} onOpenChange={shut}>
        <DropdownMenuTrigger asChild>
          <button type="button" tabIndex={-1} aria-label="Column" title="Drag to move, click for a menu" className={cn(grip, "h-[15px] w-7 cursor-grab", !visible && "hidden")} style={{ transform: `translate(${cell.left + cell.width / 2 - 14}px, ${all.top - 8}px)` }} onPointerDown={press("col")}>
            <GripHorizontal />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" collisionPadding={8} onCloseAutoFocus={back}>
          <DropdownMenuItem onSelect={() => run(addColumnBefore)}><ArrowLeft /> Insert left</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => run(addColumnAfter)}><ArrowRight /> Insert right</DropdownMenuItem>
          <DropdownMenuSeparator />
          {([["left", "Align left", AlignLeft], ["center", "Centre", AlignCenter], ["right", "Align right", AlignRight]] as const).map(([to, label, Icon]) => (
            <DropdownMenuItem key={to} onSelect={() => run(align(now === to ? null : to))}>
              <Icon /> {label} {now === to && <Check className="ml-auto" />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          {at.col > 0 && <DropdownMenuItem onSelect={() => run(moveTableColumn({ from: at.col, to: at.col - 1, pos: at.pos + 1 }))}><ArrowLeft /> Move left</DropdownMenuItem>}
          {at.col < map.width - 1 && <DropdownMenuItem onSelect={() => run(moveTableColumn({ from: at.col, to: at.col + 1, pos: at.pos + 1 }))}><ArrowRight /> Move right</DropdownMenuItem>}
          <DropdownMenuItem onSelect={() => run(deleteCellSelection)}><Eraser /> Clear</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => run(map.width > 1 ? deleteColumn : deleteTable)}><Trash2 /> Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu modal={false} open={menu === "row"} onOpenChange={shut}>
        <DropdownMenuTrigger asChild>
          <button type="button" tabIndex={-1} aria-label="Row" title="Drag to move, click for a menu" className={cn(grip, "h-7 w-[15px] cursor-grab")} style={{ transform: `translate(${Math.max(all.left, seen.left) - 8}px, ${cell.top + cell.height / 2 - 14}px)` }} onPointerDown={press("row")}>
            <GripVertical />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" collisionPadding={8} onCloseAutoFocus={back}>
          {at.row === 0 && <DropdownMenuItem onSelect={() => run(toggleHeaderRow)}><PanelTop /> Header row {header && <Check className="ml-auto" />}</DropdownMenuItem>}
          {(at.row > 0 || !header) && <DropdownMenuItem onSelect={() => run(addRowBefore)}><ArrowUp /> Insert above</DropdownMenuItem>}
          <DropdownMenuItem onSelect={() => run(addRowAfter)}><ArrowDown /> Insert below</DropdownMenuItem>
          {at.row === 0 && <DropdownMenuItem onSelect={() => { setOver(null); tableToDatabase(editor, at.pos); }}><SquareKanban /> Turn into a database</DropdownMenuItem>}
          <DropdownMenuSeparator />
          {at.row > 0 && <DropdownMenuItem onSelect={() => run(moveRow(at.pos + 1, at.row, at.row - 1))}><ArrowUp /> Move up</DropdownMenuItem>}
          {at.row < map.height - 1 && <DropdownMenuItem onSelect={() => run(moveRow(at.pos + 1, at.row, at.row + 1))}><ArrowDown /> Move down</DropdownMenuItem>}
          <DropdownMenuItem onSelect={() => run(deleteCellSelection)}><Eraser /> Clear</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => run(map.height > 1 ? deleteRow : deleteTable)}><Trash2 /> Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {!moving && (
        <>
          {right < all.right + 1 && right === all.right && (
            <button type="button" tabIndex={-1} aria-label="Add a column" title="Add a column" className={cn(plus, "w-4 pointer-coarse:w-6")} style={{ transform: `translate(${right + 3}px, ${all.top}px)`, height: all.height }} onMouseDown={(e) => e.preventDefault()} onClick={() => more("col")}>
              <Plus />
            </button>
          )}
          <button type="button" tabIndex={-1} aria-label="Add a row" title="Add a row" className={cn(plus, "h-4 pointer-coarse:h-6")} style={{ transform: `translate(${Math.max(all.left, seen.left)}px, ${seen.bottom + 3}px)`, width: right - Math.max(all.left, seen.left) }} onMouseDown={(e) => e.preventDefault()} onClick={() => more("row")}>
            <Plus />
          </button>
        </>
      )}
      {place && (
        <div
          className="pointer-events-none fixed top-0 left-0 z-20 border-2 border-brand bg-brand/10"
          style={moving.way === "row" ? { transform: `translate(${Math.max(all.left, seen.left)}px, ${place.top}px)`, width: right - Math.max(all.left, seen.left), height: place.height } : { transform: `translate(${place.left}px, ${all.top}px)`, width: place.width, height: all.height }}
        />
      )}
    </div>,
    document.body,
  );
}
/** Moves a row; a header stays what the first row is. */
const moveRow = (pos: number, from: number, to: number): Command => (state, dispatch) => {
  const head = state.doc.nodeAt(pos - 1)?.firstChild?.firstChild?.type === nodes.head;
  return moveTableRow({ from, to, pos, select: false })(state, (tr) => {
    const table = tr.doc.nodeAt(pos - 1)!;
    if (head)
      table.forEach((row, at, i) => {
        if (i > 1 && i !== from && i !== to) return;
        row.forEach((cell, inner) => {
          const type = i ? nodes.cell : nodes.head;
          if (cell.type !== type) tr.setNodeMarkup(pos + at + 1 + inner, type, cell.attrs);
        });
      });
    dispatch?.(tr);
  });
};
