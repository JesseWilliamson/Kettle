import { expect, test } from "vitest";
import { describe } from "./describe";
import { Engine } from "./engine";
import { isTeachers, join, patchOf, putBelow, teachersId, viewWith, withoutPictures, withoutTeachers } from "./hand";
import { emptyPlot, maths, readPlot, type Maths, type Plot, type Row } from "./state";

const row = (id: string, latex: string, more: object = {}) => ({ ...maths(latex), id, ...more }) as Maths;
const plot = (...rows: Row[]): Plot => ({ ...emptyPlot(), rows });
const latex = (rows: readonly Row[]) => rows.map((r) => (r.kind === "maths" ? r.latex : r.kind));

test("the teacher's rows are known by their id, which a stored plot keeps and a copy doesn't have", () => {
  const id = teachersId();
  expect(isTeachers({ id })).toBe(true);
  expect(readPlot(JSON.parse(JSON.stringify(plot(row(id, "y=x"))))).rows[0].id).toBe(id);
  expect(isTeachers(maths("y=x"))).toBe(false);
});

test("new rows go below what is there, and above the empty row with the caret", () => {
  const before = plot(row("a", "y=x"), row("e", ""));
  const after = { ...before, rows: putBelow(before.rows, row(teachersId(), "y=2")) };
  expect(latex(after.rows)).toEqual(["y=x", "y=2", ""]);
  // Meanwhile the person has written in it.
  const now = plot(row("a", "y=x"), row("e", "y=5"));
  expect(latex(join(now, patchOf(before, after)).rows)).toEqual(["y=x", "y=2", "y=5"]);
});

test("where both changed the same row the person's stays, and the rest is done", () => {
  const mine = teachersId();
  const before = plot(row("a", "a=1"), row("b", "y=x"), row(mine, "y=3"));
  const after = { ...before, space: true, rows: [row("a", "a=2", { color: before.rows[0].kind === "maths" && before.rows[0].color }), { ...(before.rows[1] as Maths), hidden: true }] };
  const patch = patchOf(before, after as Plot);
  const now = { ...before, rows: [{ ...(before.rows[0] as Maths), latex: "a=4" }, before.rows[1], { ...(before.rows[2] as Maths), latex: "y=4" }] };
  const joined = join(now, patch);
  expect(latex(joined.rows)).toEqual(["a=4", "y=x", "y=4"]);
  expect((joined.rows[1] as Maths).hidden).toBe(true);
  expect(joined.missed).toEqual(["a", mine]);
  expect(joined.space).toBe(true);
  // A row of theirs that is gone from the plan isn't taken away.
  expect(patchOf(before, plot(before.rows[1])).gone.map((r) => r.id)).toEqual([mine]);
});

test("a row the person deleted doesn't come back", () => {
  const before = plot(row("a", "a=1"), row("b", "y=x"));
  const after = plot({ ...(before.rows[0] as Maths), latex: "a=2" }, before.rows[1]);
  const { rows, missed } = join(plot(before.rows[1]), patchOf(before, after));
  expect([latex(rows), missed]).toEqual([["y=x"], ["a"]]);
});

test("all of the teacher's are removed together, and what the person put in its folder stays", () => {
  const folder = teachersId();
  const rows: Row[] = [{ id: folder, kind: "folder", text: "Try" }, row(teachersId(), "y=2", { in: folder }), row("own", "y=x", { in: folder })];
  expect(withoutTeachers(rows)).toEqual([expect.objectContaining({ id: "own", latex: "y=x" })]);
  expect(withoutTeachers(rows)[0].in).toBeUndefined();
  expect(latex(withoutTeachers(rows.slice(0, 2)))).toEqual([""]);
});

test("a view has all in it that was asked for, with round circles unless the axes are too different", () => {
  const { view } = emptyPlot();
  expect(viewWith(view, { x: [0, 4], y: [0, 2] }, 0.5)).toEqual({ x: [0, 4], y: [0, 2], ratio: 1 });
  expect(viewWith(view, { x: [0, 2], y: [0, 4] }, 0.5)).toEqual({ x: [-3, 5], y: [0, 4], ratio: 1 });
  expect(viewWith(view, { x: [0, 1], y: [0, 100] }, 1)).toEqual({ x: [0, 1], y: [0, 100], ratio: 100 });
});

test("the description says whose a row is", () => {
  const all = plot(row("a", "y=x"), row(teachersId(), "y=2"));
  expect(describe(all, new Engine().read(all)).split("\n").slice(1)).toEqual([expect.stringMatching(/^1\. \$y=x\$/), expect.stringMatching(/^2\. \(by the teacher\) \$y=2\$/)]);
});

test("a picture goes to the teacher without what it shows, and has it still when the teacher has hidden it", () => {
  const src = "data:image/png;base64," + "iVBORw0K".repeat(9000);
  const picture: Row = { id: "p", kind: "picture", src, name: "Map", shape: 1, x: "0", y: "0", w: "4" };
  const now = readPlot(plot(row("a", "y=x"), picture));
  const sent = readPlot(JSON.parse(JSON.stringify({ ...now, rows: withoutPictures(now.rows) })));
  expect(JSON.stringify(sent).length).toBeLessThan(2000);
  expect(sent.rows).toHaveLength(2);
  const after = { ...sent, rows: sent.rows.map((r) => (r.id === "p" ? ({ ...r, hidden: true } as Row) : r)) };
  const { rows, missed } = join(now, patchOf(sent, after));
  expect(missed).toEqual([]);
  expect(rows[1]).toMatchObject({ src, hidden: true });
});
