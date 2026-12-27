// The teacher's hand on the person's calculator. The server works out what the
// teacher asked for (lib/server/calculator.ts) and sends what that changes, row by
// row, with what it took each of the person's rows to be. Here that joins what
// is on the calculator now: where the person has changed the same thing
// meanwhile, theirs stays. Used on both sides, so nothing of the page is in it.
import { z } from "zod";
import { endOf, tidy } from "./folders";
import { isEmptyRow, maths, newId, type Plot, type Row, type Span } from "./state";

/** Whose a row is shows in its id. A copy the person makes has another, and is theirs. */
const TEACHERS = /^teacher[0-9a-z]{8}$/;
export const teachersId = () => "teacher" + newId();
export const isTeachers = (row: Pick<Row, "id">) => TEACHERS.test(row.id);
/** What is left of the list without them. What the person put in a folder of the teacher's stays. */
export function withoutTeachers(rows: readonly Row[]): Row[] {
  const left = tidy(rows.filter((r) => !isTeachers(r)));
  return left.length ? left : [maths("")];
}

/** Read with readPlot() before it is used. */
const Kept = z.custom<Plot>((v) => typeof v === "object" && v !== null && !Array.isArray(v));
const RowShape = z.custom<Row>((v) => typeof v === "object" && v !== null && typeof (v as Row).id === "string");
const SpanShape = z.tuple([z.number(), z.number()]);
export const Patch = z.object({
  /** New rows, below the one named in `below`, and changed ones with what they `were`. */
  put: z.array(z.object({ row: RowShape, was: RowShape.optional(), below: z.string().optional() })),
  /** The teacher's own rows that it took away, as they were. */
  gone: z.array(RowShape),
  space: z.boolean().optional(),
  /** What should be seen, whatever the shape of the calculator. */
  view: z.object({ x: SpanShape, y: SpanShape.optional() }).optional(),
  box: z.object({ x: SpanShape, y: SpanShape, z: SpanShape }).optional(),
});
export type Patch = z.infer<typeof Patch>;

/** On a stored reply: the calculator as the teacher left it. */
export const CalculatorRef = z.object({
  plot: Kept,
  /** What there is to see, in a few words. */
  shows: z.string(),
  /** What was changed of the person's own, a line of Markdown each. */
  changed: z.array(z.string()).optional(),
});
export type CalculatorRef = z.infer<typeof CalculatorRef>;
export const CalculatorEvent = z.object({ type: z.literal("calculator"), ref: CalculatorRef, patch: Patch });

/** What goes with each message: the calculator as it is now. */
export type CalculatorTurn = {
  plot?: Plot;
  /** It is too much to send each time. */
  large?: true;
  /** The person left the plot out, so nothing of it is sent. */
  out?: true;
  accent?: string;
  /** What the teacher wanted to change and the person had changed themselves: ids of rows, or "view" or "space". */
  missed?: string[];
};
/** In characters, as JSON. */
export const MOST_PLOT = 60_000;

/** What goes in place of a picture's data where only its place counts. readPlot() takes it for a picture. */
const STAND_IN = "data:image/png;base64,AAAA";
/** Rows without what their pictures show, which would be too much to send each time. */
export const withoutPictures = (rows: readonly Row[]): Row[] => rows.map((r) => (r.kind === "picture" ? { ...r, src: STAND_IN } : r));
/** The same row with its picture again, if that is among these. */
export function withPicture(row: Row, from: readonly Row[]): Row {
  if (row.kind !== "picture" || row.src !== STAND_IN) return row;
  const own = from.find((r) => r.id === row.id);
  return own?.kind === "picture" ? { ...row, src: own.src } : row;
}
export const isBare = (row: Row) => row.kind === "picture" && row.src === STAND_IN;

const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v;
/** The same row, wherever it lies and whatever order its fields were written in. */
export const sameRow = (a: Row, b: Row) => JSON.stringify(sorted({ ...a, in: undefined })) === JSON.stringify(sorted({ ...b, in: undefined }));

/** The place after the last row that isn't empty. The person may have the caret in what follows. */
export const lastPlace = (rows: readonly Row[]) => rows.findLastIndex((r) => r.kind === "folder" || !isEmptyRow(r)) + 1;

/** Puts a row right below another, or below all when that one is gone. */
export function putBelow(rows: readonly Row[], row: Row, below?: string): Row[] {
  const above = below === undefined ? -1 : rows.findIndex((r) => r.id === below);
  const folder = row.in !== undefined && rows.some((r) => r.id === row.in) ? row.in : undefined;
  let at = above < 0 ? lastPlace(rows) : above + 1;
  if (folder && (above < 0 || (rows[above].id !== folder && rows[above].in !== folder))) at = endOf(rows, rows.findIndex((r) => r.id === folder));
  // It doesn't cut a folder in two.
  else if (!folder && rows[at]?.in) at = endOf(rows, rows.findIndex((r) => r.id === rows[at].in));
  return tidy([...rows.slice(0, at), { ...row, in: folder }, ...rows.slice(at)]);
}

/** What has to be sent to get from one plot to another. */
export function patchOf(before: Plot, after: Plot, seen: Pick<Patch, "view" | "box"> = {}): Patch {
  const old = new Map(before.rows.map((r) => [r.id, r]));
  const now = new Set(after.rows.map((r) => r.id));
  return {
    put: after.rows.flatMap((row, i) => {
      const was = old.get(row.id);
      return !was ? [{ row, ...(i ? { below: after.rows[i - 1].id } : {}) }] : sameRow(was, row) ? [] : [{ row, was }];
    }),
    // An empty row that made way was nobody's.
    gone: before.rows.filter((r) => !now.has(r.id) && isTeachers(r)),
    ...(before.space !== after.space ? { space: after.space } : {}),
    ...seen,
  };
}

/** The rows with the teacher's change in them, and what the person had changed themselves. */
export function join(now: Pick<Plot, "rows" | "space">, patch: Patch): Pick<Plot, "rows" | "space"> & { missed: string[]; put: string[] } {
  let rows = [...now.rows];
  const missed: string[] = [];
  const put: string[] = [];
  for (const { row: bare, was: before, below } of patch.put) {
    const [row, was] = [withPicture(bare, rows), before && withPicture(before, rows)];
    const there = rows.find((r) => r.id === row.id);
    if (!was) {
      if (there) continue;
      rows = putBelow(rows, row, below);
    } else if (there && sameRow(there, was)) rows = rows.map((r) => (r === there ? ({ ...row, in: there.in } as Row) : r));
    else {
      missed.push(row.id);
      continue;
    }
    put.push(row.id);
  }
  for (const row of patch.gone) {
    const there = rows.find((r) => r.id === row.id);
    if (there && sameRow(there, row)) rows = tidy(rows.filter((r) => r !== there));
    else if (there) missed.push(row.id);
  }
  return { rows: rows.length ? rows : [maths("")], space: patch.space ?? now.space, missed, put };
}

/** How high the plot is for its width where it can't be measured. Rather more is seen than was asked for than less. */
export const HIGH = 0.7;
/** A view with all of this in it where the plot is `high` times as high as it is wide. Circles stay round unless the axes are too different. */
export function viewWith(now: Plot["view"], { x, y }: NonNullable<Patch["view"]>, high = 1): Plot["view"] {
  const middle = ([a, b]: Span) => (a + b) / 2;
  const around = (m: number, long: number): Span => [m - long / 2, m + long / 2];
  const wide = x[1] - x[0];
  if (!y) return { x, y: around(middle(now.y), wide * now.ratio * high), ratio: now.ratio };
  const tall = y[1] - y[0];
  if (tall / wide > 3 || wide / tall > 3) return { x, y, ratio: tall / (wide * high) };
  const across = Math.max(wide, tall / high);
  return { x: around(middle(x), across), y: around(middle(y), across * high), ratio: 1 };
}
