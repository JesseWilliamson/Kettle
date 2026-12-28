import { mkdirSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { changePathway, createPathway, markPiece, publicPathway } from "../../lib/server/pathways";
import { drawSketch } from "../../lib/sketch/check";
import { account as owner, iso, seed, server } from "../support/account";
import { test } from "../support/app";
import { review } from "../support/review";

const now = Date.parse("2026-12-28T10:00:00+11:00");
server.now = () => now;
const out = process.env.PICTURES ?? join(import.meta.dirname, "../../components/home/pictures");

const piece = (id: string, title: string, goal: string, needs: string[] = []) => ({ id, title, goal, needs, propositions: [] as string[], known: "" });
function pathway() {
  let p = createPathway({
    topic: "Why gradient descent converges",
    pieces: [
      piece("mvt", "Mean value theorem", "Use it to compare a function with its derivative."),
      piece("ftc", "Integrating a derivative", "Say what the fundamental theorem needs of the derivative.", ["mvt"]),
      piece("smooth", "Lipschitz gradients", "Say what L measures, and find it for a quadratic."),
      piece("descent", "The descent lemma", "Prove the quadratic upper bound.", ["ftc", "smooth"]),
      piece("convex", "Convex functions", "Show that they lie above their tangents.", ["mvt"]),
      piece("step", "Choosing the step", "Find how much one step gains.", ["descent"]),
      piece("sum", "Adding up the steps", "Derive the rate 1/k.", ["step", "convex"]),
    ],
    first: "mvt",
  });
  p = changePathway(p, { shown: [{ piece: "mvt", because: "You got “constant” from a zero derivative, and named the theorem." }], current: "descent" }, { answers: [{ question: "m_gd000002", piece: "mvt", counts: true }] }).pathway;
  return markPiece(markPiece(p, "ftc", "known"), "smooth", "known");
}
const asked = { id: "q_Descent00001", kind: "open", question: "$f$ is differentiable on an interval and $f' = 0$ there. What can you say about $f$, and why?", confidence: false };
const question = {
  id: "q_Descent00002",
  kind: "choice",
  question: "Take $y = x - \\eta\\,\\nabla f(x)$ with $\\nabla f(x) \\neq 0$. For which $\\eta > 0$ does the lemma promise that $f(y) < f(x)$?",
  options: ["For all of them", "For $\\eta \\le 1/L$ and no others", "For $\\eta < 2/L$"],
  confidence: true,
};
const lesson = `Yes, and the mean value theorem is the reason. We will need it once more.

Now let $\\nabla f$ be $L$-Lipschitz. The change in $f$ from $x$ to $y$ is an integral along the segment between them:

$$f(y)-f(x)=\\int_0^1\\nabla f\\big(x+t(y-x)\\big)\\cdot(y-x)\\,dt.$$

Put $\\nabla f(x)$ in place of the gradient along the way. By Cauchy–Schwarz that is wrong by at most $\\mathord{Lt\\,\\|y-x\\|^2}$ at each $t$, and $\\int_0^1 Lt\\,dt=L/2$. So

$$f(y)\\le f(x)+\\nabla f(x)\\cdot(y-x)+\\frac L2\\,\\|y-x\\|^2.$$

[[s_Descent00001]]

This is the **descent lemma**. It keeps $f$ under a parabola, and doesn’t need $f$ to be convex.`;
/** f(t) = 2 + 0.9 cos 0.9t, so L = 0.729, and the bound that touches it at x = 2.2. */
const sketch = `line (-1, 0.5) (8.6, 0.5) muted
curve 2 + 0.9*cos(0.9*x) from -1 to 8.4 thick right: $f$
curve 1.6426 - 0.7434*(x - 2.2) + 0.3645*(x - 2.2)^2 from 0.75 to 5.5 accent right: the bound
line (2.2, 0.5) (2.2, 1.6426) dashed muted
dot (2.2, 1.6426)
text (2.2, 0.2): $x$`;

async function account() {
  const { wide, narrow } = await drawSketch(sketch);
  const db: any = seed({ empty: true });
  db.review = review(now, { goal: 10, done: 4 });
  const at = (minutes: number) => iso(now - minutes * 60_000);
  const chat = (id: string, title: string, days: number) => ({ id, title, createdAt: at(days * 1440), updatedAt: at(days * 1440), messages: [{ id: "m_" + id, role: "user", text: title, at: at(days * 1440) }] });
  const id = "c_Descent00001";
  db.chats = [
    chat("c_Compact00001", "Compactness in metric spaces", 1),
    chat("c_Determ000001", "What a determinant measures", 1.2),
    chat("c_Quotient0001", "Quotient groups", 3),
    chat("c_Uniform00001", "Uniform against pointwise", 4),
    chat("c_Fubini000001", "When Fubini fails", 6),
    chat("c_Spectral0001", "The spectral theorem", 9),
    chat("c_Markov000001", "Markov chains that forget", 12),
    {
      id,
      title: "Why gradient descent converges",
      createdAt: at(12),
      updatedAt: at(1),
      pathway: publicPathway(pathway()),
      messages: [
        { id: "m_gd000001", role: "user", text: "I use gradient descent all the time and couldn’t prove that it converges. Take me through it.", at: at(12) },
        { id: "m_gd000002", role: "assistant", text: "There is one idea in the proof: each step lowers $f$ by an amount you can compute. Under it is calculus, some of which you will know. Here is the way up.", at: at(11), question: asked, piece: "mvt", map: "Mapped out Why gradient descent converges" },
        { id: "m_gd000003", role: "user", text: "", at: at(4), answer: { questionId: asked.id, text: "It’s constant. For any two points f(x) − f(y) = f′(c)(x − y) = 0, by the mean value theorem." } },
        { id: "m_gd000004", role: "assistant", text: lesson, at: at(1), question, piece: "descent", sketches: [{ id: "s_Descent00001", version: 1, alt: "A curve f under a parabola that touches it at x.", wide, narrow }] },
      ],
    },
  ];
  const { topic, shown, total } = publicPathway(pathway());
  const routes = { "/v2/chats": (db: any) => [200, { chats: db.chats.map((c: any) => ({ ...c, messages: c.messages.length, ...(c.pathway && { pathway: { topic, shown, total } }) })).sort((a: any, b: any) => b.updatedAt.localeCompare(a.updatedAt)) }] };
  return { db, routes, at: "/c/" + id };
}

/** A dev server has an account of its own; the data is the tests'. */
const ours = `new MutationObserver((_, watch) => {
  const meta = document.querySelector('meta[name="learnbetter-account"]');
  const name = document.querySelector('meta[name="learnbetter-name"]');
  if (meta && name) watch.disconnect(), (meta.content = "${owner}"), (name.content = "You");
}).observe(document, { childList: true, subtree: true })`;

for (const theme of ["dark", "light"] as const)
  for (const [size, o] of [
    ["wide", { width: 1130, height: 1256, scale: 2 }],
    ["narrow", { phone: true, width: 390, height: 760, scale: 3 }],
  ] as const)
    test(`the lesson, ${size}, ${theme}`, async ({ open }) => {
      const { page } = await open({ ...(await account()), ...o, theme, pad: "closed", clock: "flow", now, reducedMotion: "reduce", init: ours, allowErrors: [/./] });
      // It lists the same chats twice while there are so few.
      if (size === "wide") await page.getByRole("button", { name: "Recents" }).click();
      const card = page.locator("[data-question-card]").last();
      await card.waitFor();
      await card.getByRole("radio").nth(1).check({ force: true });
      await card.getByRole("slider").fill("70");
      await card.getByRole("textbox").fill("The bound is lowest at 1/L, so beyond that f goes up again?");
      await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
      await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(1500);
      // On a phone the question is taller than its window: show where it begins.
      if (size === "narrow") await card.evaluate((el) => el.parentElement!.closest(".overflow-y-auto")!.scrollBy(0, el.getBoundingClientRect().top - 430));
      await page.waitForTimeout(300);
      mkdirSync(out, { recursive: true });
      await sharp(await page.screenshot()).webp({ quality: 90 }).toFile(join(out, `lesson-${size}-${theme}.webp`));
    });

/** What a shared link shows: the page's own first screen. */
test("the picture of a shared link", async ({ browser, site }) => {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto(site.origin + "/home");
  await page.locator(".home-app img").first().evaluate((img: HTMLImageElement) => img.decode());
  await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: process.env.PICTURES ? join(out, "home.png") : join(import.meta.dirname, "../../public/images/home.png") });
  await page.close();
});
