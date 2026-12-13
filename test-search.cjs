const assert = require("node:assert/strict");
const { runSearch } = require("./search.ts");
const work = "Daily notes/2026-11-09.md",
  ideas = "Ideas.md",
  img = "Daily notes/Cloud.jpg";
const vault = {
  [work]: [
    "---",
    "status: Draft",
    "duration: 12",
    "tags: [plans, long/term]",
    "aliases:",
    "---",
    "## Methods",
    "Mix flour",
    "#work/weekly",
    "- [ ] Call team",
    "  before noon",
    "- [x] Email client",
    "## Notes",
    "Łódź Straße café",
    'A quote about "stars"',
    "```",
    "#fake",
    "```",
    "`#inline`",
  ].join("\n"),
  [ideas]: [
    "---",
    "status: Published",
    "duration: 3",
    "aliases: []",
    "---",
    "mix",
    "flour",
    "#myjob/work",
    "",
    "### B",
    "email team",
  ].join("\n"),
  [img]: "",
};
let count = 0;
function test(q, wanted, cs = false) {
  const r = runSearch(vault, q, cs);
  assert.equal(r.error, undefined, q);
  assert.deepEqual(
    r.matches.map((m) => m.path),
    wanted,
    q,
  );
  count++;
}
test("mix flour", [work, ideas]);
test('"mix flour"', [work]);
test('"about \\"stars\\""', [work]);
test("line:(mix flour)", [work]);
test("block:(mix flour)", [work, ideas]);
test("section:(flour email)", [work]);
test("task:(call OR email)", [work]);
test('task-todo:"before noon"', [work]);
test("task-done:email", [work]);
test("task-done:call", []);
test("tag:#work", [work]);
test("tag:#fake OR tag:#inline", []);
test("tag:#plans", [work]);
test("tag:#term", []);
test('path:"Daily notes/"', [work, img]);
test("file:.jpg", [img]);
test("content:2026", []);
test("file:/\\d{4}-\\d{2}-\\d{2}/", [work]);
test("/MIX/i", [work, ideas], true);
test("[aliases]", [work, ideas]);
test("[aliases:null]", [work]);
test("[duration:>5]", [work]);
test("[duration:<=3]", [ideas]);
test("[status:Draft OR Published]", [work, ideas]);
test("[(duration OR status):/draft/]", [work]);
test("lodz strasse cafe", [work]);
test("match-case:mix", [ideas]);
test("ignore-case:Mix", [work, ideas], true);
test("mix -(email team) OR file:.jpg", [img]);
test("draft team OR published -duration", [work]);
test("mix -file:Ideas", [work]);
assert.deepEqual(runSearch(vault, "path:Daily task-done:email").matches, [
  { path: work, line: 12, snippet: "- [x] Email client" },
]);
for (const bad of [
  "[",
  "(",
  "/(/",
  "path:",
  "file:()",
  "x OR",
  '"incomplete',
  "/a(?=b)/",
  "(".repeat(100) + "x" + ")".repeat(100),
])
  assert.ok(runSearch(vault, bad).error, bad);
assert.deepEqual(
  runSearch({ "Long.md": "a".repeat(50000) + "!" }, "/(a+)+$/").matches,
  [],
);
console.log(
  "PASS " +
    count +
    " search queries, navigation location, invalid inputs and pathological regex",
);
