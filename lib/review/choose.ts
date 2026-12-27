// What a day asks for and what a review chat is about (cloud/PRACTICE.md): the
// propositions somebody is likely least sure of, in a few steps, foundations first. Plain rules over
// plain data, so that they can be tested and explained.

/** What choosing has to know about a proposition. */
export type Candidate = {
  id: string;
  /** The chance that they could do it in full now. Unset when nobody knows: it is in their notes and was never asked. */
  chance?: number;
  /** They have never shown it: it came up as missing, or was only explained. */
  unshown?: "gap" | "told";
  /** When it was last asked, in ms. */
  asked?: number;
  /** When their memory of it falls below 90 %, in ms. */
  fades?: number;
  /** Misses in a row, up to the latest answer. */
  missed: number;
  /** The chats and notes it came from. */
  topics: string[];
  /** What it rests on, and how many rest on it. */
  rests: string[];
  carries: number;
};
/**
 * Why a proposition is in the plan. under: `for` rests on it. new: in their
 * notes, never asked. ahead: it isn't due yet. chosen: the one they want to
 * review.
 */
export type Why = "under" | "missed" | "gap" | "told" | "new" | "fading" | "ahead" | "chosen";
export type Choice = { id: string; why: Why; for?: string };
/** A few related propositions, and the earlier steps they rest on, by position. */
export type Step = { of: Choice[]; needs: number[] };

const HOUR = 60 * 60 * 1000;
/** Nothing is asked again before this, however low it is. */
export const REST = 12 * HOUR;
/** More likely lost than not. */
const LOST = 0.5;
/** The most that a day asks for, and that a plan holds. */
export const MOST = 10;
/** How many a plan has when nothing is due. */
const FEW = 5;
const STEPS = 5;
const PER_STEP = 3;
/** Every third may be something never asked, so that a large import doesn't crowd out what fades. */
const NEW_EVERY = 3;

const rested = ({ asked }: Candidate, now: number) => asked === undefined || now >= asked + REST;
/** Whether it is to be asked by then: rested, and faded unless nobody knows how well they know it. */
export const isDue = (piece: Candidate, now: number) => rested(piece, now) && (piece.chance === undefined || !!piece.unshown || now >= (piece.fades ?? 0));
const lost = (piece: Candidate) => piece.chance !== undefined && piece.chance < LOST;

const weakest = (a: Candidate, b: Candidate) =>
  (a.chance ?? 0) - (b.chance ?? 0) || b.carries - a.carries || (a.asked ?? 0) - (b.asked ?? 0) || a.id.localeCompare(b.id);

function reason(piece: Candidate): Why {
  if (piece.chance === undefined) return "new";
  if (piece.unshown === "told") return "told";
  if (piece.missed) return "missed";
  return piece.unshown ? "gap" : "fading";
}

/** What a day asks for: the least sure of all that is due before it ends. */
export function dueBy(pieces: Candidate[], end: number): string[] {
  const due = pieces.filter((p) => isDue(p, end));
  const known = due.filter((p) => p.chance !== undefined).sort(weakest);
  const fresh = due.filter((p) => p.chance === undefined).sort(weakest);
  const queue: Candidate[] = [];
  while (queue.length < MOST && (known.length || fresh.length)) queue.push((known.length && (!fresh.length || (queue.length + 1) % NEW_EVERY) ? known : fresh).shift()!);
  return queue.map((p) => p.id);
}
/** The plan of a review: what is left of the day's, or else the weakest there is. Empty when there is nothing at all. */
export function plan(pieces: Candidate[], due: string[], now: number): Step[] {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const left = due.flatMap((id) => byId.get(id) ?? []);
  if (left.length) return inOrder(grouped([...left.filter((p) => rested(p, now)), ...left.filter((p) => !rested(p, now))], reason), pieces);
  const ready = pieces.filter((p) => rested(p, now)).sort(weakest);
  // What was asked today only when nothing else is left.
  const early = ready.length ? ready : [...pieces].sort((a, b) => (a.asked ?? 0) - (b.asked ?? 0));
  return inOrder(grouped(early.slice(0, FEW), (p) => (p.chance === undefined ? "new" : "ahead")), pieces);
}

/** The plan for one proposition: what it rests on, then itself. */
export function planAbout(pieces: Candidate[], id: string): Step[] {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const piece = byId.get(id);
  if (!piece) return [];
  const under: Candidate[] = [];
  const seen = new Set([id]);
  // Further down only through what they have probably lost.
  for (let row = [piece]; row.length && under.length < MOST - 1; ) {
    const below = row.flatMap((p) => p.rests).flatMap((r) => (byId.has(r) && !seen.has(r) ? (seen.add(r), [byId.get(r)!]) : [])).sort(weakest);
    under.push(...below);
    row = below.filter((p) => p.chance === undefined || lost(p));
  }
  const steps = grouped(under.slice(0, MOST - 1), () => "under", id);
  return inOrder([...steps, [{ id, why: "chosen" }]], pieces);
}

/** Takes from the front of the queue, each with what goes with it best. */
function grouped(queue: Candidate[], why: (piece: Candidate) => Why, over?: string): Choice[][] {
  const left = [...queue];
  const steps: Choice[][] = [];
  while (left.length) {
    const step = [left.shift()!];
    const chosen: Choice[] = [{ id: step[0].id, why: why(step[0]), ...(over ? { for: over } : {}) }];
    while (step.length < PER_STEP && left.length) {
      // What it rests on and has probably gone, then what it is connected with, then what came from the same place.
      const close = (p: Candidate) =>
        step.some((s) => s.rests.includes(p.id)) ? (lost(p) ? 3 : 2) : step.some((s) => p.rests.includes(s.id)) ? 2 : step.some((s) => s.topics.some((t) => p.topics.includes(t))) ? 1 : 0;
      const best = Math.max(0, ...left.map(close));
      // Something else only when the steps would run out.
      if (!best && left.length <= (STEPS - steps.length - 1) * PER_STEP) break;
      const [next] = left.splice(left.findIndex((p) => close(p) === best), 1);
      const carried = best === 3 && step.find((s) => s.rests.includes(next.id));
      chosen.push(over ? { id: next.id, why: why(next), for: over } : carried ? { id: next.id, why: "under", for: carried.id } : { id: next.id, why: why(next) });
      step.push(next);
    }
    steps.push(chosen);
  }
  return steps;
}

/** Foundations first, within the steps and among them. */
function inOrder(steps: Choice[][], pieces: Candidate[]): Step[] {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  /** All it rests on, near or far. */
  const under = (id: string) => {
    const seen = new Set<string>();
    const visit = (at: string) => byId.get(at)?.rests.forEach((r) => !seen.has(r) && (seen.add(r), visit(r)));
    visit(id);
    seen.delete(id);
    return seen;
  };
  const rests = new Map(steps.flat().map(({ id }) => [id, under(id)]));
  const sorted = steps.map((of) => foundationsFirst(of, (a, b) => rests.get(a.id)!.has(b.id)));
  const on = (a: Choice[], b: Choice[]) => a.some((x) => b.some((y) => rests.get(x.id)!.has(y.id)));
  const ordered = foundationsFirst(sorted, on);
  return ordered.map((of, i) => ({ of, needs: ordered.flatMap((other, j) => (j < i && on(of, other) ? [j] : [])) }));
}
/** Keeps the order given where nothing rests on anything. What rests on each other in a circle comes as it is. */
function foundationsFirst<T>(items: T[], restsOn: (a: T, b: T) => boolean): T[] {
  const left = [...items];
  const out: T[] = [];
  while (left.length) {
    const i = left.findIndex((a) => !left.some((b) => b !== a && restsOn(a, b)));
    out.push(...left.splice(Math.max(0, i), 1));
  }
  return out;
}
