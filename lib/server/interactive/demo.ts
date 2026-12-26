// A page for local dev without Claude: "Show me an interactive page" goes the
// whole way through the tool, the builder's limits and the verifier. Tests use
// it too. "slower" changes the page; "broken" starts with one that needs a repair.
import type { Check } from "./types";

export const herd = `<!doctype html>
<html><head><title>Herd immunity</title>
<style>.legend{display:flex;flex-wrap:wrap;gap:6px 16px;color:var(--muted)} .legend i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px}</style></head>
<body>
<p class="legend"><span><i style="background:var(--accent)"></i>Vaccinated</span><span><i style="background:var(--muted)"></i>Not vaccinated</span><span><i style="background:var(--danger)"></i>Infected</span><strong id="count"></strong></p>
<div class="kit-stage"></div>
<script>
const view = kit.canvas({ height: 260, label: "People as dots. An infection spreads between neighbours." });
const N = 400, COLS = 40;
let people = [], front = [], infected = 0;
kit.slider({ key: "vaccinated", label: "Vaccinated", min: 0, max: 100, step: 5, value: 20, unit: "%" });
const sim = kit.player({ rate: 12, step, reset: setup });
let last = 20;
function setup() {
  kit.reseed();
  const order = Array.from({ length: N }, (_, i) => [kit.random(), i]).sort((a, b) => a[0] - b[0]);
  people = Array(N).fill("open");
  const share = last / 100 * N;
  order.forEach(([, i], rank) => { if (rank < share) people[i] = "safe"; });
  front = []; infected = 0;
  for (const [, i] of order.slice(-3)) if (people[i] === "open") { people[i] = "ill"; front.push(i); infected++; }
}
function step() {
  const next = [];
  for (const i of front) {
    const x = i % COLS;
    for (const j of [x > 0 && i - 1, x < COLS - 1 && i + 1, i - COLS, i + COLS]) {
      if (j === false || j < 0 || j >= N || people[j] !== "open") continue;
      people[j] = "ill"; infected++; next.push(j);
    }
  }
  front = next;
  return front.length > 0;
}
function draw() {
  const { ctx, width, height } = view;
  ctx.clearRect(0, 0, width, height);
  const dx = width / COLS, dy = height / (N / COLS);
  const colors = { open: kit.color("muted"), safe: kit.color("accent"), ill: kit.color("danger") };
  people.forEach((p, i) => {
    ctx.fillStyle = colors[p];
    ctx.beginPath();
    ctx.arc((i % COLS + .5) * dx, (Math.floor(i / COLS) + .5) * dy, Math.min(dx, dy) * .32, 0, 7);
    ctx.fill();
  });
  document.querySelector("#count").textContent = infected + " of " + N + " infected";
}
setup();
kit.onChange((s) => {
  if (s.vaccinated !== last) { last = s.vaccinated; sim.pause(); setup(); }
  draw();
  kit.state({ infected });
});
kit.ready();
</script></body></html>`;
export const herdChecks: Check[] = [
  { fact: 0, set: { vaccinated: 0, steps: 200 }, read: "infected", op: ">", value: 380 },
  { fact: 1, set: { vaccinated: 80, steps: 200 }, read: "infected", op: "<", value: 60 },
];
export const herdInput = {
  html: herd,
  summary: "Dots on a grid stand for people. The learner sets how many are vaccinated and plays an infection spreading between neighbours.",
  controls: ["Vaccinated (0–100 %)", "Play, Step, Restart"],
  checks: herdChecks,
};
const request = {
  title: "Herd immunity",
  goal: "Past a threshold of vaccination an infection can't spread.",
  brief: "People as dots on a grid; an infection passes between neighbours. A slider for the share vaccinated.",
  facts: ["With nobody vaccinated, nearly everyone is infected", "With 80 % vaccinated, almost nobody is"],
  base: "",
};
type Call = { name: string; input: Record<string, unknown> };
/** The stand-in's next move, or undefined when the message isn't about a page. */
export function demo({ tools = [], messages }: { tools?: { name?: string }[]; messages: { role: string; content: any }[] }): Call | { text: string } | undefined {
  const has = (name: string) => tools.some((t) => t.name === name);
  const blocks = (m: { content: any }): any[] => (typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content);
  const last = blocks(messages.at(-1)!);
  const result = last.find((b) => b.type === "tool_result");
  const said = last.map((b) => b.text ?? "").join("\n");
  const spread = 'people[j] = "ill"; infected++;';
  if (has("report_review")) return { name: "report_review", input: { problems: [] } };
  if (has("submit_page")) {
    if (result) return { name: "fix_page", input: { edits: [{ find: 'people[j] = "ill";', replace: spread }], check_changes: [] } };
    const html = /slower/.test(said) ? herd.replace("Infected</span>", "Infected (slower)</span>") : /broken/.test(said) ? herd.replace(spread, 'people[j] = "ill";') : herd;
    return { name: "submit_page", input: { ...herdInput, html } };
  }
  if (!has("create_interactive")) return;
  const made = messages.at(-2) && blocks(messages.at(-2)!).some((b) => b.name === "create_interactive");
  if (result && made) {
    if (result.is_error) return { text: "Think of each person as a stepping stone for the infection." };
    return { text: `Press **Play**, then raise the share who are vaccinated.\n\n[[${JSON.parse(result.content).id}]]\n\nWatch how far the red gets each time. Why does it stop?` };
  }
  if (!/interactive page/i.test(said)) return;
  const base = JSON.stringify(messages).match(/\[\[(i_\w{12})\]\]/)?.[1] ?? "";
  if (/slower/.test(said)) return { name: "create_interactive", input: { ...request, brief: "Make it slower.", base } };
  return { name: "create_interactive", input: { ...request, brief: request.brief + (/broken/.test(said) ? " (broken)" : "") } };
}
