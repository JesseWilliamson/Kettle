// Notes the person writes: whose they are, how saves that cross are settled,
// and that saving one starts no extraction.
import { beforeEach, expect, test, vi } from "vitest";
import { fakeS3, fakeSign, fakeVectors } from "../../lib/server/fakes";
import { noteName } from "../../lib/schema/notes";
import { services, useClients } from "../../lib/server/services";
import { notesRequest } from "./lambda";

const account = "ab".repeat(32);
const other = "cd".repeat(32);
const id = "note_AbcdefGhij12";
const enqueue = vi.fn();
const post = async (path: string, input: unknown, as = account) => {
  const { statusCode, body } = await notesRequest(path, as, input);
  return { status: statusCode, body: JSON.parse(body) };
};
const save = (input: object, as = account) => post("/v2/notes/save", { id, title: "", text: "", rev: 0, ...input }, as);

beforeEach(() => {
  enqueue.mockReset();
  vi.stubEnv("VAULT_BUCKET", "kettle-test-only");
  vi.stubEnv("VECTOR_BUCKET", "kettle-test-vectors");
  useClients({
    s3: fakeS3() as any,
    vectors: fakeVectors() as any,
    sign: fakeSign("https://storage.test"),
    ai: {} as any,
    enqueue,
  });
});

test("a note is created, changed, listed and deleted", async () => {
  const created = await save({ title: "Primes", text: "Two is prime." });
  expect(created).toMatchObject({ status: 200, body: { id, title: "Primes", text: "Two is prime.", rev: 1 } });
  const changed = await save({ title: "Primes", text: "Two is prime. So is three.", rev: 1 });
  expect(changed.body).toMatchObject({ rev: 2, createdAt: created.body.createdAt });
  expect((await post("/v2/notes/get", { id })).body).toEqual(changed.body);
  expect((await post("/v2/notes", {})).body).toEqual({
    notes: [{ id, name: "Primes", chars: 26, createdAt: created.body.createdAt, updatedAt: changed.body.updatedAt }],
  });
  expect(await post("/v2/notes/delete", { id })).toEqual({ status: 200, body: { ok: true } });
  expect((await post("/v2/notes", {})).body).toEqual({ notes: [] });
  for (const path of ["get", "delete"]) expect((await post("/v2/notes/" + path, { id })).status).toBe(404);
  // Neither a late first save nor a later one brings it back.
  for (const rev of [0, 2]) expect((await save({ text: "Late", rev })).status).toBe(404);
});

test("a save made from an older version is refused, with the note as it is now", async () => {
  await save({ text: "One" });
  const theirs = await save({ text: "One, two", rev: 1 });
  expect(await save({ text: "One, three", rev: 1 })).toEqual({
    status: 409,
    body: { error: "This note was changed somewhere else.", note: theirs.body },
  });
  // The same words again: the first answer was lost on the way.
  expect(await save({ text: "One, two", rev: 1 })).toEqual({ status: 200, body: theirs.body });
  // Of saves that race, exactly one wins.
  const race = await Promise.all(["a", "b", "c", "d"].map((text) => save({ text, rev: 2 })));
  expect(race.map((r) => r.status).sort()).toEqual([200, 409, 409, 409]);
  const won = race.find((r) => r.status === 200)!.body;
  expect((await post("/v2/notes/get", { id })).body).toEqual(won);
});

test("another account's note can't be read, changed or deleted", async () => {
  const mine = await save({ text: "Mine" });
  expect((await post("/v2/notes/get", { id }, other)).status).toBe(404);
  expect((await save({ text: "Theirs", rev: 1 }, other)).status).toBe(404);
  expect((await post("/v2/notes/delete", { id }, other)).status).toBe(404);
  expect((await post("/v2/notes", {}, other)).body).toEqual({ notes: [] });
  expect((await post("/v2/notes/get", { id })).body).toEqual(mine.body);
  const { source } = await services().importSource(account, "Light.md", "Light is fast.");
  expect((await post("/v2/graph/source", { id: source.id })).body).toEqual({ text: "Light is fast." });
  expect((await post("/v2/graph/source", { id: source.id }, other)).status).toBe(404);
});

test("ids, sizes and types are checked", async () => {
  for (const bad of ["note_short", "src_0123456789abcdef", "../notes/note_AbcdefGhij12", 5, null]) {
    expect((await save({ id: bad })).status, String(bad)).toBe(400);
    for (const path of ["get", "delete"]) expect((await post("/v2/notes/" + path, { id: bad })).status).toBe(404);
  }
  for (const input of [{ text: 5 }, { title: null }, { rev: -1 }, { rev: 1.5 }, { rev: "1" }])
    expect((await save(input)).status, JSON.stringify(input)).toBe(400);
  expect((await save({ title: "x".repeat(201) })).body.error).toContain("200 characters");
  expect((await save({ text: "x".repeat(500_001) })).body.error).toContain("500,000 characters");
  expect((await save({ text: "\n".repeat(500_000) })).status, "the limit, escaped").toBe(200);
  expect((await post("/v2/notes/save", { text: "x".repeat(3 * 1024 * 1024) })).status).toBe(413);
  expect((await post("/v2/graph/source", { id: "src_x" })).status).toBe(400);
});

test("saving a note starts no extraction by itself, and chats can read it", async () => {
  await save({ title: "Light", text: "Light travels at 300,000 km/s." });
  await save({ title: "Light", text: "Light travels at about 300,000 km/s.", rev: 1 });
  expect(enqueue).not.toHaveBeenCalled();
  expect(await services().graph.snapshot(account)).toEqual({ nodes: [], chains: [], sources: [], jobs: [] });
  const agent = { account, agent: { scope: "read" } };
  const list: any = await services().mcp.call("list_sources", {}, agent);
  expect(list).toMatchObject({ sources: [], notes: [{ id, name: "Light" }] });
  expect(await services().mcp.call("read_source", { id, offset: 6 }, agent)).toMatchObject({
    name: "Light",
    content: "travels at about 300,000 km/s.",
  });
  await expect(services().mcp.call("read_source", { id }, { ...agent, account: other })).rejects.toThrow("No note has");
});

test("a note without a title is called by its first words", () => {
  expect(noteName({ title: "  My   note ", text: "x" })).toBe("My note");
  expect(noteName({ title: "", text: "\n---\n## Why primes?\nBecause" })).toBe("Why primes?");
  expect(noteName({ title: " ", text: "word ".repeat(30) })).toHaveLength(60);
  expect(noteName({ title: "", text: "" })).toBe("Untitled");
});
