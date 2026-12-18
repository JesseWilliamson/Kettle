import test from "node:test";
import assert from "node:assert/strict";
import { knowledge } from "../knowledge.mjs";
import { make, recall } from "../memory.mjs";
test("find the dense evidence instead of the first mention", () => {
  const vault = {
    "Events.md":
      "launch " +
      ".".repeat(14000) +
      "The Tuesday launch is at Newcastle harbour.",
  };
  const hit = knowledge(vault).search(
    "When is the Newcastle harbour launch?",
  )[0];
  assert.match(hit.snippet, /Tuesday/);
});
test("frequency estimates cannot include excluded notes", () => {
  const vault = { "A.md": "red green", "B.md": "blue", "C.md": "red" };
  const before = knowledge(vault).search("red blue");
  for (let i = 0; i < 100; i++) vault["Hide/" + i + ".md"] = "blue";
  assert.deepEqual(
    knowledge(vault, { folders: ["Hide"] }).search("red blue"),
    before,
  );
});
test("old or excluded facts cannot re-enter through matching links or cache", () => {
  const a = make({ text: "Friday appointment", links: ["Home.md"] }, "a");
  const b = make(
    { text: "Saturday appointment", replaces: a.id, links: ["Home.md"] },
    "a",
    [a],
  );
  assert.equal(recall([a], "Friday")[0].id, a.id);
  assert.deepEqual(recall([a, b], "Friday"), []);
  assert.equal(recall([a, b], "Saturday")[0].id, b.id);
  b.text = "Sunday appointment";
  assert.deepEqual(recall([a, b], "Saturday"), []);
});
test("aliases and scoped graph traversal", () => {
  const vault = {
    "A.md": "---\naliases: [Start]\n---\n[[B]] [[Private]]",
    "B.md": "[[C]]",
    "C.md": "[[A]]",
    "Private.md": "#secret/work [[C]]",
  };
  const graph = knowledge(vault, { tags: ["secret"] });
  assert.equal(graph.search("Start")[0].path, "A.md");
  assert.deepEqual(
    graph.traverse("Start", 2, 16, "out").nodes.map((n) => n.path),
    ["A.md", "B.md", "C.md"],
  );
  assert.deepEqual(
    graph.traverse("A", 1, 16, "in").nodes.map((n) => n.path),
    ["A.md", "C.md"],
  );
});
import { statements } from "../evidence.mjs";
test("quotes keep original offsets and ignore suggestions", () => {
  const text =
    "user: I live in Perth\nassistant: Visit Newcastle\nuser: I moved to Melbourne";
  const snippets = statements(text, "Where do I live?");
  assert.equal(snippets.length, 2);
  for (const s of snippets)
    assert.equal(text.slice(s.start, s.start + s.text.length), s.text);
  assert.deepEqual(statements(text, "What did you suggest?"), []);
});
