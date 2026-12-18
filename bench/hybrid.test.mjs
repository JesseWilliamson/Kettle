import { test } from "node:test";
import assert from "node:assert/strict";
import { knowledge } from "../knowledge.mjs";
import { recall, make } from "../memory.mjs";
import { timeQuery } from "../relevance.mjs";
const mem = (text, date, kind = "fact") => ({
  ...make({ text, kind }, "Tester"),
  created: date + "T12:00:00.000Z",
});
test("semantic matching without lexical overlap; denied sources never contribute", () => {
  const idx = knowledge(
    { "Travel.md": "I bought a bicycle.", "Hide/Transport.md": "bike" },
    { folders: ["Hide"] },
  );
  assert.deepEqual(
    idx.search("bike").map((h) => [h.path, h.match]),
    [["Travel.md", "semantic"]],
  );
  assert.equal(
    recall([mem("My physician is available", "2024-02-01")], "doctor").length,
    1,
  );
  assert.equal(
    knowledge({ "A.md": "A large surgeon team" }).search("physician")[0].match,
    "semantic",
  );
});
test("unique aliases expand queries and graph edges, collisions remain unresolved", () => {
  const docs = {
    "Alex Morgan.md": "---\naliases: [Lex]\n---\nProfile",
    "Plan.md": "Alex Morgan will present.",
    "Event.md": "[[Lex]]",
  };
  const k = knowledge(docs);
  assert(
    k
      .search("Where is Lex speaking?")
      .some((x) => x.path === "Plan.md" && x.match === "entity"),
  );
  assert.equal(k.traverse("Lex", 1, 8, "in").nodes[1].path, "Event.md");
  const ambiguous = knowledge({
    ...docs,
    "Alex Lee.md": "---\naliases: [Lex]\n---",
  });
  assert.throws(() => ambiguous.read("Lex"), /ambiguous/);
  assert(!ambiguous.search("Lex").some((x) => x.path === "Plan.md"));
});
test("timeline, date bounds and preference reranking", () => {
  const idx = knowledge({
    "Zulu.md": "2024-02-29\nHarbour booking",
    "Alpha.md": "2024-03-01\nHarbour booking",
  });
  assert.deepEqual(
    idx.search("timeline harbour").map((h) => h.path),
    ["Zulu.md", "Alpha.md"],
  );
  assert.equal(idx.search("harbour before 2024-03-01").length, 1);
  assert.equal(idx.search("harbour latest")[0].path, "Alpha.md");
  const rows = [
    mem("soup", "2024-02-29", "preference"),
    mem("soup", "2024-03-01"),
  ];
  assert.equal(recall(rows, "recommend soup")[0].kind, "preference");
  assert.equal(recall(rows, "soup after 2024-02-29").length, 1);
  assert.equal(recall(rows, "as of 2024-02-29").length, 1);
  assert.equal(
    timeQuery("last month", new Date("2024-03-01")).until,
    "2024-02-29",
  );
  assert.equal(
    timeQuery("last week", new Date("2026-01-01")).since,
    "2025-12-22",
  );
});
