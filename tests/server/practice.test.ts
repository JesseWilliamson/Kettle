// Practice sessions through their routes and the chat's stream, with a scripted
// Claude on in-memory storage.
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { ChatEvent } from "../../lib/schema/chat";
import type { PracticeHome, PracticeSession } from "../../lib/schema/practice";
import { chatResponse } from "../../lib/server/chat-stream";
import { chatToken } from "../../lib/server/chat-token";
import { fakeS3, fakeSign, fakeVectors } from "../../lib/server/fakes";
import { facts } from "../../lib/server/knowledge";
import type { Review } from "../../lib/server/memory";
import { services, useClients } from "../../lib/server/services";
import { png } from "../support/png";
import { notesRequest } from "./lambda";

const account = "ab".repeat(32);
const other = "cd".repeat(32);
const DAY = 24 * 60 * 60 * 1000;
const today = Date.parse("2026-12-20T09:00:00Z");
let calls: any[] = [];
let script: any[] = [];
/** Answers with the next scripted output, its JSON in small pieces as the API streams it. */
const claude = {
  beta: {
    messages: {
      stream(params: any) {
        calls.push(structuredClone(params));
        const listeners: ((event: any) => void)[] = [];
        return {
          on: (event: string, listener: any) => void (event === "streamEvent" && listeners.push(listener)),
          async finalMessage() {
            const step = script.shift();
            if (!step) throw Error("No scripted reply for " + asked());
            const made = typeof step === "function" ? step(asked()) : step;
            if (made instanceof Error) throw made;
            const out = structuredClone(made);
            if (out.next && !out.next.form) Object.assign(out.next, fitting(out.next.about));
            const usage = { input_tokens: 1000, output_tokens: 500 };
            if (typeof out === "string") return { usage, stop_reason: "end_turn", content: [{ type: "text", text: out }] };
            const block = { type: "tool_use", id: "tu_" + calls.length, name: "practice", input: out };
            const tell = (event: any) => listeners.forEach((l) => l(event));
            tell({ type: "content_block_start", content_block: { ...block, input: {} } });
            for (const partial_json of JSON.stringify(out).match(/[\s\S]{1,7}/g)!) tell({ type: "content_block_delta", delta: { type: "input_json_delta", partial_json } });
            return { usage, stop_reason: "tool_use", content: [block] };
          },
        };
      },
    },
  },
};
/** What the model was told last. */
const asked = () => calls.at(-1).messages.at(-1).content.map((b: any) => b.text ?? b.content ?? `[${b.type}]`).join("\n");

/** What the first of the forms open for an idea needs. */
function fitting(ref: string) {
  const text = calls.at(-1).messages[0].content.at(-1).text;
  const form = /Forms open: (\w+)/.exec(text.slice(Math.max(0, text.search(new RegExp(`^${ref} `, "m")))))?.[1];
  return { form, ...(form === "choose" ? { options: ["Right", "Off by one", "Upside down"], correct: 0 } : form === "order" ? { steps: ["One", "Two", "Three"] } : {}) };
}
const open = (more: object = {}) => ({ about: "n1", question: "What holds, and when?", key: "The rule, with its condition.", tests: ["n1"], ...more });
const ask = (next: object | null = open()) => ({ result: "none", pieces: [], feedback: "", ...(next ? { next } : {}) });
const judge = (result: string, next: object | null = open(), more: object = {}) => ({ result, pieces: [{ id: "t1", shown: result === "right" ? "yes" : "no" }], feedback: "Because of the condition.", ...(next ? { next } : {}), ...more });

const post = async <T = any>(path: string, input: object = {}, as = account): Promise<{ status: number; body: T }> => {
  const { statusCode, body } = await notesRequest("/v2/practice" + path, as, input);
  return { status: statusCode, body: JSON.parse(body) };
};
const home = async (place = "touch") => (await post<PracticeHome>("", { place })).body;
async function begin(more: object = {}) {
  const { status, body } = await post<PracticeSession>("/start", { length: 5, place: "touch", ...more });
  expect(status, JSON.stringify(body)).toBe(200);
  return body.id;
}
async function turn(input: object, as = account): Promise<{ status: number; events: ChatEvent[]; session: PracticeSession }> {
  const response = await chatResponse(
    new Request("https://test.invalid/chat", { method: "POST", headers: { authorization: "Bearer " + (await chatToken(as)).token }, body: JSON.stringify({ place: "touch", ...input }) }),
  );
  const events = (await response.text()).trim().split("\n").map((l) => JSON.parse(l) as ChatEvent);
  return { status: response.status, events, session: events.flatMap((e) => (e.type === "practice" && e.session ? [e.session] : [])).at(-1)! };
}
const error = (events: ChatEvent[]) => events.flatMap((e) => (e.type === "error" ? [e.message] : []))[0];
/** Questions that ask how sure they are take it from here; the others ignore it. */
const reply = (id: string, session: PracticeSession, answer: object, more: object = {}) =>
  turn({ practice: id, do: "answer", answer: { questionId: session.items.at(-1)!.question.id, confidence: 70, ...answer }, ...more });

/** Puts pieces in the graph, by name, with how they were answered so many days ago. */
async function known(pieces: Record<string, [daysAgo: number, grade: Review["grade"]][]>, chains: [string[], string][] = [], source = "note:note_AbcdefGhij12") {
  const { graph, memory } = services();
  await graph.merge(account, {
    origin: { source },
    propositions: Object.keys(pieces).map((name) => ({ id: name, name, statement: name + " holds under its condition." })),
    chains: chains.map(([premises, conclusion]) => ({ premises, conclusion })),
  });
  const ids = Object.fromEntries(Object.values((await graph.read(account)).nodes).map((n) => [n.name, n.id]));
  for (const [name, answers] of Object.entries(pieces))
    for (const [daysAgo, grade] of answers)
      await memory.record(account, [{ node: ids[name], review: { chat: "c_Earlier00001", message: `m_${name}${daysAgo}`, at: new Date(today - daysAgo * DAY).toISOString(), grade } }]);
  return ids;
}
const log = async (id: string) => (await services().memory.read(account)).nodes[id]?.reviews ?? [];
const at = (ms: number) => vi.setSystemTime(ms);

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.useFakeTimers({ now: today, toFake: ["Date"] });
  [calls, script] = [[], []];
  for (const [k, v] of Object.entries({ VAULT_BUCKET: "kettle-test-only", VECTOR_BUCKET: "kettle-test-vectors", AI_SECRET: "s".repeat(64), ALLOWED_ACCOUNTS: `${"1".repeat(64)}:${account},${"2".repeat(64)}:${other}` })) vi.stubEnv(k, v);
  useClients({ s3: fakeS3() as any, vectors: fakeVectors() as any, sign: fakeSign("https://storage.test"), ai: claude as any, enqueue: async () => {} });
});

describe("the page", () => {
  test("shows nothing to somebody without a graph", async () => {
    expect(await home()).toEqual({ answers: [], next: [], ready: 0, due: [], pieces: 0, topics: [] });
    expect((await post("/start", { length: 5, place: "touch" })).status).toBe(400);
  });
  test("says what is weakest and why, how much is ready, and which days had answers", async () => {
    await known({ Fresh: [[1, 3]], Faded: [[40, 3]], Missed: [[3, 3], [2, 1]], Never: [] });
    const page = await home();
    expect(page.next.map((n) => [n.name, n.reason.why])).toEqual([["Missed", "missed"], ["Faded", "fading"], ["Never", "new"]]);
    expect(page).toMatchObject({ pieces: 4, ready: 3 });
    expect(page.next[0].chance).toBeLessThan(0.5);
    expect(page.next[2]).not.toHaveProperty("chance");
    // Fresh comes back when it will have faded, days from now.
    expect(page.due).toHaveLength(1);
    expect(page.due[0] * 60_000).toBeGreaterThan(today + 2 * DAY);
    expect(page.answers.map((m) => Math.round((today - m * 60_000) / DAY))).toEqual([40, 3, 2, 1]);
  });
  test("never shows a disputed piece, a statement, or somebody else's graph", async () => {
    const ids = await known({ Wrong: [[9, 3]], Sound: [[9, 3]] });
    vi.spyOn(services().checks, "overview").mockResolvedValue({ disputes: { [ids.Wrong]: [{ note: "n", claim: "c", reason: "It is false." }] }, checks: {} });
    const page = await home();
    expect(page.next.map((n) => n.name)).toEqual(["Sound"]);
    expect(JSON.stringify(page)).not.toContain("holds under");
    expect((await post<PracticeHome>("", { place: "touch" }, other)).body.pieces).toBe(0);
  });
  test("lists what the pieces came from, so that one of them can be practised alone", async () => {
    const { notes, chats } = services();
    const note = (await notes.save(account, { id: "note_AbcdefGhij12", title: "Primes", text: "x", rev: 0 })) as { note: { id: string } };
    const chat = await chats.create(account, "Cells");
    await known({ Euclid: [[9, 3]], Sieve: [[1, 3]] }, [], "note:" + note.note.id);
    await known({ Mitosis: [[9, 3]] }, [], "chat:" + chat.id);
    expect((await home()).topics).toEqual([
      { key: "note:note_AbcdefGhij12", name: "Primes", pieces: 2, ready: 1 },
      { key: "chat:" + chat.id, name: "Cells", pieces: 1, ready: 1 },
    ]);
    const id = await begin({ topic: "chat:" + chat.id });
    script = [ask()];
    expect((await turn({ practice: id, do: "ask" })).session).toMatchObject({ about: "Cells" });
    expect(asked()).toContain("Mitosis holds");
    expect((await post("/start", { length: 5, place: "touch", topic: "chat:c_Nothing00000" })).status).toBe(400);
  });
});

describe("a session", () => {
  test("asks about the weakest piece in the form its strength calls for, and keeps the key to itself", async () => {
    await known({ Weak: [[60, 3], [30, 1]], Strong: [[9, 3]] });
    const id = await begin();
    script = [ask(open({ form: "choose", question: "Which?", options: ["Right", "Off by one", "Upside down"], correct: 0, key: "SECRET" }))];
    const { events, session } = await turn({ practice: id, do: "ask" });
    expect(asked()).toMatch(/n1 Weak: Weak holds under its condition\.\nAsk them to recall it[^\n]*\nForms open: choose, recall\./);
    expect(asked()).not.toContain("Strong");
    const { question } = session.items[0];
    expect(question).toMatchObject({ kind: "choice", confidence: true });
    expect(JSON.stringify(events)).not.toContain("SECRET");
    // Neither the key nor what it is about, whose name could be the answer.
    expect(JSON.stringify(events)).not.toMatch(/"correct"|"hidden"|"key"|Weak/);
    expect(JSON.stringify((await post("/get", { id })).body)).not.toMatch(/SECRET|Weak/);
    // The same request, whoever asks: that is what the cache keeps.
    expect(calls[0].system).toHaveLength(1);
    expect(calls[0].system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(calls[0].tools.map((t: any) => t.name), "not the calculator, for one").toEqual(["practice"]);
  });

  test("judges an answer and writes the next question in one request, and tells it as it comes", async () => {
    const ids = await known({ First: [[40, 3]], Second: [[30, 3]], Third: [[1, 3]] });
    const id = await begin();
    script = [ask(open())];
    const { session } = await turn({ practice: id, do: "ask" });
    script = [judge("right", open({ question: "And the other?" }))];
    const { events, session: after } = await reply(id, session, { text: "It holds because of the condition" });
    expect(calls).toHaveLength(2);
    expect(asked()).toContain("<their_answer>\nIt holds because of the condition\n</their_answer>");
    // Stored first, then the result, the feedback in pieces, and the next question at the end.
    const kinds = events.map((e) => (e.type === "practice" ? (e.session ? "session" : e.outcome) : e.type));
    expect(kinds.filter((k, i) => k !== kinds[i - 1])).toEqual(["session", "right", "text", "session", "done"]);
    expect(events.flatMap((e) => (e.type === "text" ? [e.text] : [])).join("")).toBe("Because of the condition.");
    expect(after.items).toHaveLength(2);
    expect(after.items[0]).toMatchObject({ outcome: "right", feedback: "Because of the condition.", piece: { id: ids.First, name: "First" }, changes: [{ id: ids.First, name: "First" }] });
    const [{ from, to }] = after.items[0].changes!;
    expect(to).toBeGreaterThan(from!);
    expect(after.items[1].question.question).toBe("And the other?");
    expect(await log(ids.First)).toMatchObject([{ grade: 3 }, { chat: id, message: session.items[0].question.id, at: new Date(today).toISOString(), grade: 3, form: "explain", demand: "explain", on: "touch", reasoned: true }]);
    // It counts as practice, once, and is no chat.
    expect((await home()).answers).toHaveLength(4);
    expect(await services().chats.list(account)).toEqual([]);
  });

  test("brings a missed piece back after three others, lighter, and lets what rests on it wait", async () => {
    const ids = await known(Object.fromEntries(["Base", "On top", "C", "D", "E", "F"].map((n, i) => [n, [[60 - i, 3]]])), [[["Base"], "On top"]]);
    const id = await begin({ length: 10 });
    const names: string[] = [];
    const about = (text: string, ref: string) => new RegExp(`^${ref} ([^:]+):`, "m").exec(text)?.[1];
    script = [(text: string) => (names.push(about(text, "n1")!), ask(open()))];
    let { session } = await turn({ practice: id, do: "ask" });
    for (const result of ["wrong", "right", "right", "right", "right"]) {
      script = [
        (text: string) => {
          const ref = result === "wrong" && about(text, "n2") ? "n2" : "n1";
          names.push(about(text, ref)!);
          return judge(result, open({ about: ref, tests: [ref] }));
        },
      ];
      const kind = session.items.at(-1)!.question.kind;
      ({ session } = await reply(id, session, kind === "choice" ? { choice: "unknown" } : { text: "x", confidence: 70 }));
    }
    expect(names[0]).toBe("Base");
    expect(names.slice(1, 4)).not.toContain("On top");
    expect(names[4]).toBe("Base");
    expect(session.items[4]).toMatchObject({ demand: "recall", reason: { why: "again" } });
    expect((await log(ids.Base)).map((r) => [r.grade, r.demand])).toEqual([[3, undefined], [1, "explain"], [1, "recall"]]);
  });

  test("takes “I don't know” for an answer, to any question", async () => {
    const ids = await known({ First: [[40, 3]], Second: [[30, 3]] });
    const id = await begin();
    script = [ask(open())];
    const { session } = await turn({ practice: id, do: "ask" });
    // Whatever the model thinks of it.
    script = [judge("right", null)];
    script[0].next = open();
    const { events, session: after } = await reply(id, session, { choice: "unknown" });
    expect(asked()).toContain("They said that they don't know.");
    expect(events.find((e) => e.type === "practice" && e.outcome)).toEqual({ type: "practice", outcome: "wrong" });
    expect(after.items[0]).toMatchObject({ outcome: "wrong", answer: { choice: "unknown" } });
    expect((await log(ids.First)).at(-1)).toMatchObject({ grade: 1 });
  });

  test("a pick is judged by the app, whatever the model says; a right one for a wrong reason is half right", async () => {
    await known({ First: [[60, 3], [40, 1]], Second: [[50, 3], [40, 1]], Third: [[45, 3], [40, 1]] });
    const id = await begin();
    const pick = (question: string) => open({ form: "choose", question, options: ["Right", "Wrong", "Wronger"], correct: 0 });
    script = [ask(pick("1"))];
    let { session } = await turn({ practice: id, do: "ask" });
    const place = (text: string) => (session.items.at(-1)!.question as { options: string[] }).options.indexOf(text);
    script = [judge("right", pick("2"))];
    ({ session } = await reply(id, session, { choice: place("Wrong"), confidence: 90 }));
    expect(session.items[0]).toMatchObject({ outcome: "wrong" });
    expect((session.items[0].question as { options: string[] }).options[session.items[0].key as number]).toBe("Right");
    script = [judge("half", pick("3"))];
    ({ session } = await reply(id, session, { choice: place("Right"), confidence: 90, thinking: "Because it is the longest" }));
    expect(session.items[1]).toMatchObject({ outcome: "half" });
    script = [judge("half", null)];
    script[0].next = pick("4");
    ({ session } = await reply(id, session, { choice: place("Right"), confidence: 40 }));
    expect(session.items[2]).toMatchObject({ outcome: "right" });
  });

  test("steps are shuffled, and the app compares their order", async () => {
    await known({ Proof: [[1, 3]] });
    const { memory } = services();
    const ids = Object.fromEntries(Object.values((await services().graph.read(account)).nodes).map((n) => [n.name, n.id]));
    await memory.record(account, [{ node: ids.Proof, review: { chat: "c_Practice0001", message: "q_1", at: new Date(today - DAY).toISOString(), grade: 3, form: "spot", demand: "tell", on: "touch" } }]);
    const id = await begin({ node: ids.Proof });
    const right = ["Suppose finitely many", "Multiply them and add one", "A prime divides that", "It isn't on the list"];
    script = [ask(open({ form: "order", steps: right.map((s, i) => `${i + 1}. ${s}`) }))];
    const { session } = await turn({ practice: id, do: "ask" });
    const { question } = session.items[0];
    if (question.kind !== "order") throw Error(question.kind);
    expect(question.steps).not.toEqual(right);
    expect(question.steps.toSorted()).toEqual(right.toSorted());
    expect((await turn({ practice: id, do: "answer", answer: { questionId: question.id, order: [0, 0, 1, 2] } })).status).toBe(400);
    const order = right.map((s) => question.steps.indexOf(s));
    script = [judge("wrong", open())];
    const { session: after } = await reply(id, session, { order });
    expect(after.items[0]).toMatchObject({ outcome: "right", key: order });
  });

  test("a whole problem counts for each piece by what the answer showed of it", async () => {
    const ids = await known({ Goal: [[9, 3]], Used: [[9, 3]], Unused: [[9, 3]] }, [[["Used", "Unused"], "Goal"]]);
    await services().memory.record(account, [{ node: ids.Goal, review: { chat: "c_Practice0001", message: "q_1", at: new Date(today - 8 * DAY).toISOString(), grade: 3, form: "use", demand: "use", on: "keys" } }]);
    const id = await begin({ node: ids.Goal, place: "keys" });
    script = [
      (text: string) => {
        expect(text).toMatch(/Forms open: solve\./);
        const ref = (name: string) => new RegExp(`(k\\d) ${name}:`).exec(text)![1];
        return ask(open({ form: "solve", code: "Python", tests: ["n1", ref("Used"), ref("Unused"), "k9"] }));
      },
    ];
    const { session } = await turn({ practice: id, do: "ask", place: "keys" });
    expect(session.items[0].question).toMatchObject({ kind: "open", code: "python", confidence: false });
    script = [judge("wrong", null, { pieces: [{ id: "t1", shown: "no" }, { id: "t2", shown: "yes" }, { id: "t3", shown: "unclear" }] })];
    script[0].next = open();
    const { session: after } = await reply(id, session, { text: "def f(): pass" }, { place: "keys" });
    const last = async (name: string) => (await log(ids[name])).at(-1);
    expect(await last("Goal")).toMatchObject({ grade: 1, as: "reason", form: "solve", on: "keys" });
    expect(await last("Used")).toMatchObject({ grade: 3, as: "within" });
    expect(await last("Unused")).toMatchObject({ chat: "c_Earlier00001" });
    expect(after.items[0].changes!.map((c) => c.name)).toEqual(["Goal", "Used"]);
  });

  test("a question at fault counts for nothing", async () => {
    const ids = await known({ First: [[40, 3]], Second: [[30, 3]] });
    const id = await begin();
    script = [ask(open())];
    const { session } = await turn({ practice: id, do: "ask" });
    script = [judge("void", open())];
    const { session: after } = await reply(id, session, { text: "Which rule do you mean?" });
    expect(after.items[0]).toMatchObject({ outcome: "void", changes: [] });
    expect(await log(ids.First)).toHaveLength(1);
  });

  test("a second try is judged and counts for nothing", async () => {
    const ids = await known({ First: [[40, 3]], Second: [[30, 3]] });
    const id = await begin();
    script = [ask(open())];
    let { session } = await turn({ practice: id, do: "ask" });
    script = [judge("wrong", open({ about: "n2" }))];
    ({ session } = await reply(id, session, { text: "No idea why" }));
    // The next question is there by now.
    expect(session.items).toHaveLength(2);
    const again = (text: string) => turn({ practice: id, do: "again", answer: { questionId: session.items[0].question.id, text } });
    script = [judge("right", null)];
    const { session: after } = await again("Because of the condition");
    expect(asked()).toContain("This is a second try");
    expect(after.items[0]).toMatchObject({ outcome: "wrong", retry: { outcome: "right", feedback: "Because of the condition." } });
    expect(await log(ids.First)).toHaveLength(2);
    expect((await turn({ practice: id, do: "again", answer: { questionId: "q_other", text: "x" } })).status).toBe(400);
    // It has left that one as it was, and what wasn't judged yet can't be tried again.
    expect(after.items[1]).toEqual(session.items[1]);
    expect((await turn({ practice: id, do: "again", answer: { questionId: session.items[1].question.id, text: "x" } })).status).toBe(400);
    script = [new Error("no connection")];
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await again("Something else")).session.items[0]).toMatchObject({ outcome: "wrong", retry: { answer: { text: "Something else" }, error: expect.any(String) } });
    script = [judge("right", open())];
    expect((await reply(id, session, { text: "x" })).session.items[1]).toMatchObject({ outcome: "right" });
  });

  test("a drawing is an answer, and goes to the model as a picture", async () => {
    await known({ First: [[40, 3]], Second: [[30, 3]] });
    const id = await begin();
    script = [ask(open({ form: "draw" }))];
    const { session } = await turn({ practice: id, do: "ask" });
    expect(session.items[0].question).toMatchObject({ kind: "open", sketch: true });
    script = [judge("right", open())];
    const { session: after } = await reply(id, session, {}, { drawing: { images: [{ data: png(40, 30).toString("base64") }], text: "F = ma" } });
    const drawn = after.items[0].drawing!;
    expect(drawn).toMatchObject({ images: [{ w: 40, h: 30 }], text: "F = ma" });
    expect(calls.at(-1).messages[0].content.map((b: any) => b.type)).toEqual(["text", "image", "text", "text", "text"]);
    expect(await services().drawings.read(account, id, drawn.id, 0)).toBeTruthy();
    expect(await services().drawings.read(other, id, drawn.id, 0)).toBeNull();
  });
  test("a plot can go beside a drawing", async () => {
    await known({ First: [[40, 3]], Second: [[30, 3]] });
    const id = await begin();
    script = [ask(open({ form: "draw" }))];
    const { session } = await turn({ practice: id, do: "ask" });
    script = [judge("right", open())];
    const picture = (w: number) => ({ images: [{ data: png(w, 30).toString("base64") }] });
    const { session: after } = await reply(id, session, {}, { drawing: { ...picture(40), plot: { kind: "plot", ...picture(60), text: "y = x" } } });
    const drawn = after.items[0].drawing!;
    expect(drawn).toMatchObject({ images: [{ w: 40 }], plot: { kind: "plot", images: [{ w: 60 }], text: "y = x" } });
    expect(calls.at(-1).messages[0].content.filter((b: any) => b.type === "image")).toHaveLength(2);
    expect(await services().drawings.read(account, id, drawn.plot!.id, 0)).toBeTruthy();
  });
});

describe("on another device", () => {
  test("a question for a computer makes way for one that fits a phone, once and only before it is answered", async () => {
    await known({ First: [[60, 3], [40, 3], [20, 3], [19, 3]], Second: [[30, 3]] });
    const id = await begin({ place: "keys" });
    script = [ask(open())];
    const { session } = await turn({ practice: id, do: "ask", place: "keys" });
    const instead = session.items[0].question.id;
    script = [ask(open({ question: "Something shorter?" }))];
    const { session: after } = await turn({ practice: id, do: "ask", instead });
    expect(asked()).toContain("They are on a phone.");
    expect(after.items.map((i) => i.question.question)).toEqual(["Something shorter?"]);
    // The same request again changes nothing.
    expect((await turn({ practice: id, do: "ask", instead })).session.items).toEqual(after.items);
    script = [judge("right", null)];
    const { session: judged } = await reply(id, after, { text: "x" });
    script = [ask(open())];
    expect((await turn({ practice: id, do: "ask", instead: after.items[0].question.id })).session.items[0]).toEqual(judged.items[0]);
  });
});

describe("when something goes wrong", () => {
  test("a bad question is written again once, and the result it came with is kept", async () => {
    const ids = await known({ First: [[40, 3]], Second: [[30, 3]] });
    const id = await begin();
    script = [ask(open({ form: "solve" })), ask(open())];
    const { session, events } = await turn({ practice: id, do: "ask" });
    expect(error(events)).toBeUndefined();
    expect(calls).toHaveLength(2);
    expect(asked()).toMatch(/form must be one of: \w+/);
    script = [judge("right", open({ question: "" })), ask(open({ key: "" }))];
    const failed = await reply(id, session, { text: "x" });
    expect(error(failed.events)).toBeTruthy();
    expect(failed.session.items).toHaveLength(1);
    expect(failed.session.items[0]).toMatchObject({ outcome: "right" });
    expect(await log(ids.First)).toHaveLength(2);
    // Asked for once more, it comes.
    script = [ask(open())];
    expect((await turn({ practice: id, do: "ask" })).session.items).toHaveLength(2);
  });

  test("an answer isn't lost when the model fails, and counts once when it is judged later", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const ids = await known({ First: [[40, 3]], Second: [[30, 3]] });
    const id = await begin();
    script = [ask(open())];
    const { session } = await turn({ practice: id, do: "ask" });
    script = [Object.assign(Error("overloaded"), { status: 529 })];
    const failed = await reply(id, session, { text: "Because" });
    expect(error(failed.events)).toBe("Chat is busy. Try again in a minute.");
    expect(failed.session.items[0]).toMatchObject({ answer: { text: "Because" }, error: "Chat is busy. Try again in a minute." });
    expect(failed.session).not.toHaveProperty("busy");
    expect((await turn({ practice: id, do: "answer", answer: { questionId: session.items[0].question.id, text: "Another" } })).status).toBe(400);
    script = [judge("right", open())];
    const judged = await turn({ practice: id, do: "judge" });
    expect(judged.session.items[0]).toMatchObject({ outcome: "right" });
    expect(judged.session.items[0]).not.toHaveProperty("error");
    // A second tab asks the same: nothing is judged or paid for twice.
    const before = calls.length;
    expect((await turn({ practice: id, do: "judge" })).session.items).toHaveLength(2);
    expect((await turn({ practice: id, do: "ask" })).session.items).toHaveLength(2);
    expect(calls).toHaveLength(before);
    expect(await log(ids.First)).toHaveLength(2);
  });

  test("a model that doesn't use its tool is asked once more, then the person is told", async () => {
    await known({ First: [[40, 3]] });
    const id = await begin();
    script = ["Sure, here is a question.", "Here you go!"];
    const { events } = await turn({ practice: id, do: "ask" });
    expect(error(events)).toBe("That didn’t work out. Try again.");
    expect(calls).toHaveLength(2);
  });

  test("only the person's own session, a question that is open, and known choices are accepted", async () => {
    await known({ First: [[40, 3]] });
    const id = await begin();
    expect((await turn({ practice: id, do: "ask" }, other)).status).toBe(400);
    expect((await post("/get", { id }, other)).status).toBe(404);
    for (const bad of [{ do: "skip" }, { do: "ask", place: "desk" }, { do: "ask", model: "gpt-2" }, { do: "answer", answer: { questionId: "q_1", text: "x" } }]) expect((await turn({ practice: id, ...bad })).status, JSON.stringify(bad)).toBe(400);
    expect((await turn({ practice: "../chats/index", do: "ask" })).status).toBe(400);
    expect((await post("/start", { length: 7, place: "touch" })).status).toBe(400);
  });
});

describe("the end", () => {
  async function answered(length = 5) {
    const ids = await known({ First: [[40, 3]], Second: [[30, 3]], Third: [[20, 3]] });
    const id = await begin({ length });
    script = [ask(open())];
    let { session } = await turn({ practice: id, do: "ask" });
    script = [judge("right", open())];
    ({ session } = await reply(id, session, { text: "x" }));
    return { ids, id, session };
  }
  test("comes when nothing else is ready, without paying for another question", async () => {
    let { id, session } = await answered();
    for (const next of [open(), null]) {
      script = [judge("right", next)];
      ({ session } = await reply(id, session, { text: "x" }));
    }
    expect(asked()).toContain("None this time. Leave next out.");
    expect(session).toMatchObject({ done: true, length: 5 });
    expect(session.items).toHaveLength(3);
    // Each comes back on a day of its own accord.
    expect(session.due).toHaveLength(3);
    expect(session.due!.every((m) => m * 60_000 > today + 12 * 60 * 60 * 1000)).toBe(true);
    const page = await home();
    expect(page).toMatchObject({ next: [], ready: 0 });
    expect(page).not.toHaveProperty("open");
    // Going on all the same is their decision.
    const more = await begin();
    script = [ask(open({ form: "use" }))];
    expect((await turn({ practice: more, do: "ask" })).session.items[0].reason.why).toBe("ahead");
  });
  test("may come early: what was answered counts, the open question is dropped", async () => {
    const { ids, id } = await answered();
    expect((await home()).open).toEqual({ id, asked: 1, length: 5 });
    const { body } = await post<PracticeSession>("/finish", { id });
    expect(body).toMatchObject({ done: true, items: [{ outcome: "right" }] });
    expect(body.items).toHaveLength(1);
    expect(await log(ids.First)).toHaveLength(2);
    expect(await home()).not.toHaveProperty("open");
    expect((await reply(id, body, { text: "late" })).status).toBe(400);
  });
  test("comes by itself for a session left alone for a day", async () => {
    const { id } = await answered();
    at(today + 23 * 60 * 60 * 1000);
    expect((await home()).open).toMatchObject({ id });
    at(today + 25 * 60 * 60 * 1000);
    expect(await home()).not.toHaveProperty("open");
    expect((await post<PracticeSession>("/get", { id })).body.done).toBe(true);
  });
});

test("what short questions show is said to rest on them, and doesn't end teaching it", async () => {
  const { graph, memory, knowledge } = services();
  const ids = await known({ Short: [], Whole: [] });
  const practised = (name: string, form: "recall" | "solve") =>
    memory.record(account, [{ node: ids[name], review: { chat: "c_Practice0001", message: "q_" + name, at: new Date(today).toISOString(), grade: 3, form, demand: form, on: "touch" } }]);
  await practised("Short", "recall");
  await practised("Whole", "solve");
  const { nodes } = await graph.read(account);
  const all = await knowledge.read(account);
  expect(facts(nodes[ids.Short], all).recall).toBe("50 %, from short questions only");
  expect(facts(nodes[ids.Whole], all).recall).toBe("99 %, solved in full");
});

test("a deleted piece's answers stay in the record of days", async () => {
  const ids = await known({ First: [[40, 3]], Second: [[30, 3]] });
  await services().memory.forget(account, ids.First);
  expect((await home()).answers).toHaveLength(2);
});
