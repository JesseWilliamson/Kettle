import { expect, test } from "vitest";
import { Batch, type Change, type Database, type Property } from "../schema/database";
import { apply, inverse } from "./change";
import { databaseOf, cellsOf, intoDatabase, parseCsv, tableText, writeCsv } from "./csv";
import { letters } from "./ids";
import { arranged, grouped, pageOf, monthAfter, rowFor, viewFor } from "./view";
import { dateIn, guess, numberIn, turned, valueOf } from "./values";

const at = "2026-12-20T10:00:00.000Z";
const id = "db_AbcdefGhij12";
const row = (n: number) => "note_" + String(n).padStart(12, "0");
const p = { status: "p_status00", due: "p_due00000", pages: "p_pages000", tags: "p_tags0000", read: "p_read0000" };
const status: Property = { id: p.status, name: "Status", type: "status", options: [{ id: "o_todo0000", name: "To read", color: "gray", stage: "todo" }, { id: "o_done0000", name: "Read", color: "green", stage: "done" }] };
const properties: Property[] = [status, { id: p.due, name: "Due", type: "date" }, { id: p.pages, name: "Pages", type: "number" }, { id: p.tags, name: "Topics", type: "multi", options: [{ id: "o_maths000", name: "Maths", color: "blue" }, { id: "o_physics0", name: "Physics", color: "red" }] }];
const base = (): Database =>
  apply(undefined, {
    database: id, id: "batch0000000", at,
    changes: [{ do: "create", name: "Books", label: "Title", properties, views: [viewFor({ properties }, "table")], rows: [
      { id: row(1), title: "Topology", values: { [p.status]: "o_todo0000", [p.due]: "2026-12-27", [p.pages]: 320, [p.tags]: ["o_maths000"] } },
      { id: row(2), title: "Optics", values: { [p.status]: "o_done0000", [p.pages]: 90, [p.tags]: ["o_physics0", "o_maths000"] } },
      { id: row(3), title: "algebra", values: { [p.due]: "2027-01-02" } },
    ] }],
  })!;
const run = (db: Database | undefined, ...changes: Change[]) => {
  const batch = Batch.parse({ database: id, id: letters(12), at, rev: db?.rev ?? 0, changes });
  return apply(db, batch)!;
};
const names = (rows: { title: string }[]) => rows.map((r) => r.title);

test("changes made on two devices at once both count, in either order", () => {
  const mine: Change[] = [{ do: "set", row: row(1), values: { [p.pages]: 321 } }, { do: "add", rows: [{ id: row(4), title: "Mine", values: {} }] }];
  const theirs: Change[] = [{ do: "set", row: row(1), title: "General topology", values: { [p.status]: "o_done0000" } }, { do: "option", property: p.status, option: { id: "o_later000", name: "Later", color: "pink" } }, { do: "rename", property: p.due, name: "Deadline" }];
  for (const db of [run(run(base(), ...mine), ...theirs), run(run(base(), ...theirs), ...mine)]) {
    expect(db.rows[0]).toMatchObject({ title: "General topology", values: { [p.pages]: 321, [p.status]: "o_done0000" } });
    expect(db.rows).toHaveLength(4);
    expect(db.properties[0].options).toHaveLength(3);
    expect(db.properties[1].name).toBe("Deadline");
  }
});
test("a change to a row that was removed elsewhere brings it back", () => {
  const without = run(base(), { do: "remove", rows: [row(1)] });
  expect(names(without.rows)).toEqual(["Optics", "algebra"]);
  const back = run(without, { do: "set", row: row(1), values: { [p.pages]: 5 } });
  expect(back.rows.at(-1)).toMatchObject({ title: "Topology", values: { [p.pages]: 5, [p.due]: "2026-12-27" } });
  expect(back.removed!.rows).toEqual([]);
});
test("a batch that arrives twice counts once, and values of the wrong kind don't get in", () => {
  const batch = { database: id, id: "twice0000000", at, changes: [{ do: "set", row: row(1), values: { [p.pages]: "many", [p.due]: "2026-13-45", [p.status]: "o_done0000" } } as Change] };
  const once = apply(base(), batch)!;
  expect(once.rows[0].values).toMatchObject({ [p.pages]: 320, [p.due]: "2026-12-27", [p.status]: "o_done0000" });
  expect(apply(once, batch)).toBe(once);
  expect(apply(undefined, batch)).toBeUndefined();
});
test("another kind keeps what can be kept, and taking it back returns everything", () => {
  const db = base();
  const into = turned(db, db.properties[2], "text", "p_new00000");
  const text = run(db, { do: "turn", property: p.pages, into });
  expect(text.rows[0].values.p_new00000).toBe("320");
  expect(text.views[0].shown).toEqual([p.status, p.due, "p_new00000", p.tags]);
  const again = run(text, { do: "return", property: p.pages, instead: "p_new00000" });
  expect(again.properties).toEqual(db.properties);
  expect(again.views).toEqual(db.views);
  expect(valueOf(again.rows[0], again.properties[2])).toBe(320);
  // Options stay options; words become options.
  const select = run(db, { do: "turn", property: p.tags, into: turned(db, db.properties[3], "select", "p_new00000") });
  expect(select.rows.map((r) => r.values.p_new00000)).toEqual(["o_maths000", "o_physics0", undefined]);
  const one = turned(text, text.properties[2], "select", "p_new00001");
  expect(one.options!.map((o) => o.name)).toEqual(["320", "90"]);
  expect(run(run(db, { do: "drop", property: p.due }), { do: "return", property: p.due }).rows).toEqual(db.rows);
});
test("what is done can be taken back", () => {
  const db = base();
  for (const change of [
    { do: "set", row: row(1), title: "X", values: { [p.pages]: null, [p.due]: "2026-01-01" } },
    { do: "move", row: row(3), after: null },
    { do: "option", property: p.tags, option: { id: "o_maths000", name: "Mathematics", color: "green" } },
    { do: "option", property: p.tags, option: { id: "o_new00000", name: "New", color: "green" } },
    { do: "look", view: db.views[0].id, change: { sorts: [{ field: "title" }], name: "Y" } },
  ] as Change[]) {
    const { rows, properties, views } = run(run(db, change), ...inverse(db, change));
    expect({ rows, properties, views: views.map(({ id, name, sorts, shown }) => ({ id, name, sorts, shown })) }, change.do).toEqual({ rows: db.rows, properties: db.properties, views: db.views.map(({ id, name, sorts, shown }) => ({ id, name, sorts, shown })) });
  }
});

test("views filter, sort and group", () => {
  const db = base();
  const see = (view: object, today = "2026-12-27") => names(arranged(db, { filters: [], sorts: [], ...view }, { today }));
  expect(see({})).toEqual(["Topology", "Optics", "algebra"]);
  expect(see({ sorts: [{ field: "title" }] })).toEqual(["algebra", "Optics", "Topology"]);
  // Those without a value are last, up or down.
  expect(see({ sorts: [{ field: p.due }] })).toEqual(["Topology", "algebra", "Optics"]);
  expect(see({ sorts: [{ field: p.due, down: true }] })).toEqual(["algebra", "Topology", "Optics"]);
  expect(see({ sorts: [{ field: p.status, down: true }] })).toEqual(["Optics", "Topology", "algebra"]);
  expect(see({ filters: [{ field: p.pages, test: "above", value: 100 }] })).toEqual(["Topology"]);
  expect(see({ filters: [{ field: p.tags, test: "has", value: ["o_maths000"] }] })).toEqual(["Topology", "Optics"]);
  expect(see({ filters: [{ field: p.tags, test: "lacks", value: ["o_physics0"] }] })).toEqual(["Topology", "algebra"]);
  expect(see({ filters: [{ field: p.due, test: "is", value: "today" }] })).toEqual(["Topology"]);
  expect(see({ filters: [{ field: p.due, test: "week" }] })).toEqual(["Topology"]);
  expect(see({ filters: [{ field: "title", test: "has", value: "OP" }, { field: p.status, test: "empty" }], any: true })).toEqual(["Topology", "Optics", "algebra"]);
  expect(see({ filters: [{ field: "title", test: "has", value: "OP" }, { field: p.status, test: "is", value: ["o_done0000"] }] })).toEqual(["Optics"]);
  // One that isn't finished, or is about something that is gone, hides nothing.
  expect(see({ filters: [{ field: p.pages, test: "above" }, { field: "p_gone0000", test: "empty" }] })).toHaveLength(3);
  expect(grouped(db.rows, status).map((g) => [g.name, names(g.rows)])).toEqual([["No status", ["algebra"]], ["To read", ["Topology"]], ["Read", ["Optics"]]]);
  // A new row is where one adds it.
  expect(rowFor(db, { filters: [{ field: p.tags, test: "has", value: ["o_maths000"] }] }).values).toEqual({ [p.tags]: ["o_maths000"], [p.status]: "o_todo0000" });
  expect(rowFor(db, { filters: [] }, { [p.status]: null, [p.due]: "2026-12-01" }).values).toEqual({ [p.due]: "2026-12-01" });
});
test("a month's page has whole weeks", () => {
  expect(pageOf("2026-12").at(0)).toBe("2026-11-30");
  expect(pageOf("2026-12")).toHaveLength(35);
  expect(pageOf("2027-02")).toHaveLength(28);
  expect([monthAfter("2026-12", 1), monthAfter("2026-01", -1), monthAfter("2026-06", 12)]).toEqual(["2027-01", "2025-12", "2027-06"]);
});

test("numbers and dates are read as people write them, and nothing is guessed", () => {
  expect(["1,234.5", "1.234,5", "1 234", "12 %", "$5", "-3e2", "1,5", "12a", "1-2"].map(numberIn)).toEqual([1234.5, 1234.5, 1234, 12, 5, -300, 1.5, undefined, undefined]);
  expect(["2026-12-27", "27.12.2026", "27/12/2026", "12/27/2026", "3/4/2026", "December 27, 2026", "27 Dec 2026", "31.2.2026", "May"].map(dateIn)).toEqual(["2026-12-27", "2026-12-27", "2026-12-27", "2026-12-27", undefined, "2026-12-27", "2026-12-27", undefined, undefined]);
  const kind = (...column: string[]) => guess("X", column, "p_00000000").type;
  expect(kind("Yes", "No", "")).toBe("checkbox");
  expect(kind("1", "2.5")).toBe("number");
  expect(kind("https://a.b", "https://c.d/e")).toBe("link");
  expect(kind("Open", "Done", "Open", "Open")).toBe("select");
  expect(kind("a, b", "a", "b, a", "b")).toBe("multi");
  expect(kind("A longer sentence, with a comma", "Another one", "A third")).toBe("text");
  expect(kind("", "")).toBe("text");
});
test("CSV goes in and comes out the same", () => {
  const text = 'Title;Status;Pages;Says\r\n"A ""quoted""; name";Open;12;"two\nlines"\r\nB;Done;3;\r\nC;Open;;=1+1\r\n';
  const cells = parseCsv(text);
  expect(cells[1]).toEqual(['A "quoted"; name', "Open", "12", "two\nlines"]);
  const db = run(undefined, databaseOf(cells, "Things"));
  expect(db).toMatchObject({ name: "Things", label: "Title", rows: { length: 3 } });
  expect(db.properties.map((q) => q.type)).toEqual(["select", "number", "text"]);
  const out = cellsOf(db, db.rows, ["title", ...db.properties.map((q) => q.id)]);
  expect(out).toEqual(cells);
  // A spreadsheet must not run what a cell says.
  expect(writeCsv(out)).toContain(",'=1+1");
  expect(writeCsv([["-5", "+1.5", "-x"]])).toBe("-5,+1.5,'-x\r\n");
  // Into one that is there: by name, with new options and columns.
  const more = run(db, ...intoDatabase(db, parseCsv("Pages,Title,Status,Year\n7,D,Waiting,2020\n"), db.views[0].id));
  expect(more.rows).toHaveLength(4);
  expect(cellsOf(more, more.rows.slice(3), ["title", ...more.properties.map((q) => q.id)])[1]).toEqual(["D", "Waiting", "7", "", "2020"]);
  expect(more.views[0].shown).toHaveLength(4);
  expect(tableText(more).split("\n")[2]).toBe('| A "quoted"; name | Open | 12 | two lines |   |');
});
