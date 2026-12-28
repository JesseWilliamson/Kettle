// Learning pathways: checking, evidence, changes and storage. No AWS, network
// or Claude.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "vitest";
import { ChatEvent } from "@/lib/schema/chat";
import { mermaidSource } from "@/lib/pathway-map";
import type { ToolContext } from "./ai";
import { createChats, type StoredChat } from "./chats";
import { Invalid } from "./errors";
import { fakeS3 } from "./fakes";
import { createPathways } from "./pathway-feature";
import { PATHWAY_PROMPT, withPathway } from "./pathway-tools";
import {
  LIMITS,
  askedAbout,
  changePathway,
  checkGraph,
  createPathway,
  markPiece,
  missingNeeds,
  pathwaySummary,
  pathwayText,
  publicPathway,
  suggest,
  type Evidence,
  type StoredPathway,
} from "./pathways";
import { publicChat } from "./public";
import { replay, teacherTools } from "./teacher";

const piece = (id: string, needs: string[] = [], more = {}) => ({ id, title: "Title " + id, goal: "Do " + id, needs, propositions: [], known: "", ...more });
const plain = (id: string, needs: string[] = []) => (({ known: _known, ...p }: any) => p)(piece(id, needs));
const trig = (first = "ratios"): any => ({
  topic: "Trigonometry",
  pieces: [piece("ratios"), piece("angles"), piece("circle", ["ratios", "angles"]), piece("waves", ["circle"])],
  first,
});
const at = (pathway: StoredPathway | undefined, id: string) => pathway!.pieces.find((p) => p.id === id)!;
const order = (pathway: StoredPathway) => pathway.pieces.map((p) => p.id);

// An answered question about a piece, or about none.
let n = 0;
const answer = (id: string | null, counts = true): Evidence[] => [{ question: "m_" + ++n, counts, ...(id ? { piece: id } : {}) }];
const claim = (id: string) => ({ shown: [{ piece: id, because: "You did it." }] });

test("a pathway is checked, ordered by prerequisites and begins at its first piece", () => {
  const scrambled = trig();
  scrambled.pieces.reverse();
  const pathway = createPathway(scrambled);
  assert.deepEqual(order(pathway), ["angles", "ratios", "circle", "waves"]);
  assert.equal(pathway.current, "ratios");
  assert.equal(at(pathway, "ratios").state, "working");
  assert.equal(at(pathway, "angles").state, "new");
  // A prerequisite another one already implies is dropped.
  const implied = trig();
  implied.pieces[3].needs = ["circle", "ratios"];
  assert.deepEqual(at(createPathway(implied), "waves").needs, ["circle"]);
  // Text is one clean line.
  const messy = trig();
  messy.pieces[0].title = "  Side\n ratios‮ ";
  assert.equal(at(createPathway(messy), "ratios").title, "Side ratios");
});

test("pathways that break the rules are refused with something Claude can act on", () => {
  const refuse = (change: (input: any) => void, message: RegExp) => {
    const input = trig();
    change(input);
    assert.throws(() => createPathway(input), (e) => e instanceof Invalid && message.test(e.message), String(message));
  };
  refuse((p) => (p.pieces[0].needs = ["waves"]), /circle: .*ratios.*circle.*waves/);
  refuse((p) => (p.pieces[0].needs = ["ratios"]), /can't need itself/);
  refuse((p) => (p.pieces[2].needs = ["nope"]), /"nope".*The pieces are: ratios, angles/);
  refuse((p) => (p.pieces[1].id = "ratios"), /Two pieces have the id ratios/);
  refuse((p) => (p.pieces[1].title = "title RATIOS"), /same title/);
  refuse((p) => (p.pieces[0].id = "Not a slug"), /short slug/);
  refuse((p) => (p.pieces[0].id = "__proto__"), /short slug/);
  refuse((p) => (p.pieces[0].title = " "), /title of ratios is empty/);
  refuse((p) => (p.pieces[0].goal = "x".repeat(201)), /201 characters; keep it to 200/);
  refuse((p) => (p.pieces.length = 2), /at least 3/);
  refuse((p) => (p.pieces = Array.from({ length: 13 }, (_, i) => piece("p" + i))), /at most 12/);
  refuse((p) => (p.first = "nope"), /isn't one of the pieces/);
  refuse((p) => (p.pieces[0].propositions = ["n_Missing00001"]), /not a proposition id|not in their graph/);
  assert.throws(() => checkGraph(Array.from({ length: LIMITS.pieces + 1 }, (_, i) => plain("p" + i))), /at most 24/);
});

test("a piece starts as shown only with evidence", () => {
  const id = "n_abcdefghijk1";
  const input = (propositions: string[]) => {
    const p = trig("angles");
    Object.assign(p.pieces[0], { propositions, known: "You explained it before." });
    return p;
  };
  const known = new Set([id]);
  // From an earlier chat: yes. From a document only, or nothing: no.
  const shown = createPathway(input([id]), { known, shown: new Set([id]) });
  assert.equal(at(shown, "ratios").state, "shown");
  assert.throws(() => createPathway(input([id]), { known }), /Nothing shows that they already know ratios/);
  assert.throws(() => createPathway(input([])), /Nothing shows/);
  // The opening question shows one piece, if it was answered well.
  assert.equal(at(createPathway(input([]), { answers: answer(null) }), "ratios").state, "shown");
  assert.throws(() => createPathway(input([]), { answers: answer(null, false) }), /Nothing shows/);
  assert.throws(() => createPathway(input([]), { answers: answer("elsewhere") }), /Nothing shows/);
  const two = input([]);
  two.first = "circle";
  two.pieces[1].known = "Also this.";
  assert.throws(() => createPathway(two, { answers: answer(null) }), /Nothing shows/);
});

test("shown needs an answer about that piece that could show it", () => {
  const start = createPathway(trig());
  const update = (answers: Evidence[]) => changePathway(start, claim("ratios"), { answers }).pathway;
  assert.throws(() => update([]), /hasn't answered a question about it yet/);
  assert.throws(() => update(answer("angles")), /hasn't answered/);
  assert.throws(() => update(answer("ratios", false)), /wrong, unsure/);
  // The latest answer decides.
  assert.throws(() => update([...answer("ratios"), ...answer("ratios", false)]), /wrong, unsure/);
  const shown = update([...answer("ratios", false), ...answer("ratios")]);
  assert.equal(at(shown, "ratios").state, "shown");
  assert.equal(at(shown, "ratios").because, "You did it.");
});

test("a reopened piece needs a new answer", () => {
  const first = answer("ratios");
  const shown = changePathway(createPathway(trig()), claim("ratios"), { answers: first }).pathway;
  const open = changePathway(shown, { reopen: ["ratios"] }, { answers: first }).pathway;
  assert.equal(at(open, "ratios").state, "working");
  assert.equal(at(open, "ratios").because, undefined);
  assert.throws(() => changePathway(open, claim("ratios"), { answers: first }), /reopened/);
  assert.equal(at(changePathway(open, claim("ratios"), { answers: [...first, ...answer("ratios")] }).pathway, "ratios").state, "shown");
});

test("a question moves the map, and an unfounded claim in it is dropped", () => {
  const start = createPathway(trig());
  const answers = answer("ratios");
  const good = askedAbout(start, { piece: "angles", ...claim("ratios") }, answers);
  assert.equal(good.piece, "angles");
  assert.equal(good.pathway.current, "angles");
  assert.equal(at(good.pathway, "ratios").state, "shown");
  const bad = askedAbout(start, { piece: "ratios", ...claim("ratios") }, answer("ratios", false));
  assert.equal(bad.pathway, start, "nothing changed");
  for (const odd of [{ piece: "nope" }, { piece: 3, shown: "all" }, { shown: [null, { piece: "ratios" }] }, null])
    assert.deepEqual(askedAbout(start, odd, answers), { pathway: start, piece: null });
});

test("splitting puts the parts where the whole was", () => {
  const start = createPathway(trig());
  const { pathway, note } = changePathway(start, {
    split: [{ piece: "circle", into: [plain("radians"), plain("coordinates", ["radians"]), plain("symmetry", ["radians"])] }],
  });
  assert.deepEqual(at(pathway, "radians").needs, ["ratios", "angles"]);
  assert.deepEqual(at(pathway, "coordinates").needs, ["radians"]);
  assert.deepEqual(at(pathway, "waves").needs, ["coordinates", "symmetry"]);
  assert.equal(at(pathway, "circle"), undefined);
  assert.equal(at(pathway, "radians").partOfTitle, "Title circle");
  assert.equal(note, "split Title circle into 3");
  // Splitting the current piece carries on with its first part.
  const current = changePathway(start, { split: [{ piece: "ratios", into: [plain("similar"), plain("sine", ["similar"])] }] }).pathway;
  assert.equal(current.current, "similar");
  assert.equal(at(current, "similar").state, "working");
  assert.throws(() => changePathway(start, { split: [{ piece: "circle", into: [plain("one")] }] }), /at least two/);
  assert.throws(() => changePathway(start, { split: [{ piece: "circle", into: [plain("a", ["b"]), plain("b", ["a"])] }] }), /circle/);
});

test("adding, renaming, reconnecting and removing keep the map valid", () => {
  const start = createPathway(trig());
  const added = changePathway(start, { add: [plain("similar")], change: [{ id: "ratios", title: "Side ratios", needs: ["similar"] }] }).pathway;
  assert.deepEqual(order(added), ["angles", "similar", "ratios", "circle", "waves"]);
  assert.equal(at(added, "ratios").title, "Side ratios");
  assert.equal(at(added, "ratios").goal, "Do ratios");
  assert.throws(() => changePathway(start, { change: [{ id: "ratios", needs: ["waves"] }] }), /in a circle/);
  const removed = changePathway(start, { remove: ["circle"] }).pathway;
  assert.deepEqual(at(removed, "waves").needs, ["ratios", "angles"]);
  assert.equal(changePathway(start, { remove: ["ratios"] }).pathway.current, null);
  assert.throws(() => changePathway(start, { current: "nope" }), /There is no piece nope/);
  assert.throws(() => changePathway(start, {}), /changes nothing/);
  assert.equal(order(start).length, 4, "the original is untouched");
});

test("the user's word is kept apart from what they have shown", () => {
  const start = createPathway(trig());
  const known = markPiece(start, "ratios", "known");
  assert.equal(at(known, "ratios").mark, "known");
  assert.notEqual(at(known, "ratios").state, "shown");
  let view = publicPathway(known);
  assert.deepEqual([view.shown, view.total, view.current, view.next], [0, 4, null, "angles"]);
  // Skipped pieces no longer count, and what they led to opens up.
  const skipped = markPiece(known, "angles", "skipped");
  view = publicPathway(skipped);
  assert.deepEqual([view.shown, view.total, view.next], [0, 3, "circle"]);
  assert.equal(at(markPiece(known, "ratios", null), "ratios").mark, undefined);
  assert.throws(() => markPiece(start, "nope", "known"), /no longer on the map/);
  assert.throws(() => markPiece(start, "ratios", "shown" as "known"), Invalid);
  // Showing it replaces their word; going back to it takes the mark off.
  assert.equal(at(changePathway(known, claim("ratios"), { answers: answer("ratios") }).pathway, "ratios").mark, undefined);
  assert.equal(at(changePathway(skipped, { current: "angles" }).pathway, "angles").mark, undefined);
  const shown = changePathway(start, claim("ratios"), { answers: answer("ratios") }).pathway;
  assert.equal(markPiece(shown, "ratios", "skipped"), shown, "a shown piece stays shown");
});

test("what comes next is ready, and begun pieces come first", () => {
  const start = createPathway(trig());
  assert.equal(suggest(start), "ratios");
  assert.deepEqual(missingNeeds(start, "circle"), ["ratios", "angles"]);
  const jumped = changePathway(start, { current: "waves" }).pathway;
  assert.equal(suggest(jumped), "ratios");
  let all = start;
  for (const id of order(start)) all = markPiece(all, id, "known");
  assert.equal(suggest(all), null);
  assert.match(pathwayText(all), /Every piece is shown, known or skipped/);
  assert.deepEqual(pathwaySummary(all), { topic: "Trigonometry", shown: 0, total: 4 });
  assert.deepEqual(pathwaySummary(start), { topic: "Trigonometry", shown: 0, total: 4 });
});

test("Claude sees the whole pathway compactly; the app never sees bookkeeping", () => {
  const answers = answer("ratios");
  const pathway = changePathway(createPathway(trig()), { ...claim("ratios"), current: "angles" }, { answers }).pathway;
  const text = pathwayText(pathway);
  assert.match(text, /"Trigonometry", 1 of 4 pieces shown/);
  assert.match(text, /- ratios: Title ratios \[shown\] Goal: Do ratios/);
  assert.match(text, /- angles: Title angles \[working on it, current\]/);
  assert.match(text, /- circle: Title circle \[not started\] needs ratios, angles\./);
  const reopened = changePathway(pathway, { reopen: ["ratios"] }, { answers }).pathway;
  assert.ok(at(reopened, "ratios").spent);
  assert.ok(!JSON.stringify(publicPathway(reopened)).includes("spent"));
  assert.ok(!JSON.stringify(publicPathway(pathway)).includes('"from"'));
});

// Storage -------------------------------------------------------------------

const account = createHash("sha256").update("kettle:pathways").digest("hex");
async function setup() {
  const s3 = fakeS3();
  const chats = createChats({ s3: s3 as any, bucket: "kettle-test-only" });
  const nodes = {
    n_FromAChat001: { provenance: [{ source: "chat:c_000000000000" }] },
    n_FromAGap0001: { provenance: [{ source: "chat:c_000000000000", how: "gap" as const }] },
    n_WasTold00001: { provenance: [{ source: "chat:c_000000000000", how: "told" as const }] },
    n_FromADoc0001: { provenance: [{ source: "src:src_0000000000000000" }] },
  };
  const { feature, mark } = createPathways({ chats, graph: { read: async () => ({ nodes }) } });
  const { id } = await chats.create(account, "Trigonometry");
  const events: any[] = [];
  // What the app gets has to be an event it knows.
  const emit = (event: ChatEvent) => void events.push(ChatEvent.parse(event));
  const ctx: ToolContext = { account, chatId: id, agent: { id: "a", scope: "read" }, reply: {}, input: {}, emit, spend: () => {}, model: "claude-opus-5-6", roomUsd: () => 1, say: () => {}, show: () => {}, person: {} };
  const [start, update] = feature.tools!;
  const current = async () => (await chats.get(account, id)) as StoredChat;
  return {
    s3,
    chats,
    id,
    events,
    ctx,
    current,
    mark: (piece: string, value: "known" | "skipped" | null) => mark(account, id, piece, value),
    start: async (input: any) => start.run(input, ctx) as Promise<string>,
    update: async (input: any) => update.run(input, ctx),
    asked: async (input: any) => (await feature.asked!(ctx, input, {} as any))?.piece,
    begin: async (jump?: string) => (await feature.begin!({ account, chat: await current(), input: { jump }, emit }))?.context,
  };
}

test("the tools store the pathway in its chat, tell the app and tell Claude", async () => {
  const { chats, id, current, events, ctx, start, update } = await setup();
  await assert.rejects(update({ current: "ratios" }), /no pathway yet/);
  assert.match(await start(trig()), /ratios: Title ratios \[working on it, current\]/);
  assert.equal((await current()).pathway!.topic, "Trigonometry");
  assert.deepEqual([events[0].type, events[0].pathway.current, events[0].map], ["pathway", "ratios", "Mapped out Trigonometry"]);
  assert.equal(ctx.reply.map, "Mapped out Trigonometry");
  await assert.rejects(start(trig()), /already has the pathway "Trigonometry"/);
  await start({ ...trig(), topic: "Triangles", replace: true });
  await update({ remove: ["waves"] });
  assert.equal(events.at(-1).map, "Removed Title waves");
  // Moving on doesn't draw a new map.
  await update({ current: "angles" });
  assert.equal(events.at(-1).map, undefined);
  // The list has its progress; the app gets it without bookkeeping.
  assert.deepEqual((await chats.list(account))[0].pathway, { topic: "Triangles", shown: 0, total: 3 });
  assert.deepEqual(publicChat(await current()).pathway, events.at(-1).pathway);
  await chats.rename(account, id, "Sides and angles");
  assert.equal((await current()).pathway!.topic, "Triangles");
});

test("known pieces are checked against where a proposition came from", async () => {
  const { start } = await setup();
  const input = trig("angles");
  Object.assign(input.pieces[0], { known: "You showed it.", propositions: ["n_FromADoc0001"] });
  for (const id of ["n_FromADoc0001", "n_FromAGap0001", "n_WasTold00001"]) {
    input.pieces[0].propositions = [id];
    await assert.rejects(start(input), /one only their notes say isn't evidence/);
  }
  input.pieces[0].propositions = ["n_FromAChat001"];
  await start(input);
});

test("concurrent marks and tool calls both hold", async () => {
  const { chats, id, current, start, update, mark } = await setup();
  await start(trig());
  await Promise.all([
    mark("waves", "skipped"),
    mark("angles", "known"),
    update({ add: [plain("extra")] }),
    chats.append(account, id, { role: "user", text: "hello" }),
  ]);
  const saved = await current();
  assert.equal(at(saved.pathway, "waves").mark, "skipped");
  assert.equal(at(saved.pathway, "angles").mark, "known");
  assert.ok(at(saved.pathway, "extra"));
  assert.equal(saved.messages.length, 1);
});

test("deleting the chat deletes its pathway, and nothing brings it back", async () => {
  const { s3, chats, id, start, update, mark } = await setup();
  await start(trig());
  await chats.remove(account, id);
  const kept = () => [...s3.objects.values()].some((o: any) => o.body.toString().includes("ratios"));
  assert.ok(!kept());
  await assert.rejects(update({ current: "angles" }), /no longer exists/);
  await assert.rejects(mark("angles", "known"), /no longer exists/);
  assert.ok(!kept());
});

test("jumping moves the pathway and tells Claude what is missing", async () => {
  const { current, events, start, begin } = await setup();
  assert.equal(await begin("waves"), undefined, "no pathway, no context");
  await start(trig());
  assert.doesNotMatch((await begin())!, /They chose/);
  assert.match((await begin("waves"))!, /They chose waves on the map[^]*Not shown yet, though it builds on them: circle\./);
  assert.equal((await current()).pathway!.current, "waves");
  assert.equal(events.at(-1).pathway.current, "waves");
  assert.doesNotMatch((await begin("gone"))!, /They chose/);
});

test("a question records its piece, and is ignored where there is no pathway", async () => {
  const { current, start, asked } = await setup();
  assert.equal(await asked({ piece: "ratios" }), undefined);
  assert.equal((await current()).pathway, undefined);
  await start(trig());
  assert.equal(await asked({ piece: "angles" }), "angles");
  assert.equal(await asked({ piece: "nope" }), undefined);
  assert.equal(await asked({}), undefined);
});

test("an answered question in the chat is what lets a piece be shown", async () => {
  const { chats, id, current, events, start, update, asked } = await setup();
  await start(trig());
  const shown = { shown: [{ piece: "ratios", because: "You found the side." }] };
  const ask = async (choice: number) => {
    const piece = await asked({ piece: "ratios" });
    const question = { id: "q_" + ++n, kind: "choice" as const, question: "?", options: ["a", "b"], confidence: true };
    await chats.append(account, id, { role: "assistant", text: "", question, hidden: { correct: 1 }, piece });
    await chats.append(account, id, { role: "user", text: "", answer: { questionId: question.id, choice } });
  };
  await assert.rejects(update(shown), /hasn't answered/);
  await ask(0);
  await assert.rejects(update(shown), /wrong, unsure/);
  await ask(1);
  await asked({ piece: "angles", ...shown });
  assert.deepEqual([events.at(-1).pathway.shown, events.at(-1).pathway.current], [1, "angles"]);
  // Claude sees which piece its earlier questions were about.
  const [asking] = replay((await current()).messages)[0].content as any[];
  assert.equal(asking.input.piece, "ratios");
});

test("the Mermaid source keeps every title inside its label", () => {
  const titles = ['Side "ratios"] --> evil', "1. First", "`md` **b**", "<img src=x onerror=alert(1)>", "a;b%%c#35;", "click p0 href", "正弦 et cosinus é"];
  const source = mermaidSource({ pieces: titles.map((title, i) => ({ ...plain("x" + i, i ? ["x0"] : []), title })) });
  const [first, ...lines] = source.split("\n");
  assert.equal(first, "flowchart TD");
  assert.equal(lines.length, titles.length * 2 - 1);
  for (const line of lines.slice(0, titles.length)) assert.match(line, /^  p\d+\["(?:[\p{L}\p{M}\p{N} ]|#\d+;)*"\]$/u);
  for (const line of lines.slice(titles.length)) assert.match(line, /^  p0 --> p\d+$/);
  assert.ok(lines[titles.length - 1].includes("正弦 et cosinus é"));
  // An id Mermaid would read as syntax never reaches it.
  assert.ok(!mermaidSource({ pieces: [{ ...plain("end"), title: "Stop" }] }).includes("end"));
});

test("tool schemas are strict and the question tools gain only optional fields", async () => {
  const strict = (schema: any, path: string) => {
    if (schema.type === "object") {
      assert.equal(schema.additionalProperties, false, path);
      for (const name of schema.required) assert.ok(schema.properties[name], path + "." + name);
      for (const [name, inner] of Object.entries(schema.properties)) strict(inner, path + "." + name);
    }
    if (schema.type === "array") strict(schema.items, path + "[]");
  };
  const { feature } = createPathways({ chats: {} as any, graph: {} as any });
  for (const tool of feature.tools!) {
    assert.equal(!!tool.strict, tool.name !== "update_pathway", "its many optional fields are over a limit of strict tools");
    strict(tool.inputSchema, tool.name);
    assert.ok(PATHWAY_PROMPT.includes(tool.name));
  }
  for (const tool of teacherTools as any[]) {
    const more = withPathway(tool);
    strict(more.input_schema, tool.name);
    assert.deepEqual(more.input_schema.required, tool.input_schema.required);
    assert.equal(Object.keys(more.input_schema.properties)[0], "message", "message still streams first");
    assert.ok(!tool.input_schema.properties.piece, "the original is untouched");
  }
});
