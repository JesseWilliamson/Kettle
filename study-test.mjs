import assert from "node:assert/strict";
import { cards, defaults, rate, due } from "./study.ts";
const list = cards(
  {
    "a.md": "#leetcode/arrays\nTwo pointers",
    "b.md": "---\ntags: [vocab]\n---\nchào :: hi",
    "c.md": "---\nquestion: One\nanswer: two\n---\n",
    "d.md": "#vocab #leetcode\nOverlap",
    "f.md": "---\nstudy: false\n---\n#leetcode\nHidden",
  },
  defaults,
);
assert.equal(list.length, 5);
assert.equal(list[2].question, "hi");
assert.equal(list[4].rule.style, "Coding");
const r = defaults[0],
  now = new Date(),
  first = rate(undefined, r, 3, now);
assert.equal(due(rate(undefined, r, 1, now), r) - now, 600000);
assert.ok(due(first, { ...r, target: 97 }) < due(first, r));
const second = rate(
  JSON.parse(JSON.stringify(first)),
  r,
  1,
  new Date(first.card.due),
);
assert.equal(second.attempts, 1);
assert.equal(second.hits, 0);
assert.equal(due(second, r) - first.card.due, 600000);
console.log("Study scheduler passed");
assert.equal(
  cards({ "x.md": "hi :: Hello #vocab" }, defaults)[1].question,
  "Hello",
);
assert.equal(
  cards({ "x.md": "---\nQuestion: Capital\nAnswer: Hanoi\n---\n" }, defaults)
    .length,
  1,
);
assert.equal(
  cards(
    { "x.md": "#leetcode\nPractice" },
    defaults.map((r) => ({ ...r, manual: true })),
  ).length,
  0,
);
assert.equal((due(first, { ...r, max: 1 }) - now) / 86400000, 1);
