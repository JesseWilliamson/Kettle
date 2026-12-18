import { vaultReader } from "../ui/noteContext";
import { research } from "../ui/research";
import fs from "node:fs";
import { join } from "node:path";
const [id, reply] = process.argv.slice(2);
if (!/^([0-9]|1[01])$/.test(id)) throw Error("Invalid case");
const file = (key: string) => join(__dirname, key + id + ".json");
const { q, date, vault } = JSON.parse(fs.readFileSync(file("case"), "utf8"));
const history: string[] = fs.existsSync(file("turns"))
  ? JSON.parse(fs.readFileSync(file("turns"), "utf8"))
  : [];
const reader = vaultReader(
  vault,
  () => true,
  q,
  [],
  "",
  () => {},
  new Date(date),
);
const review = research({
  reader,
  memories: [],
  attachments: new Map(),
  trace: () => {},
});
let answer;
for (const text of history) answer = review.step(text);
if (reply) {
  if (answer) throw Error("Already complete");
  answer = review.step(reply);
  history.push(reply);
  fs.writeFileSync(file("turns"), JSON.stringify(history));
}
if (answer) {
  fs.writeFileSync(
    file("done"),
    JSON.stringify({
      answer,
      citations: review.citations,
      calls: history.length,
    }),
  );
  console.log(answer);
} else
  console.log(
    JSON.stringify({
      question: q,
      date,
      sourceCheck: review.state,
      returned: reader.context.results.at(-1),
    }),
  );
