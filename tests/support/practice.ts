// Practice on the mock account: what the page shows before a session, sessions
// whose questions come from a script, and their turns on the chat's stream.
// Choosing and judging is the server's work and has tests of its own
// (tests/server/practice.test.ts); here an answer is judged by a word in it.
import type { Picture } from "../../lib/schema/sketch";
import type { Change, Outcome, PracticeAnswer, PracticeHome, PracticeItem, PracticeQuestion, PracticeSession, PracticeTurn } from "../../lib/schema/practice";

const DAY = 86400e3;
const minutes = (ms: number) => Math.floor(ms / 60_000);

/** A question as the script holds it, with what the server would keep to itself. */
export type Scripted = PracticeItem & {
  piece: NonNullable<PracticeItem["piece"]>;
  changes: Change[];
  said: Partial<Record<Outcome, string>>;
};
const about = (id: string, name: string, from: number | undefined, to: number, basis?: Change["basis"]) => ({ piece: { id, name }, changes: [{ id, name, ...(from === undefined ? {} : { from }), to, ...(basis ? { basis } : {}) }] });

/** Piles in a row, for a question that comes with a picture. */
const stones = (piles: number, gap: number): Picture => ({
  w: 40 + (piles - 1) * gap,
  h: 72,
  marks: [
    { type: "path", points: [20, 48, 20 + (piles - 1) * gap, 48], color: "$ink-strong" },
    ...Array.from({ length: piles }, (_, i) => [
      { type: "ellipse" as const, x: 14 + i * gap, y: 42, w: 12, h: 12, color: "$ink", fill: "$surface" },
      { type: "text" as const, x: 20 + i * gap, y: 20, text: String(i), size: 16, color: "$ink" },
    ]).flat(),
  ],
});

export const recall = {
  question: {
    id: "q_Recall000001",
    kind: "open",
    question: "Euclid multiplies the primes of a finite list and adds one. What does the result leave when it is divided by a prime on the list, and why?",
    placeholder: "The remainder, and the reason",
    confidence: true,
  },
  form: "recall",
  demand: "recall",
  reason: { why: "missed" },
  ...about("n_ProductOne01", "Product plus one", 0.31, 0.51, "recall"),
  said: {
    right: "$p_1 p_2 \\cdots p_n$ is a multiple of every prime on the list, so adding one leaves exactly 1. This holds for any list, also for one that isn’t made of the first primes.",
    half: "The remainder is right: it is 1.\n\nThe reason is missing. $p_1 p_2 \\cdots p_n$ contains **every** prime on the list as a factor, so each of them divides it without remainder. One more leaves 1. Take 2, 3 and 5: $30$ divides by all three, and $31$ by none.",
    wrong: "The remainder is 1, not 0.\n\nThe product $p_1 p_2 \\cdots p_n$ contains every prime on the list as a factor, so each of them divides it exactly. The one that is added is what remains. Take 2, 3 and 5: $2 \\cdot 3 \\cdot 5 + 1 = 31$, and $31 = 5 \\cdot 6 + 1$.",
  },
} satisfies Scripted;

export const choose = {
  question: {
    id: "q_Choose000001",
    kind: "choice",
    question: "Somebody says: “$2 \\cdot 3 \\cdot 5 \\cdot 7 \\cdot 11 \\cdot 13 + 1 = 30031 = 59 \\cdot 509$ isn’t prime, so Euclid’s argument fails.” What is right?",
    options: [
      "It fails for this list, and one has to add another number",
      "It holds, because 59 and 509 are primes that aren’t on the list",
      "It holds, because 30031 is prime after all",
      "It fails, because the list left out 17",
    ],
    confidence: true,
  },
  form: "choose",
  demand: "tell",
  reason: { why: "fading" },
  key: 1,
  ...about("n_NewPrime0001", "An unlisted prime exists", 0.62, 0.74, "choose"),
  said: {
    right: "The argument never says that $N$ is prime. It says that $N$ has some prime factor, and that no prime on the list can be it.",
    wrong: "$N$ doesn’t have to be prime. The argument needs less: $N$ has a prime factor, and none of the listed primes divides it. Here 59 and 509 are those factors. Both are missing from the list, which is all that was claimed.",
  },
} satisfies Scripted;

export const order = {
  question: {
    id: "q_Order0000001",
    kind: "order",
    question: "Put Euclid’s argument in order.",
    steps: [
      "Some prime $q$ divides $N$",
      "Suppose the primes form a finite list $p_1, \\dots, p_n$",
      "So $q$ isn’t on the list, and the list wasn’t complete",
      "Set $N = p_1 p_2 \\cdots p_n + 1$",
      "No listed prime divides $N$, as each leaves 1",
    ],
  },
  form: "order",
  demand: "combine",
  reason: { why: "fading" },
  key: [1, 3, 0, 4, 2],
  ...about("n_InfPrimes001", "Infinitely many primes", 0.74, 0.86, "explain"),
  said: {
    right: "The number comes first, and only then a factor of it. That $q$ isn’t on the list is what contradicts the assumption.",
    wrong: "$N$ has to be there before anything can divide it. After that two facts meet: some prime $q$ divides $N$, and no listed prime does. Together they say that $q$ is a new one.",
  },
} satisfies Scripted;

export const plan = {
  question: {
    id: "q_Plan00000001",
    kind: "open",
    question: "Two players take turns removing one, two or three stones from a pile of 21. Whoever takes the last stone wins. How do you find out who wins from any pile, and what stays true after each move of the winner?",
    placeholder: "The idea, and what stays true",
    confidence: true,
  },
  form: "plan",
  demand: "solve",
  reason: { why: "whole" },
  figure: { id: "s_Stones000001", version: 1, alt: "Piles of 0 to 8 stones in a row, each joined to the pile one smaller.", wide: stones(9, 58), narrow: stones(7, 50) },
  ...about("n_TwinPrimes01", "Losing positions repeat", 0.66, 0.79, "plan"),
  said: { right: "Work back from the end: a pile is lost if every move leads to a won one. That gives the multiples of four, and the winner always leaves one of them." },
} satisfies Scripted;

export const solve = {
  question: {
    id: "q_Solve0000001",
    kind: "open",
    question: "Write a function that returns all primes up to $n$, for $n$ up to $10^6$.\n\n```\nprimes(12)  →  [2, 3, 5, 7, 11]\nprimes(1)   →  []\n```\n\nIt should run in about $O(n \\log \\log n)$, and cross out nothing that must have been crossed out before.",
    confidence: false,
    code: "python",
  },
  form: "solve",
  demand: "solve",
  reason: { why: "whole" },
  ...about("n_PrimeFactor1", "Every number has a prime factor", 0.82, 0.99, "solve"),
  said: {
    right: "Starting at $p^2$ is what saves the work: every smaller multiple of $p$ has a smaller prime factor and went with that one.",
    wrong: "Line 6 starts at `2 * p`. That is right, but it crosses out $6$, $10$ and $12$ again and again. Begin at `p * p`: every smaller multiple of $p$ has a smaller prime factor, so it has gone already.",
  },
} satisfies Scripted;

export const explain = {
  question: {
    id: "q_Explain00001",
    kind: "open",
    question: "Why does every whole number above 1 have a prime factor? Explain it to somebody who only knows what a divisor is.",
    confidence: false,
  },
  form: "explain",
  demand: "explain",
  reason: { why: "told" },
  ...about("n_FiniteList01", "Finite list assumption", undefined, 0.78, "explain"),
  said: { right: "Taking the smallest divisor above 1 is the whole trick: if that had a smaller divisor, it wouldn’t be the smallest." },
} satisfies Scripted;

export const draw = {
  question: { id: "q_Draw00000001", kind: "open", question: "Draw the first 20 numbers in a grid with six columns, and mark the primes. What do you see, and why must it be so?", confidence: false },
  form: "draw",
  demand: "use",
  reason: { why: "fading" },
  ...about("n_TwinPrimes01", "Twin primes", 0.55, 0.8, "draw"),
  said: { right: "Above 3 all of them stand in the first and the fifth column, because the others hold multiples of 2 or 3." },
} satisfies Scripted;

export const code = "def primes(n):\n    keep = [True] * (n + 1)\n    for p in range(2, int(n ** 0.5) + 1):\n        if keep[p]:\n            for m in range(p * p, n + 1, p):\n                keep[m] = False\n    return [k for k in range(2, n + 1) if keep[k]]";

/** When answers were given, as somebody who practises now and then: more on some days, some weeks without. */
export function answersOver(days: number, now: number, seed = 7) {
  let state = seed;
  const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
  const out: number[] = [];
  for (let back = days - 1; back >= 0; back--) {
    const away = Math.sin(back / 23 + seed) < -0.72;
    if (away || random() > 0.52) continue;
    const count = Math.ceil(random() ** 2.1 * 26);
    for (let i = 0; i < count; i++) out.push(minutes(now - back * DAY - 20 * 60_000 - i * 70_000));
  }
  return out.sort((a, b) => a - b);
}

/** The page before a session. */
export const home = (now: number, more: Partial<PracticeHome> = {}): PracticeHome => ({
  answers: answersOver(365, now),
  next: [
    { id: "n_ProductOne01", name: "Product plus one", reason: { why: "missed" }, chance: 0.31, asked: new Date(now - DAY).toISOString() },
    { id: "n_FiniteList01", name: "Finite list assumption", reason: { why: "under", for: "Infinitely many primes" } },
    { id: "n_NewPrime0001", name: "An unlisted prime exists", reason: { why: "fading" }, chance: 0.62, asked: new Date(now - 12 * DAY).toISOString() },
    { id: "n_TwinPrimes01", name: "Twin primes", reason: { why: "whole" }, chance: 0.7, basis: "choose", asked: new Date(now - 5 * DAY).toISOString() },
    { id: "n_InfPrimes001", name: "Infinitely many primes", reason: { why: "fading" }, chance: 0.74, basis: "explain", asked: new Date(now - 20 * DAY).toISOString() },
  ],
  ready: 12,
  due: [minutes(now + DAY), minutes(now + 2 * DAY), minutes(now + 2 * DAY)],
  pieces: 31,
  topics: [
    { key: "chat:c_PrimeSeed001", name: "Prime numbers", pieces: 14, ready: 7 },
    { key: "src:src_primes", name: "Primes.md", pieces: 6, ready: 4 },
    { key: "chat:c_GraphTheory1", name: "Graph theory basics", pieces: 11, ready: 1 },
  ],
  ...more,
});
/** An account whose graph is empty and that never answered anything. */
export const nothing = { answers: [], next: [], ready: 0, due: [], pieces: 0, topics: [] } satisfies PracticeHome;

export type Practice = {
  home: PracticeHome;
  sessions: Record<string, PracticeSession & { left: Scripted[] }>;
  /** What sessions ask, in this order. */
  script: Scripted[];
  /** How the next turns go: "fail" is a model that doesn't answer, "limit" a used-up budget, "drop" a lost connection. */
  modes: ("fail" | "limit" | "drop" | undefined)[];
  /** What was asked for with /v2/practice/start and the turns since, without the model. */
  starts: any[];
  turns: any[];
  finished: string[];
};
export const practice = (now = Date.now(), more: Partial<Practice> = {}): Practice => ({ home: home(now), sessions: {}, script: [recall, choose, order, solve, explain], modes: [], starts: [], turns: [], finished: [], ...more });

/** What the browser may see of a question before it is answered. */
const open = ({ question, form, demand, reason, figure }: Scripted): PracticeItem => ({ question, form, demand, reason, ...(figure ? { figure } : {}) });
/** The same, answered and judged. */
export const judged = (item: Scripted, answer: Omit<PracticeAnswer, "questionId">, outcome: Outcome, changes = item.changes): PracticeItem => ({
  ...open(item),
  answer: { questionId: item.question.id, ...answer },
  outcome,
  feedback: item.said[outcome] ?? "",
  piece: item.piece,
  changes: outcome === "void" ? [] : changes,
  ...(item.key !== undefined ? { key: item.key } : {}),
});
/** What a miss does, or half an answer: the chance goes down. */
export const fell = ({ changes }: Scripted, to = 0.07): Change[] => changes.map(({ basis: _, ...c }) => ({ ...c, to }));

export const sessionId = "c_Practice0001";
export const session = (now: number, items: (PracticeItem | Scripted)[], more: Partial<PracticeSession> = {}, left: Scripted[] = []): PracticeSession & { left: Scripted[] } => ({
  id: sessionId,
  at: new Date(now).toISOString(),
  length: 5,
  items: items.map((i) => ("said" in i ? open(i) : i)),
  ...more,
  left,
});
const publicOf = ({ left: _, ...rest }: Practice["sessions"][string]) => rest;

function outcomeOf(item: PracticeItem, { choice, order, text = "", thinking = "" }: PracticeAnswer, key: Scripted["key"]): Outcome {
  if (/\bfault\b/.test(text + thinking)) return "void";
  if (choice === "unknown") return "wrong";
  if (item.question.kind === "choice" && !text) return choice === key ? "right" : "wrong";
  if (order) return order.every((s, i) => s === (key as number[])[i]) ? "right" : "wrong";
  return /\bhalf\b/.test(text) ? "half" : /\bwrong\b/.test(text) ? "wrong" : "right";
}

export const practiceRoutes = {
  "/v2/practice": (db) => {
    const { home, sessions } = db.practice as Practice;
    const open = Object.values(sessions).find((s) => !s.done);
    return [200, { ...home, ...(open ? { open: { id: open.id, asked: open.items.filter((i) => i.outcome).length, length: open.length, ...(open.about ? { about: open.about } : {}) } } : {}) }];
  },
  "/v2/practice/start": (db, { place: _, ...start }) => {
    const p = db.practice as Practice;
    p.starts.push({ ...start, place: _ });
    for (const s of Object.values(p.sessions)) s.done = true;
    const id = "c_Practice" + String(Object.keys(p.sessions).length + 1).padStart(4, "0");
    const name = start.topic ? p.home.topics.find((t) => t.key === start.topic)?.name : db.nodes.find((n) => n.id === start.node)?.name;
    p.sessions[id] = { id, at: new Date().toISOString(), length: start.length, ...(start.topic ? { topic: start.topic } : {}), ...(start.node ? { node: start.node } : {}), ...(name ? { about: name } : {}), items: [], left: [...p.script] };
    return [200, publicOf(p.sessions[id])];
  },
  "/v2/practice/get": (db, { id }) => {
    const found = (db.practice as Practice).sessions[id];
    return found ? [200, publicOf(found)] : [404, { error: "This practice session no longer exists. Start a new one." }];
  },
  "/v2/practice/finish": (db, { id }) => {
    const p = db.practice as Practice;
    p.finished.push(id);
    const s = p.sessions[id];
    Object.assign(s, { done: true, items: s.items.filter((i) => i.answer), due: p.home.due });
    return [200, publicOf(s)];
  },
};

/** The events of a turn, as lib/server/practice.ts sends them. `drop` ends the connection without a word. `drawn` is what a drawing sent along becomes. */
export function practiceTurn(db: any, input: PracticeTurn, drawn: { drawing?: any } = {}): { status: number; events: object[]; drop?: boolean } {
  const p = db.practice as Practice;
  p.turns.push(input);
  const s = p.sessions[input.practice];
  const mode = p.modes.shift();
  const events: object[] = [];
  const tell = () => events.push({ type: "practice", session: structuredClone(publicOf(s)) });
  const done = { type: "done", messageId: null, usd: 0.01, model: "claude-opus-5-6" };
  if (mode === "limit") return { status: 429, events: [{ type: "error", message: "The monthly AI budget is used up." }] };
  const failed = "Replies are busy right now. Try again in a moment.";
  const find = (id: string) => [...p.script, recall, choose, order, plan, solve, explain, draw].find((i) => i.question.id === id)!;
  const ask = () => {
    const next = s.left.shift();
    if (next && s.items.length < s.length) s.items.push(open(next));
    else Object.assign(s, { done: true, due: p.home.due });
  };
  const last = s.items.at(-1);
  if (input.do === "ask") {
    if (input.instead) s.items = s.items.filter((i) => i.answer || i.question.id !== input.instead);
    else if (last && !last.outcome) return { status: 200, events: [{ type: "practice", session: publicOf(s) }, done] };
    s.busy = true;
    tell();
    delete s.busy;
    if (mode === "drop") return { status: 200, events, drop: true };
    if (mode !== "fail") ask();
    tell();
    if (mode === "fail") events.push({ type: "error", message: failed });
    return { status: 200, events: [...events, done] };
  }
  if (input.do === "again") {
    const item = s.items.find((i) => i.question.id === input.answer.questionId)!;
    const outcome = outcomeOf(item, input.answer, find(item.question.id).key);
    item.retry = { answer: input.answer, ...drawn, ...(item.question.kind === "order" ? { outcome } : {}) };
    tell();
    if (item.question.kind === "order") return { status: 200, events: [...events, done] };
    const feedback = outcome === "right" ? "That is it now: the reason is there, not only the result." : (find(item.question.id).said[outcome] ?? "");
    events.push({ type: "practice", outcome }, { type: "text", text: feedback });
    Object.assign(item.retry, { outcome, feedback });
    tell();
    return { status: 200, events: [...events, done] };
  }
  const item = last!;
  const from = find(item.question.id);
  if (input.do === "answer") Object.assign(item, drawn, { answer: input.answer });
  delete item.error;
  s.busy = true;
  tell();
  delete s.busy;
  if (mode === "drop") return { status: 200, events, drop: true };
  if (mode === "fail") {
    item.error = failed;
    tell();
    return { status: 200, events: [...events, { type: "error", message: failed }, done] };
  }
  const outcome = outcomeOf(item, item.answer as PracticeAnswer, from.key);
  const feedback = from.said[outcome] ?? (from.said as Scripted["said"]).wrong ?? "The question can be read in two ways, and the answer depends on which.";
  events.push({ type: "practice", outcome }, { type: "text", text: feedback });
  Object.assign(item, judged({ ...from, said: { [outcome]: feedback } }, item.answer!, outcome, outcome === "wrong" ? fell(from) : outcome === "half" ? fell(from, 0.27) : from.changes));
  ask();
  tell();
  return { status: 200, events: [...events, done] };
}
export type { PracticeQuestion };
