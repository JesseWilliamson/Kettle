// What practice has to know about each proposition, put together from the
// graph, the log of answers and the fact checks. Choosing among them is
// lib/practice/choose.ts.
import { REST, type Candidate } from "@/lib/practice/choose";
import { isShort } from "@/lib/practice/evidence";
import type { Chain, Proposition } from "@/lib/schema/graph";
import type { Dispute, Recall } from "@/lib/schema/knowledge";
import { fadesAt, type MemoryDoc, type Review, type Scheduler } from "./memory";

export type Known = {
  nodes: Record<string, Proposition>;
  chains: Record<string, Chain>;
  recall: Record<string, Recall>;
  memory: Pick<MemoryDoc, "nodes">;
  disputes: Record<string, Dispute[]>;
};

/** The latest answer in practice. One missed in a chat since then counts as a miss at that demand. */
function latestOf(reviews: Review[]): Candidate["latest"] {
  const i = reviews.findLastIndex((r) => r.demand);
  if (i < 0) return;
  const { demand, grade, as } = reviews[i];
  const missed = grade === 1 || reviews.slice(i + 1).some((r) => r.grade === 1);
  return { demand: demand!, result: missed ? "wrong" : as === "half" ? "half" : "right" };
}

/** Everything that may be asked about. What a fact check disputes isn't, unless they kept it on purpose. */
export function candidates({ nodes, chains, recall, memory, disputes }: Known, fsrs: Scheduler): Candidate[] {
  const rests = new Map<string, Set<string>>();
  const carries = new Map<string, Set<string>>();
  const add = (to: typeof rests, key: string, id: string) => to.set(key, (to.get(key) ?? new Set()).add(id));
  for (const { premises, conclusion } of Object.values(chains))
    for (const premise of premises)
      if (premise !== conclusion) {
        add(rests, conclusion, premise);
        add(carries, premise, conclusion);
      }
  return Object.values(nodes)
    .filter(({ id }) => !disputes[id]?.some((d) => !d.dismissed))
    .map(({ id, provenance }) => {
      const reviews = memory.nodes[id]?.reviews ?? [];
      const known = recall[id];
      // Having it explained, or finding that it is missing, counts as meeting it.
      const met = [...reviews.map((r) => r.at), ...provenance.flatMap((p) => (p.how && p.at ? [p.at] : []))].map(Date.parse);
      const latest = latestOf(reviews);
      return {
        id,
        missed: reviews.length - 1 - reviews.findLastIndex((r) => r.grade !== 1),
        topics: [...new Set(provenance.map((p) => p.source))],
        rests: [...(rests.get(id) ?? [])],
        carries: carries.get(id)?.size ?? 0,
        ...(known ? { chance: known.now } : {}),
        ...(known?.unshown ? { unshown: known.unshown } : {}),
        ...(known?.basis && isShort(known.basis) ? { short: true } : {}),
        ...(met.length ? { asked: Math.max(...met) } : {}),
        ...(reviews.length ? { fades: fadesAt(reviews, fsrs) } : {}),
        ...(latest ? { latest } : {}),
      };
    });
}

/** A piece with what it rests on and what rests on it: a session about that piece. */
export const around = (pieces: Candidate[], id: string) => {
  const piece = pieces.find((p) => p.id === id);
  return pieces.filter((p) => p.id === id || piece?.rests.includes(p.id) || p.rests.includes(id));
};

/** When the pieces asked in a session can be asked again, in ms. */
export const readyAgain = (ids: Iterable<string>, memory: Pick<MemoryDoc, "nodes">, fsrs: Scheduler) =>
  [...ids].flatMap((id) => {
    const reviews = memory.nodes[id]?.reviews;
    return reviews?.length ? [Math.max(fadesAt(reviews, fsrs), Date.parse(reviews.at(-1)!.at) + REST)] : [];
  });
