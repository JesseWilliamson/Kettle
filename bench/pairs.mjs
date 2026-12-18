import fs from "node:fs";
import { createHash } from "node:crypto";
import { features, embed } from "../dense.mjs";
import { termsOf } from "../ranking.mjs";
const raw = fs.readFileSync(process.argv[2]);
if (
  createHash("sha256").update(raw).digest("hex") !==
  "3527663986b8295af4f7fcdff1ba1ff3f72d07d61a20f487cb238a6ef92fd955"
)
  throw Error("Expected SQuAD v1.1 train split");
for (const [i, article] of JSON.parse(raw).data.entries()) {
  const items = article.paragraphs.map((p) => ({
    text: p.context,
    qa: p.qas[0],
  }));
  for (const [j, positive] of items.entries()) {
    const question = positive.qa.question.toLowerCase(),
      query = embed(question),
      terms = termsOf(question);
    const vec = features(terms, query, positive);
    for (let k = 1; k <= Math.min(items.length - 1, 5); k++) {
      const other = items[(j + k) % items.length];
      if (positive.qa.answers.some((a) => other.text.includes(a.text)))
        continue;
      const negative = features(terms, query, other);
      console.log([i, ...vec.map((n, idx) => n - negative[idx])].join(","));
    }
  }
}
