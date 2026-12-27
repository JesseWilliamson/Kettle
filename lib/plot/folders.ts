// Folders in the list. A folder is a row of its own, and those right after it
// that name it in `in` are in it, up to the first that doesn't. There are none
// inside each other. Everything here gives a new list and leaves the old one be.
import type { Folder, Row } from "./state";

/** Where the rows of the folder at this place end: the place after its last one. */
export function endOf(rows: readonly Row[], at: number) {
  const { id } = rows[at];
  let end = at + 1;
  while (end < rows.length && rows[end].in === id) end++;
  return end;
}
/** The row and, for a folder, all that is in it. */
export function blockOf(rows: readonly Row[], id: string): Row[] {
  const at = rows.findIndex((r) => r.id === id);
  return at < 0 ? [] : rows.slice(at, rows[at].kind === "folder" ? endOf(rows, at) : at + 1);
}
export const folderOf = (rows: readonly Row[], row: Row) => (row.in ? (rows.find((r) => r.id === row.in) as Folder | undefined) : undefined);
/** Those the list shows: not what is in a closed folder. */
export function listed(rows: readonly Row[]): Row[] {
  const closed = new Set(rows.flatMap((r) => (r.kind === "folder" && r.closed ? [r.id] : [])));
  return closed.size ? rows.filter((r) => !r.in || !closed.has(r.in)) : [...rows];
}
const within = (row: Row, folder?: string): Row => {
  if (row.in === folder || row.kind === "folder") return row;
  const { in: _, ...rest } = row;
  return (folder ? { ...rest, in: folder } : rest) as Row;
};
/** Rows whose folder isn't right above them are in none. */
export function tidy(rows: readonly Row[]): Row[] {
  let now: string | undefined;
  return rows.map((row) => {
    if (row.kind === "folder") return (now = row.id), within(row);
    if (row.in !== now) now = undefined;
    return within(row, now);
  });
}

/** Puts rows after one of them: in the same folder, or in it when it is an open one. Without `after`, at the end. */
export function insert(rows: readonly Row[], more: readonly Row[], after?: string): Row[] {
  const at = after === undefined ? -1 : rows.findIndex((r) => r.id === after);
  if (at < 0) return [...rows, ...more.map((r) => within(r))];
  const row = rows[at];
  const outside = more.some((r) => r.kind === "folder") || (row.kind === "folder" && row.closed);
  const folder = outside ? undefined : row.kind === "folder" ? row.id : row.in;
  let to = at + 1;
  if (outside) to = row.kind === "folder" ? endOf(rows, at) : row.in ? endOf(rows, rows.findIndex((r) => r.id === row.in)) : to;
  return [...rows.slice(0, to), ...more.map((r) => within(r, folder)), ...rows.slice(to)];
}

/** A place in the list: before this row, or at the end, and in this folder. */
export type Place = { before?: string; folder?: string };
/** Moves a row, or a folder with all that is in it. */
export function moved(rows: readonly Row[], id: string, { before, folder }: Place): Row[] {
  const block = blockOf(rows, id);
  if (!block.length || block.some((r) => r.id === before)) return [...rows];
  const rest = rows.filter((r) => !block.includes(r));
  let at = before === undefined ? rest.length : rest.findIndex((r) => r.id === before);
  if (at < 0) at = rest.length;
  const into = block[0].kind === "folder" ? -1 : rest.findIndex((r) => r.id === folder && r.kind === "folder");
  if (into >= 0) at = Math.min(endOf(rest, into), Math.max(into + 1, at));
  // Nothing comes between the rows of a folder without being in it.
  else if (rest[at]?.in) at = endOf(rest, rest.findIndex((r) => r.id === rest[at].in));
  const placed = block[0].kind === "folder" ? block : block.map((r) => within(r, into >= 0 ? folder : undefined));
  return [...rest.slice(0, at), ...placed, ...rest.slice(at)];
}
/** Where one step up or down takes a row: into a folder, through it and out again. Nothing at either end. */
export function step(rows: readonly Row[], id: string, by: 1 | -1): Place | undefined {
  const at = rows.findIndex((r) => r.id === id);
  const row = rows[at];
  if (!row) return;
  const end = row.kind === "folder" ? endOf(rows, at) : at + 1;
  if (by > 0) {
    const next = rows[end];
    if (row.in && next?.in !== row.in) return { before: next?.id };
    if (!next) return;
    if (row.kind !== "folder" && next.kind === "folder" && !next.closed) return { before: rows[end + 1]?.id, folder: next.id };
    return { before: rows[next.kind === "folder" ? endOf(rows, end) : end + 1]?.id, folder: row.in };
  }
  const last = rows[at - 1];
  if (!last) return;
  if (row.in) return last.id === row.in ? { before: last.id } : { before: last.id, folder: row.in };
  const above = last.kind === "folder" ? last : folderOf(rows, last);
  if (!above) return { before: last.id };
  return row.kind === "folder" || above.closed ? { before: above.id } : { before: rows[end]?.id, folder: above.id };
}

const drawn = new WeakMap<readonly Row[], readonly Row[]>();
/** The rows as they are drawn: what is in a hidden folder is hidden. The same list gives the same one. */
export function asDrawn(rows: readonly Row[]): readonly Row[] {
  const hidden = new Set(rows.flatMap((r) => (r.kind === "folder" && r.hidden ? [r.id] : [])));
  if (!hidden.size) return rows;
  let made = drawn.get(rows);
  if (!made) {
    made = rows.map((r) => (!r.in || !hidden.has(r.in) ? r : r.kind === "maths" || r.kind === "picture" ? { ...r, hidden: true } : r.kind === "table" ? { ...r, columns: r.columns.map((c) => ({ ...c, hidden: true })) } : r));
    drawn.set(rows, made);
  }
  return made;
}
