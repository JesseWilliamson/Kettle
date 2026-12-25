// Pages as a builder might write them, good and bad.
export const page = (script, body = '<h2>Test</h2><svg viewBox="0 0 300 100"><rect x="10" y="10" width="200" height="60" fill="var(--accent)"/></svg>', head = "") =>
  `<!doctype html><html><head><title>Test</title>${head}</head><body>${body}<script>${script}</script></body></html>`;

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
export const herdChecks = [
  { fact: 0, set: { vaccinated: 0, steps: 200 }, read: "infected", op: ">", value: 380 },
  { fact: 1, set: { vaccinated: 80, steps: 200 }, read: "infected", op: "<", value: 60 },
];
export const herdInput = {
  html: herd,
  summary: "Dots on a grid stand for people. The learner sets how many are vaccinated and plays an infection spreading between neighbours.",
  controls: ["Vaccinated (0–100 %)", "Play, Step, Restart"],
  checks: herdChecks,
};
