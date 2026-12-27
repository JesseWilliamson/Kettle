// Notes the person writes: whose they are, how saves that cross are settled,
// and that saving one starts no extraction.
import { gzipSync } from "node:zlib";
import { beforeEach, expect, test, vi } from "vitest";
import { fakeS3, fakeSign, fakeVectors } from "../../lib/server/fakes";
import { linkedFrom, noteAt, noteName } from "../../lib/schema/notes";
import { notePassages } from "../../lib/server/passages";
import { services, useClients } from "../../lib/server/services";
import { notesRequest } from "./lambda";

const account = "ab".repeat(32);
const other = "cd".repeat(32);
const id = "note_AbcdefGhij12";
const enqueue = vi.fn();
let s3 = fakeS3();
const post = async (path: string, input: unknown, as = account) => {
  const { statusCode, body } = await notesRequest(path, as, input);
  return { status: statusCode, body: JSON.parse(body) };
};
const save = (input: object, as = account) => post("/v2/notes/save", { id, title: "", text: "", rev: 0, ...input }, as);

beforeEach(() => {
  enqueue.mockReset();
  vi.stubEnv("VAULT_BUCKET", "kettle-test-only");
  vi.stubEnv("VECTOR_BUCKET", "kettle-test-vectors");
  s3 = fakeS3();
  useClients({
    s3: s3 as any,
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
  expect((await save({ text: "x".repeat(2_000_001) })).body.error).toContain("2 million characters");
  expect((await save({ text: "\n".repeat(2_000_000) })).status, "the limit, escaped").toBe(200);
  expect((await post("/v2/notes/save", { text: "x".repeat(5 * 1024 * 1024) })).status).toBe(413);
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

const png = (n: number) => Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), Buffer.alloc(40, n)]).toString("base64");
const pic = (n: number) => `pic_Picture0000${n}.png`;
const later = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60_000);

test("earlier versions are kept: the first always, then now and then, and any on request", async () => {
  vi.useFakeTimers({ now: Date.parse("2026-12-01T08:00:00Z"), toFake: ["Date"] });
  const texts = ["One", "Two", "Three", "Four", "Five"];
  await save({ text: texts[0] });
  later(1);
  expect((await save({ text: texts[1], rev: 1 })).body.versions, "a minute old").toEqual([]);
  later(11);
  expect((await save({ text: texts[2], rev: 2 })).body.versions).toMatchObject([{ rev: 2, chars: 3 }]);
  later(1);
  expect((await save({ text: texts[3], rev: 3 })).body.versions).toHaveLength(1);
  const last = (await save({ text: texts[4], rev: 4, keep: true })).body;
  expect(last.versions.map((v: any) => v.rev)).toEqual([4, 2]);
  expect((await post("/v2/notes/version", { id, rev: 4 })).body).toEqual({ title: "", text: "Four" });
  expect((await post("/v2/notes/version", { id, rev: 3 })).status).toBe(404);
  expect((await post("/v2/notes/version", { id, rev: 4 }, other)).status).toBe(404);
  // A year of daily edits stays bounded, with the oldest among them.
  let rev = 5;
  for (let day = 0; day < 90; day++) {
    later(24 * 60);
    rev = (await save({ text: "Day " + day, rev })).body.rev;
  }
  const { versions } = (await post("/v2/notes/get", { id })).body;
  expect(versions).toHaveLength(60);
  expect(versions.at(-1).rev).toBe(2);
  const kept = [...s3.objects.keys()].filter((key) => key.includes(id + "/"));
  expect(kept).toHaveLength(60);
  await post("/v2/notes/delete", { id });
  expect([...s3.objects.keys()].filter((key) => key.includes(id))).toEqual([]);
  vi.useRealTimers();
});

test("a file imported again replaces its note, but asks first when that was edited here", async () => {
  const load = (text: string, more = {}) => post("/v2/graph/import", { path: "Bio/Cells.md", text, ...more });
  const { source } = (await load("One.")).body;
  expect((await load("Two.")).status, "nobody edited it").toBe(200);
  const note = async () => (await post("/v2/notes/get", { id: source.id })).body;
  expect(await note()).toMatchObject({ title: "Cells", text: "Two.", rev: 2, versions: [{ rev: 1 }], file: { path: "Bio/Cells.md" } });
  expect((await save({ id: source.id, title: "My cells", text: "Two, edited.", rev: 2 })).status).toBe(200);
  expect(await load("Three.")).toEqual({ status: 409, body: { error: expect.any(String), edited: true } });
  expect(await note()).toMatchObject({ text: "Two, edited.", rev: 3 });
  // Its own words again, as when it is read again, don't make it the file's.
  expect((await load("Two, edited.")).status).toBe(200);
  expect((await load("Three.")).status).toBe(409);
  expect((await load("Three.", { replace: "yes" })).status).toBe(409);
  expect((await load("Three.", { replace: true })).status).toBe(200);
  expect(await note()).toMatchObject({ title: "My cells", text: "Three.", rev: 4 });
  expect((await post("/v2/notes/version", { id: source.id, rev: 3 })).body.text).toBe("Two, edited.");
  // An agent is told the same.
  await save({ id: source.id, title: "", text: "Edited again.", rev: 4 });
  const writer = { account, agent: { scope: "write" } };
  await expect(services().mcp.call("import_source", { path: "Bio/Cells.md", text: "Four." }, writer)).rejects.toThrow("edited here");
  expect(await services().mcp.call("import_source", { path: "Bio/Cells.md", text: "Four.", replace: true }, writer)).toMatchObject({ source: { id: source.id } });
  // Deleted and imported again, it is new.
  expect((await post("/v2/graph/delete", { sourceId: source.id })).status).toBe(200);
  expect((await save({ id: source.id, text: "Late", rev: 6 })).status).toBe(404);
  await load("Five.");
  expect(await note()).toMatchObject({ rev: 1, text: "Five." });
});

test("a tag is renamed or taken out everywhere, and nothing is read again because of it", async () => {
  const cells = "note_Cells0000001";
  await save({ title: "A", text: "---\ntags: [bio, maths]\n---\nAbout #Bio and #bio/cells, not `#bio`." });
  await save({ id: cells, title: "B", text: "Nothing here. #biology" });
  await services().importSource(account, "C.md", "Imported #bio.");
  const { extraction, checks, graph } = services();
  const passages = notePassages((await services().notes.get(account, id))!.text);
  await extraction.cover(account, (doc) => void (doc.sources[id] = { [passages[0].fp]: "2026-01-01" }));
  await checks.store(account, id, { [passages[0].fp]: [{ id: "claim_1", quote: "About #Bio", verdict: "disputed", reason: "x", checkedAt: "", propositions: [], dismissedAt: "2026-01-01" }] }, new Set(passages.map((p) => p.fp)));
  await checks.progress(account, id, "read", { state: "done", rev: 1 });
  await graph.merge(account, { origin: { source: "note:" + id }, propositions: [{ id: "p1", name: "X", statement: "X is.", part: passages[0].fp }] });

  const { body } = await post("/v2/notes/tag", { from: "bio", to: "life science" });
  expect(body.notes.map((n: any) => n.name).sort()).toEqual(["A", "C"]);
  const now = (await services().notes.get(account, id))!;
  expect(now.text).toBe("---\ntags: [life-science, maths]\n---\nAbout #life-science and #life-science/cells, not `#bio`.");
  const [{ fp }] = notePassages(now.text);
  expect(Object.keys((await extraction.coverage(account)).sources[id])).toEqual([fp]);
  expect((await checks.detail(account, id))).toMatchObject({ read: { rev: 2 }, claims: [{ quote: "About #life-science", dismissedAt: "2026-01-01" }] });
  expect(Object.values((await graph.read(account)).nodes)[0].provenance[0].part).toBe(fp);

  const read = (tag?: string) => services().mcp.call("list_sources", { tag }, { account, agent: { scope: "read" } }) as any;
  expect(await read("#Life-Science")).toMatchObject({ notes: [{ name: "A", tags: ["life-science", "maths", "life-science/cells"] }], sources: [{ name: "C" }] });
  expect((await read("life")).notes).toEqual([]);
  expect((await read()).notes).toHaveLength(2);

  await post("/v2/notes/tag", { from: "maths", to: null });
  expect((await services().notes.get(account, id))!.text).toContain("tags: [life-science]");
  for (const input of [{ from: "", to: "x" }, { from: "a", to: "12" }, { from: "a" }, { to: "x" }]) expect((await post("/v2/notes/tag", input)).status, JSON.stringify(input)).toBe(400);
  expect((await post("/v2/notes/tag", { from: "life-science", to: "y" }, other)).body).toEqual({ notes: [] });
});

test("pictures are checked, private, and go with the last note that has them", async () => {
  const picture = (input: object, as = account) => notesRequest("/v2/notes/picture", as, input);
  expect((await picture({ id: pic(1), data: png(1) })).statusCode).toBe(200);
  const got = await picture({ id: pic(1) });
  expect([got.statusCode, got.headers["content-type"], got.headers["x-content-type-options"]]).toEqual([200, "image/png", "nosniff"]);
  // What is stored under an id stays.
  await picture({ id: pic(1), data: png(9) });
  expect(Buffer.from((await services().pictures.read(account, pic(1)))!.bytes).toString("base64")).toBe(png(1));
  expect((await picture({ id: pic(1) }, other)).statusCode).toBe(404);
  const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>").toString("base64");
  for (const bad of [{ id: pic(2), data: svg }, { id: "pic_Picture00002.svg", data: svg }, { id: pic(2).replace("png", "jpg"), data: png(1) }, { id: "../x.png", data: png(1) }, { id: pic(2), data: "no" }, { id: pic(2), data: 5 }])
    expect((await picture(bad)).statusCode, JSON.stringify(bad)).toBe(400);
  const large = Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), Buffer.alloc(3.6 * 1024 * 1024)]).toString("base64");
  expect((await picture({ id: pic(2), data: large })).statusCode).toBe(400);

  const draw = "draw_Drawing00001";
  const scene = gzipSync(JSON.stringify([{ type: "line" }])).toString("base64");
  expect((await picture({ id: draw, data: png(1) })).statusCode, "without a scene").toBe(400);
  expect((await picture({ id: draw, data: png(1), drawing: { scene, accent: "#ff0000" } })).statusCode).toBe(200);
  expect(JSON.parse((await picture({ id: draw, scene: true })).body)).toEqual({ scene, accent: "#ff0000" });
  await picture({ id: pic(3), data: png(3) });

  const copy = "note_Copy00000001";
  const text = `![[${pic(1)}]]\n\n![[${pic(3)}|Words|320]]\n\n![[${draw}]]`;
  await save({ text });
  // Out of the text it is still in an earlier version, or can come back with Undo.
  await save({ text: `![[${pic(1)}]]`, rev: 1 });
  await save({ id: copy, text: `![[${pic(1)}]]` });
  await post("/v2/notes/delete", { id });
  const left = async () => (await Promise.all([pic(1), pic(3), draw].map((id) => picture({ id })))).map((r) => r.statusCode);
  expect(await left()).toEqual([200, 404, 404]);
  expect([...s3.objects.keys()].filter((key) => key.includes("draw_"))).toEqual([]);
  await post("/v2/notes/delete", { id: copy });
  expect(await left()).toEqual([404, 404, 404]);
});

test("the account's pictures have a limit together", async () => {
  s3.objects.set(`v2/${account}/pictures/pic_Large0000001.png`, { body: { length: 2 * 1024 ** 3 } } as any);
  const { statusCode, body } = await notesRequest("/v2/notes/picture", account, { id: pic(1), data: png(1) });
  expect([statusCode, body]).toEqual([400, expect.stringContaining("2 GB")]);
});

test("the list says what a note links to, and who links to it can be found", async () => {
  const target = "note_Target000001";
  await save({ id: target, title: "Prime numbers", text: "---\nicon: 🔢\naliases: [primes]\n---\nTwo." });
  await save({ text: "See [[prime numbers#Proof|this]] and [[2026-12-27]]." });
  await services().importSource(account, "Maths/Sums.md", "![[primes]]");
  const list = async () => (await post("/v2/notes", {})).body.notes;
  expect((await list()).find((n: any) => n.id === target)).toMatchObject({ icon: "🔢", also: ["primes"] });
  expect(linkedFrom(await list(), target).map((n) => n.name).sort()).toEqual(["See this and 2026-12-27.", "Sums"]);
  expect(noteAt(await list(), "maths/sums")!.name).toBe("Sums");
  // Links still lead to it after it is called something else.
  await save({ id: target, title: "The primes", text: "Two.", rev: 1 });
  expect(noteAt(await list(), "Prime numbers")!.id).toBe(target);
  expect(noteAt(await list(), "")).toBeUndefined();
});
