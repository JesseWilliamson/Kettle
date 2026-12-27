// Databases on the server: whose they are, changes made on two devices at
// once, and the notes that their rows are.
import { beforeEach, expect, test, vi } from "vitest";
import { fakeS3, fakeSign, fakeVectors } from "../../lib/server/fakes";
import { services, useClients } from "../../lib/server/services";
import { readingList, rowId, status } from "../support/databases";
import { notesRequest } from "./lambda";

const account = "ab".repeat(32);
const other = "cd".repeat(32);
const id = "db_ReadingList1";
const page = "note_ReadingPage1";
let s3 = fakeS3();
let batches = 0;
const post = async (path: string, input: unknown, as = account) => {
  const { statusCode, body } = await notesRequest("/v2/" + path, as, input);
  return { status: statusCode, body: JSON.parse(body) };
};
const change = (changes: unknown[], more: object = {}, as = account) => post("databases/change", { database: id, id: "batch" + String(++batches).padStart(7, "0"), at: "2026-07-20T10:00:00.000Z", rev: 1, changes, ...more }, as);
const get = async () => (await post("databases/get", { id })).body;
const write = (row: string, text: string, more: object = {}) => post("notes/save", { id: row, title: "", text, rev: 0, database: id, ...more });
const ids = async () => (await post("notes", {})).body.notes.map((n: any) => n.id);

beforeEach(async () => {
  vi.stubEnv("VAULT_BUCKET", "kettle-test-only");
  vi.stubEnv("VECTOR_BUCKET", "kettle-test-vectors");
  s3 = fakeS3();
  useClients({ s3: s3 as any, vectors: fakeVectors() as any, sign: fakeSign("https://storage.test"), ai: {} as any, enqueue: vi.fn() });
  const { name, label, properties, views, rows } = readingList();
  expect((await change([{ do: "create", name, label, properties, views, rows: rows.map(({ id, title, values }) => ({ id, title, values })) }], { rev: 0 })).body).toEqual({ rev: 1 });
  await post("notes/save", { id: page, title: "Reading list", text: `![[${id}]]\n`, rev: 0 });
});

test("a database is made, listed and read by its own account alone", async () => {
  expect((await post("databases", {})).body.databases).toMatchObject([{ id, name: "Reading list", rows: 6 }]);
  expect((await get()).rows).toHaveLength(6);
  expect((await post("databases", {}, other)).body).toEqual({ databases: [] });
  expect((await post("databases/get", { id }, other)).status).toBe(404);
  expect((await change([{ do: "name", name: "Mine" }], {}, other)).status).toBe(404);
  for (const bad of ["../graph", "db_short", null]) expect((await post("databases/get", { id: bad })).status).toBe(404);
  expect((await change([{ do: "set", row: rowId(1), values: { [status]: { $ref: 1 } } }])).status).toBe(400);
});

test("what two devices change at once all counts, and a change sent twice counts once", async () => {
  // Both know version 1.
  const [one, two] = await Promise.all([
    change([{ do: "set", row: rowId(1), title: "Friendly" }, { do: "add", rows: [{ id: "note_FromPhone001", title: "From the phone", values: {} }] }], { id: "PhonePhone01" }),
    change([{ do: "set", row: rowId(1), values: { p_pages000: 500 } }, { do: "add", rows: [{ id: "note_FromDesk0001", title: "From the desk", values: {} }] }], { id: "DeskDesk0001" }),
  ]);
  // Whoever was second gets everything back.
  expect([one.body, two.body].filter((b) => b.database)).toHaveLength(1);
  const db = await get();
  expect(db.rows).toHaveLength(8);
  expect(db.rows[0]).toMatchObject({ title: "Friendly", values: { p_pages000: 500 } });
  await change([{ do: "add", rows: [{ id: "note_FromPhone001", title: "From the phone", values: {} }] }], { id: "PhonePhone01" });
  expect((await get()).rows).toHaveLength(8);
});

test("a row changed on one device comes back when another had removed it", async () => {
  await change([{ do: "remove", rows: [rowId(2)] }]);
  expect((await get()).rows).toHaveLength(5);
  await change([{ do: "set", row: rowId(2), values: { p_pages000: 7 } }]);
  expect((await get()).rows.find((r: any) => r.id === rowId(2))).toMatchObject({ title: "Prime Obsession", values: { p_pages000: 7 } });
});

test("a row is a note once it has text, and has the title that the database says", async () => {
  // Without text it opens, and there is no document.
  expect((await post("notes/get", { id: rowId(1) })).body).toMatchObject({ rev: 0, text: "", database: id, title: "A Friendly Introduction to Number Theory" });
  expect(await ids()).toEqual([page]);
  const saved = await write(rowId(1), "Chapter 7.", { title: "Something else" });
  expect(saved.body).toMatchObject({ rev: 1, title: "A Friendly Introduction to Number Theory", database: id });
  await change([{ do: "set", row: rowId(1), title: "Friendly" }]);
  // Renaming isn't a change to the text: who is writing there goes on.
  expect((await post("notes/get", { id: rowId(1) })).body).toMatchObject({ title: "Friendly", rev: 1 });
  expect((await post("notes/save", { id: rowId(1), title: "Old name", text: "Chapter 8.", rev: 1 })).body).toMatchObject({ rev: 2, title: "Friendly" });
  expect((await post("notes", {})).body.notes.find((n: any) => n.id === rowId(1))).toMatchObject({ name: "Friendly", database: id });
});

test("removing a row deletes its note, and deleting the note removes the row", async () => {
  await write(rowId(1), "One.");
  await write(rowId(2), "Two.");
  await change([{ do: "remove", rows: [rowId(1)] }], { rev: 2 });
  expect((await ids()).sort()).toEqual([rowId(2), page].sort());
  expect((await post("notes/get", { id: rowId(1) })).status).toBe(404);
  await post("notes/delete", { id: rowId(2) });
  expect((await get()).rows.map((r: any) => r.id)).toEqual([3, 4, 5, 6].map(rowId));
  // Undone after its text was gone, it can be written in again.
  await change([{ do: "add", rows: [{ id: rowId(1), title: "Again", values: {} }] }]);
  expect((await write(rowId(1), "Once more.")).body).toMatchObject({ rev: 1, text: "Once more.", title: "Again" });
});

test("a database goes with the last note that shows it, and its rows with it", async () => {
  await write(rowId(1), "One.");
  const second = "note_SecondPage01";
  await post("notes/save", { id: second, title: "Also here", text: `![[${id}]]`, rev: 0 });
  await post("notes/delete", { id: page });
  expect((await get()).rows).toHaveLength(6);
  await post("notes/delete", { id: second });
  expect((await post("databases/get", { id })).status).toBe(404);
  expect(await ids()).toEqual([]);
  // A change on its way from another device brings nothing back.
  expect((await change([{ do: "name", name: "Late" }])).status).toBe(404);
  expect([...s3.objects.keys()].filter((k) => k.includes("db_"))).toEqual([]);
});

test("text written in a row whose database is gone stays, as a note of its own", async () => {
  await post("notes/delete", { id: page });
  const { status: code, body } = await write(rowId(1), "Not lost.", { title: "Friendly" });
  expect(code).toBe(200);
  expect(body).toMatchObject({ title: "Friendly", text: "Not lost." });
  expect(body.database).toBeUndefined();
});

test("the teacher finds databases and reads them as a table, and a row with its properties", async () => {
  const call = (name: string, input: object, as = account) => services().mcp.call(name, input, { account: as, agent: { scope: "read" } }) as any;
  expect((await call("list_sources", {})).databases).toMatchObject([{ id, name: "Reading list", rows: 6 }]);
  const { content: text } = await call("read_source", { id });
  expect(text.split("\n")).toHaveLength(8);
  expect(text).toContain("| Title | Status | Topics | Pages | Finish by | Owned | Link |");
  expect(text).toContain("| Prime Obsession | To read | Number theory, History | 422 | 2026-07-29 |");
  await write(rowId(1), "Chapter 7.");
  expect(JSON.stringify(await call("read_source", { id: rowId(1) }))).toMatch(/Reading.*Chapter 7/);
  expect(JSON.stringify(await call("read_source", { id: page }))).toContain(id);
  await expect(call("read_source", { id }, other)).rejects.toThrow("No database has");
});
