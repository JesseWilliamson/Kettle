// @ts-nocheck: these pass wrong input on purpose.
// The feature in the chat's own loop, on scripted replies.
import { describe, test } from "vitest";
import assert from "node:assert/strict";
import { mast } from "@/lib/diagram/examples";
import { mermaids, sketches } from "@/lib/sketch/examples";
import { createAi, SYSTEM } from "./ai";
import { createChats } from "./chats";
import { createDiagrams } from "./diagrams";
import { fakeS3 } from "./fakes";
import { say, scripted, use } from "./interactive/scripted";
import { publicChat } from "./public";
import { createSketches } from "./sketches";
import { createUsage, limitsFromEnv } from "./usage";

const ACCOUNT = "a".repeat(64);
function setup(reply) {
  const s3 = fakeS3();
  const chats = createChats({ s3, bucket: "test" });
  const client = scripted(reply);
  const usage = createUsage({ s3, bucket: "test", limits: limitsFromEnv({}) });
  const ai = createAi({ client, model: "claude-opus-5-6", chats, graph: { read: async () => ({ nodes: {} }) }, features: [createDiagrams({ chats }).feature, createSketches({ chats }).feature], usage, system: SYSTEM, turnUsd: 1 });
  const turn = async (input) => {
    const events = [];
    await ai.run(ACCOUNT, input, (e) => events.push(e));
    return events;
  };
  return { chats, client, turn };
}
const result = (params) => params.messages.at(-1).content.find?.((b) => b.type === "tool_result");
/** Calls these in turn, and then places the last. */
const teacher = (...calls) => {
  let n = 0;
  return (params) => {
    if (n < calls.length) return [use(...(typeof calls[n] === "function" ? calls[n++](params) : calls[n++]))];
    const r = result(params);
    return [say(r && !r.is_error ? JSON.parse(r.content).place ?? "Done." : "In words, then.")];
  };
};
const refs = (events) => events.filter((e) => e.type === "sketch" && e.ref).map((e) => e.ref);

describe("drawing", () => {
  for (const [tool, input] of [["draw_sketch", sketches.triangle], ["draw_mermaid", mermaids.lanes]])
    test(`${tool}: told of at once, sent, stored and placed`, async () => {
      const { chats, turn } = setup(teacher([tool, input]));
      const events = await turn({ text: "A ladder" });
      assert.equal(events.filter((e) => e.type === "sketch").length, 2);
      assert.equal(events.find((e) => e.type === "sketch").ref, undefined);
      const [ref] = refs(events);
      assert.match(ref.id, /^s_[0-9A-Za-z]{12}$/);
      assert.equal(ref.alt, input.alt);
      const chat = await chats.get(ACCOUNT, events.find((e) => e.type === "chat").id);
      assert.equal(chat.messages[1].text, `[[${ref.id}]]`);
      const [stored] = chat.messages[1].sketches;
      assert.equal(stored.source, input.sketch ?? input.mermaid);
      // What the teacher wrote may give an answer away, so it stays.
      assert.deepEqual(publicChat(chat).messages[1].sketches, [ref]);
      assert.equal("source" in ref, false);
    });
  test("a wrong one is explained with its line and never sent", async () => {
    const { client, turn } = setup(teacher(["draw_sketch", { alt: "A line", sketch: "line A B" }], ["draw_mermaid", { alt: "", mermaid: "flowchart TD\nA[x" }], ["draw_mermaid", { alt: "Steps", mermaid: "flowchart TD\nA[x" }], ["draw_sketch", sketches.triangle]));
    const events = await turn({ text: "A ladder" });
    assert.equal(refs(events).length, 1);
    assert.match(result(client.calls[1]).content, /line 1/);
    assert.match(result(client.calls[2]).content, /alt is missing/);
    assert.match(result(client.calls[3]).content, /line 2/);
    assert.equal(result(client.calls[3]).is_error, true);
  });
  test("maths in what is read out becomes words, and LaTeX that is wrong goes back", async () => {
    const { client, turn } = setup(teacher(["draw_sketch", { alt: "x", sketch: "dot (0, 0)\ndot (1, 0): $\\foo$" }], ["draw_sketch", { alt: "A side of $\\frac{1}{2}$, for $5", sketch: "line (0, 0) (1, 0): $\\frac{1}{2}$" }]));
    const [ref] = refs(await turn({ text: "Draw" }));
    assert.match(result(client.calls[1]).content, /line 2.*foo/i);
    assert.doesNotMatch(ref.alt, /\\|\$1|frac/);
    assert.match(ref.alt, /^A side of .+, for \$5$/);
    assert.equal(ref.wide.marks.filter((m) => m.type === "maths").length, 1);
  });
  test("one that is too wide for a phone is sent back once, and then shown", async () => {
    const lanes = "swimlane LR\n" + ["A", "B", "C", "D"].map((l) => `subgraph Lane ${l}\n${l}1[Something long to do]\n${l}2[Another thing to do]\nend`).join("\n") + "\nA1-->A2-->B1-->B2-->C1-->C2-->D1-->D2";
    const call = ["draw_mermaid", { alt: "Four lanes", mermaid: lanes }];
    const { client, turn } = setup(teacher(call, call));
    const events = await turn({ text: "Who does what?" });
    assert.match(result(client.calls[1]).content, /too wide for a phone/);
    assert.equal(refs(events).length, 1);
  });
  test("it can be read and changed later, and the earlier reply keeps its own", async () => {
    let id;
    const { chats, client, turn } = setup((params) => next(params));
    let next = teacher(["draw_sketch", sketches.triangle]);
    const events = await turn({ text: "A ladder" });
    id = refs(events)[0].id;
    const chatId = events.find((e) => e.type === "chat").id;
    next = teacher(["read_diagram", { id }], (params) => ["draw_sketch", { alt: "Again", sketch: JSON.parse(result(params).content).source + "\ndot (0, 12)", base: id }]);
    const [ref] = refs(await turn({ chatId, text: "A dot at the top" }));
    assert.deepEqual([ref.id, ref.version], [id, 2]);
    const chat = await chats.get(ACCOUNT, chatId);
    assert.deepEqual(chat.messages.filter((m) => m.sketches).map((m) => m.sketches[0].version), [1, 2]);
    assert.match(chat.messages.at(-1).sketches[0].source, /13 m/);
  });
  test("it gives up after a few tries, and holds to three in a reply", async () => {
    const wrong = ["draw_sketch", { alt: "x", sketch: "line A B" }];
    const tired = setup(teacher(...Array(6).fill(wrong)));
    await tired.turn({ text: "x" });
    assert.match(result(tired.client.calls[6]).content, /enough tries/);
    const many = setup(teacher(...Array(4).fill(["draw_sketch", sketches.triangle])));
    assert.equal(refs(await many.turn({ text: "x" })).length, 3);
    const unknown = setup(teacher(["draw_sketch", { ...sketches.triangle, base: "s_000000000000" }]));
    assert.equal(refs(await unknown.turn({ text: "x" })).length, 0);
  });
  test("a diagram is still a diagram", async () => {
    const { turn } = setup(teacher(["draw_diagram", mast]));
    const events = await turn({ text: "x" });
    assert.equal(events.filter((e) => e.type === "diagram" && e.ref).length, 1);
    assert.equal(refs(events).length, 0);
  });
});
