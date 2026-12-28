// Review through its routes and the chat's stream, with a scripted Claude on
// in-memory storage.
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Chat, ChatEvent } from "../../lib/schema/chat";
import type { Review } from "../../lib/schema/review";
import { chatResponse } from "../../lib/server/chat-stream";
import { chatToken } from "../../lib/server/chat-token";
import { fakeS3, fakeSign, fakeVectors } from "../../lib/server/fakes";
import type { Review as Logged } from "../../lib/server/memory";
import { pathwayOf, tells } from "../../lib/server/review";
import { services, useClients } from "../../lib/server/services";
import { notesRequest } from "./lambda";

const account = "ab".repeat(32);
const DAY = 24 * 60 * 60 * 1000;
const morning = Date.parse("2026-12-20T00:00:00Z");
const noon = morning + DAY / 2;
let calls: any[] = [];
let script: any[] = [];
const claude = {
  beta: {
    messages: {
      stream(params: any) {
        calls.push(structuredClone(params));
        return {
          on: () => {},
          async finalMessage() {
            const step = script.shift();
            const usage = { input_tokens: 1000, output_tokens: 500 };
            if (typeof step === "string") return { usage, stop_reason: "end_turn", content: [{ type: "text", text: step }] };
            return { usage, stop_reason: "tool_use", content: [{ type: "tool_use", id: "tu_" + calls.length, ...step }] };
          },
        };
      },
    },
  },
};
/** What the model was told last. */
const told = () => calls.at(-1).messages.at(-1).content.map((b: any) => b.text ?? b.content ?? `[${b.type}]`).join("\n");
const ask = (input: object) => ({ name: "ask_multiple_choice", input: { message: "", question: "Which holds?", options: ["This", "That"], correct: 0, explanation: "So it is.", confidence: false, ...input } });

let day = "2026-12-20";
let since = morning;
const post = async <T = any>(path: string, input: object = {}): Promise<{ status: number; body: T }> => {
  const { statusCode, body } = await notesRequest("/v2/" + path, account, { day, since, ...input });
  return { status: statusCode, body: JSON.parse(body) };
};
const today = async () => (await post<Review>("review")).body;
const start = async (input: object = {}) => {
  const { status, body } = await post<{ chat: Chat }>("review/start", input);
  expect(status, JSON.stringify(body)).toBe(200);
  return body.chat;
};
async function turn(input: object) {
  const response = await chatResponse(new Request("https://test.invalid/chat", { method: "POST", headers: { authorization: "Bearer " + (await chatToken(account)).token }, body: JSON.stringify(input) }));
  return (await response.text()).trim().split("\n").map((l) => JSON.parse(l) as ChatEvent);
}
const error = (events: ChatEvent[]) => events.flatMap((e) => (e.type === "error" ? [e.message] : []))[0];

/** Puts propositions in the graph, by name, with how they were answered so many days ago. */
async function known(pieces: Record<string, [daysAgo: number, grade: Logged["grade"]][]>, chains: [string[], string][] = [], source = "note:note_AbcdefGhij12") {
  const { graph, memory } = services();
  await graph.merge(account, {
    origin: { source },
    propositions: Object.keys(pieces).map((name) => ({ id: name, name, statement: `The secret of ${name} is a condition nobody may see early.` })),
    chains: chains.map(([premises, conclusion]) => ({ premises, conclusion })),
  });
  const ids = Object.fromEntries(Object.values((await graph.read(account)).nodes).map((n) => [n.name, n.id]));
  for (const [name, answers] of Object.entries(pieces)) for (const [daysAgo, grade] of answers) await answered(ids[name], grade, noon - daysAgo * DAY);
  return ids;
}
const answered = (node: string, grade: Logged["grade"] = 3, at = Date.now(), message = `m_${node}${at}`) =>
  services().memory.record(account, [{ node, review: { chat: "c_Earlier00001", message, at: new Date(at).toISOString(), grade } }]);

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.useFakeTimers({ now: noon, toFake: ["Date"] });
  [calls, script, day, since] = [[], [], "2026-12-20", morning];
  for (const [k, v] of Object.entries({ VAULT_BUCKET: "kettle-test-only", VECTOR_BUCKET: "kettle-test-vectors", AI_SECRET: "s".repeat(64), ALLOWED_ACCOUNTS: `${"1".repeat(64)}:${account}` })) vi.stubEnv(k, v);
  useClients({ s3: fakeS3() as any, vectors: fakeVectors() as any, sign: fakeSign("https://storage.test"), ai: claude as any, enqueue: async () => {} });
});

describe("today's ring", () => {
  test("is empty without a graph, and there is nothing to start", async () => {
    expect(await today()).toEqual({ day, goal: 0, done: 0, closed: [], row: 0, answers: [] });
    expect((await post("review/start")).status).toBe(400);
    expect((await post("review", { since: morning - 2 * DAY })).status).toBe(400);
  });
  test("fills with every due proposition that is answered, in any chat, and closes", async () => {
    const ids = await known({ Faded: [[40, 3]], Missed: [[3, 1]], Fresh: [[1, 3]] });
    expect(await today()).toMatchObject({ goal: 2, done: 0, closed: [], row: 0 });
    await answered(ids.Fresh);
    expect((await today()).done, "it wasn't due").toBe(0);
    await answered(ids.Faded, 1, noon, "said:m_1");
    expect((await today()).done, "it only came up").toBe(0);
    await answered(ids.Faded, 1);
    expect((await today()).done, "a miss is an answer too").toBe(1);
    await answered(ids.Missed);
    const { answers, ...closed } = await today();
    expect(closed).toEqual({ day, goal: 2, done: 2, closed: [day], row: 1 });
    expect(answers).toHaveLength(6);
    // It goes along with the graph.
    expect((await post("graph")).body.review).toMatchObject(closed);
  });
  test("keeps the day's goal while they work, except that nothing can become something", async () => {
    expect((await today()).goal).toBe(0);
    const ids = await known({ Faded: [[40, 3]] });
    expect((await today()).goal).toBe(1);
    await known({ Later: [[40, 3]] });
    expect((await today()).goal).toBe(1);
    // What is deleted or disputed can't be answered any more.
    vi.spyOn(services().checks, "overview").mockResolvedValue({ disputes: { [ids.Faded]: [{ note: "n", claim: "c", reason: "It is false." }] }, checks: {} });
    expect(await today()).toMatchObject({ goal: 1, done: 0 });
  });
  test("counts days in a row, over days on which nothing was due", async () => {
    /** Looks at the ring, answers what was put in the graph, and looks again. */
    const spend = async (name?: string, answer = !!name) => {
      const ids = name ? await known({ [name]: [] }) : {};
      await today();
      if (answer) await answered(ids[name!], 4);
      return (await today()).row;
    };
    const tomorrow = () => {
      vi.setSystemTime(Date.now() + DAY);
      since += DAY;
      day = new Date(since).toISOString().slice(0, 10);
    };
    expect(await spend("One")).toBe(1);
    tomorrow();
    expect(await spend("Two")).toBe(2);
    tomorrow();
    expect(await spend(), "nothing due").toBe(2);
    tomorrow();
    expect(await spend("Three", false), "today isn't over").toBe(2);
    tomorrow();
    expect(await spend(), "one was left out").toBe(0);
  });
});

describe("a review chat", () => {
  /** Its plan, which only the server and the teacher have. */
  const planOf = async (id: string) => (await services().chats.get(account, id))!;
  test("has a plan made of what is due, which gives nothing away, and is in the list", async () => {
    const ids = await known({ Euclid: [[40, 3]], Sieve: [[30, 3]], Lemma: [[20, 1]] }, [[["Lemma"], "Euclid"]]);
    const chat = await start();
    expect(chat).toMatchObject({ title: "Lemma, Euclid and Sieve", messages: [] });
    expect(chat, "it looks like any chat").not.toHaveProperty("pathway");
    expect(await planOf(chat.id)).toMatchObject({ pathway: { topic: "Lemma, Euclid and Sieve", current: "lemma-euclid-and-sieve", pieces: [{ title: "Lemma, Euclid and Sieve", goal: "Recall, explain and use Lemma, Euclid and Sieve." }] } });
    expect(JSON.stringify(chat)).not.toMatch(/secret|review/);
    expect(JSON.stringify((await post("chats/get", { id: chat.id })).body)).not.toMatch(/secret|"about"/);
    expect((await post("chats")).body.chats[0]).toMatchObject({ id: chat.id });
    expect((await post("chats")).body.chats[0]).not.toHaveProperty("pathway");

    // The teacher opens it, and knows what it is about.
    script = [ask({ tests: [ids.Lemma], piece: "lemma-euclid-and-sieve" }), "Not quite: this holds."];
    const events = await turn({ chatId: chat.id, text: "", opens: true });
    expect(error(events)).toBeUndefined();
    expect(told()).toMatch(/They pressed Review[\s\S]*Their pathway as it is now[\s\S]*You open the lesson/);
    expect(told()).toContain(`- ${ids.Lemma} Lemma: The secret of Lemma is a condition nobody may see early. (from their notes; recall: `);
    expect(told()).toMatch(/last tested 2026-11-30, and got it wrong; here because .*missed last time/);
    const system = calls[0].system[0].text;
    const question = events.find((e) => e.type === "question")!.question;
    const stored = (await post("chats/get", { id: chat.id })).body;
    expect(stored.messages[0]).toMatchObject({ role: "user", text: "", opens: true });
    expect(events.map((e) => e.type)).not.toContain("pathway");
    expect(JSON.stringify(stored)).not.toMatch(/secret|pathway|"piece"|"map"/);

    // A wrong choice counts at once. The briefing isn't said twice.
    await turn({ chatId: chat.id, answer: { questionId: question.id, choice: 1 } });
    expect(told()).toMatch(/This chat is a review\. Ask before you explain/);
    expect(told()).not.toContain("secret");
    expect(JSON.stringify(calls.at(-1).messages)).toContain("The secret of Lemma");
    expect(calls.at(-1).system[0].text, "the same as in every chat, so that it stays cached").toBe(system);
    expect(await today()).toMatchObject({ goal: 3, done: 1 });
  });
  test("is gone on with today until its plan is done, and is about what is left then", async () => {
    const ids = await known({ Euclid: [[40, 3]], Sieve: [[30, 3]] });
    const chat = await start();
    expect((await start()).id).toBe(chat.id);
    expect((await start({ node: ids.Sieve })).title, "one alone").toBe("Sieve");
    expect((await start()).id).toBe(chat.id);
    await answered(ids.Euclid);
    for (const { id } of (await planOf(chat.id)).pathway!.pieces) await services().pathways.mark(account, chat.id, id, "known");
    const second = await start();
    expect(second).toMatchObject({ title: "Sieve", messages: [] });
    // Tomorrow is another day.
    vi.setSystemTime(noon + DAY);
    [day, since] = ["2026-12-21", morning + DAY];
    expect((await start()).id).not.toBe(second.id);
  });
  test("can be had when nothing is due", async () => {
    await known({ Fresh: [[1, 3]] });
    expect((await today()).goal).toBe(0);
    expect((await start()).title).toBe("Fresh");
  });
  test("one alone can still be changed by the teacher, and only a review can be opened", async () => {
    await known({ Fresh: [[1, 3]] });
    const chat = await start();
    script = [{ name: "update_pathway", input: { change: [{ id: "fresh", title: "Fresh ideas" }] } }, "Done."];
    const events = await turn({ chatId: chat.id, text: "Call it something else" });
    expect((await planOf(chat.id)).pathway!.pieces[0].title).toBe("Fresh ideas");
    expect(events.map((e) => e.type), "nobody hears of the plan").toEqual(expect.not.arrayContaining(["pathway", "tool"]));
    expect(JSON.stringify((await post("chats/get", { id: chat.id })).body)).not.toMatch(/pathway/);
    expect(error(await turn({ text: "", opens: true }))).toMatch(/Write a message first/);
    expect((await post("review/start", { node: "n_000000000000" })).status).toBe(400);
  });
});

describe("a plan's titles", () => {
  test("don't state the answer", () => {
    expect(tells("Infinitely many primes", "There are infinitely many primes.")).toBe(true);
    expect(tells("Water boils at 100 °C", "At sea level water boils at 100 °C.")).toBe(true);
    expect(tells("Product plus one", "Dividing the product of a list of primes, plus one, by any of them leaves 1.")).toBe(false);
    expect(tells("Chain rule", "The derivative of $f(g(x))$ is $f'(g(x)) g'(x)$.")).toBe(false);
  });
  test("say where it came from instead, and are never the same twice", () => {
    const node = (name: string, statement = "Something else entirely holds here.") => ({ name, statement, provenance: [{ source: "note:a" }] });
    const nodes = { a: node("Infinitely many primes", "There are infinitely many primes."), b: node("Infinite primes exist", "Infinite primes exist."), c: node("Sieve"), d: node("数") } as any;
    const step = (id: string, needs: number[] = []) => ({ of: [{ id, why: "fading" as const }], needs });
    const { topic, pieces } = pathwayOf([step("a"), step("b", [0]), step("c"), step("d")], nodes, new Map([["note:a", "Number theory"]]));
    expect(topic).toBe("Number theory");
    expect(pieces).toEqual([
      { id: "number-theory", title: "Number theory", goal: "Recall, explain and use one idea from “Number theory”.", needs: [] },
      { id: "number-theory-2", title: "Number theory (2)", goal: "Recall, explain and use one idea from “Number theory”.", needs: ["number-theory"] },
      { id: "sieve", title: "Sieve", goal: "Recall, explain and use Sieve.", needs: [] },
      { id: "part-4", title: "数", goal: "Recall, explain and use 数.", needs: [] },
    ]);
  });
});
