// What the person changes on the calculator, row by row.
import type { Plot, Row } from "@/lib/plot/state";
import type { Change } from "@/lib/schema/timeline";

const said = (row: Row): string | undefined =>
  (row.kind === "picture" ? `the picture “${row.name}”` : "latex" in row && row.latex ? `$${row.latex}$` : "text" in row && row.text ? `“${row.text}”` : row.kind === "table" ? "a table" : undefined)?.slice(0, 400);

/** Whether two rows are the same. A picture's data is long, and is the same string if so. */
const alike = (a: Row, b: Row) => a === b || ((a.kind === "picture" && a.src) === (b.kind === "picture" && b.src) && JSON.stringify({ ...a, src: 0 }) === JSON.stringify({ ...b, src: 0 }));

export function plotChanges(before: Plot | undefined, now: Plot, at = Date.now()): Change[] {
  if (before === now) return [];
  const was = new Map(before?.rows.map((r) => [r.id, r]));
  const out: Change[] = [];
  const add = (kind: Change["do"], row: Row, old?: Row) => {
    const text = old && said(old);
    out.push({ at, on: "plot", do: kind, ids: [row.id], ...(text ? { was: text } : {}) });
  };
  for (const row of now.rows) {
    const old = was.get(row.id);
    if (old && alike(old, row)) continue;
    if (!said(row)) {
      if (old && said(old)) add("remove", row, old);
    } else if (!old || !said(old)) add("add", row);
    else add("change", row, old);
  }
  const there = new Set(now.rows.map((r) => r.id));
  for (const [id, row] of was) if (!there.has(id) && said(row)) add("remove", row, row);
  return out;
}

/** Rows that no longer show what they did. A formula that was only gone on with still does. */
export function rowsGone(before: Plot | undefined, now: Plot, changes: readonly Change[]): string[] {
  const find = (plot: Plot | undefined, id: string) => plot?.rows.find((r) => r.id === id);
  return changes.flatMap(({ do: kind, ids: [id] }) => {
    const [old, row] = [find(before, id), find(now, id)];
    const goneOn = old && row && "latex" in old && "latex" in row && row.latex.startsWith(old.latex);
    return kind === "remove" || (kind === "change" && !goneOn) ? [id] : [];
  });
}
