// What the person changes on the calculator: its rows, the part it shows and how.
import { written } from "@/lib/plot/numbers";
import { isEmpty, type AxisName, type Plot, type Row } from "@/lib/plot/state";
import { SETTINGS, VIEW, type Change } from "@/lib/schema/timeline";

const said = (row: Row): string | undefined =>
  (row.kind === "picture" ? `the picture “${row.name}”` : "latex" in row && row.latex ? `$${row.latex}$` : "text" in row && row.text ? `“${row.text}”` : row.kind === "table" ? "a table" : undefined)?.slice(0, 400);

/** Whether two rows are the same. A picture's data is long, and is the same string if so. */
const alike = (a: Row, b: Row) => a === b || ((a.kind === "picture" && a.src) === (b.kind === "picture" && b.src) && JSON.stringify({ ...a, src: 0 }) === JSON.stringify({ ...b, src: 0 }));

/** The part it shows. An axis that goes up by times ten is kept as powers of ten. */
function viewOf({ space, view, box, settings: { axis } }: Plot): string {
  const span = (name: AxisName, ends: readonly number[]) => `${name} ${ends.map((v) => written(!space && axis?.[name]?.log ? 10 ** v : v, 3)).join(" to ")}`;
  return space ? [span("x", box.x), span("y", box.y), span("z", box.z)].join(", ") : [span("x", view.x), span("y", view.y)].join(", ");
}
const settingsOf = ({ space, settings: { degrees, axes, grid, axis } }: Plot) => [
  space ? "3D" : "2D",
  degrees ? "degrees" : "radians",
  axes ? "with axes" : "without axes",
  grid === "none" ? "no grid" : grid + " grid",
  ...(["x", "y"] as const).map((name) => name + (axis?.[name]?.log ? " going up by times ten" : " going up evenly")),
];

export function plotChanges(before: Plot | undefined, now: Plot, at = Date.now()): Change[] {
  if (before === now) return [];
  const was = new Map(before?.rows.map((r) => [r.id, r]));
  const out: Change[] = [];
  const add = (kind: Change["do"], row: Row, old?: Row) => {
    const text = old && said(old);
    out.push({ at, on: "plot", do: kind, ids: [row.id], ...(text ? { was: text } : {}), ...(kind === "change" ? { now: said(row) } : {}) });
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
  // With nothing drawn there is nothing to see in another place.
  if (!before || isEmpty(before)) return out;
  const other = (id: string, old: string, next: string) => old !== next && out.push({ at, on: "plot", do: "change", ids: [id], was: old, now: next });
  const [old, next] = [settingsOf(before), settingsOf(now)];
  other(SETTINGS, old.filter((s, i) => s !== next[i]).join(", "), next.filter((s, i) => s !== old[i]).join(", "));
  // The box in 3D shows another part than the flat view, and that was no choice of theirs.
  if (before.space === now.space) other(VIEW, viewOf(before), viewOf(now));
  return out;
}

/** A slider: another number is another plot, also when it begins with the same digits. */
const isNumber = (latex: string) => /=\s*-?[\d.]+$/.test(latex);
/** Rows that no longer show what they did, and the settings. A formula that was only gone on with still does. */
export function rowsGone(before: Plot | undefined, now: Plot, changes: readonly Change[]): string[] {
  const find = (plot: Plot | undefined, id: string) => plot?.rows.find((r) => r.id === id);
  return changes.flatMap(({ do: kind, ids: [id] }) => {
    if (id === VIEW) return [];
    const [old, row] = [find(before, id), find(now, id)];
    const goneOn = old && row && "latex" in old && "latex" in row && !isNumber(old.latex) && row.latex.startsWith(old.latex);
    return kind === "remove" || (kind === "change" && !goneOn) ? [id] : [];
  });
}
