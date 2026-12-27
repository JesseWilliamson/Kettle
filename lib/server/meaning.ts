// How close texts are in meaning, for the groups of the graph (groups.ts). All
// of it goes through `vector`: a larger model can take the place of this one,
// which has 96 numbers and hardly knows any language but English.
import { embed } from "../../dense.mjs";
import type { Proposition } from "../schema/graph";

type Vector = ArrayLike<number>;
type Text = Pick<Proposition, "name" | "statement">;
const vector = (text: string): Vector => embed(text);
const about = (p: Text) => vector(p.name + "\n" + p.statement);

const dot = (a: Vector, b: Vector) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
};
function mean(all: Vector[]) {
  const out = new Array<number>(all[0].length).fill(0);
  for (const v of all) for (let i = 0; i < v.length; i++) out[i] += v[i] / all.length;
  return out;
}

/** Above this, a proposition may well be about a topic. */
const ALIKE = 0.2;
/** A first guess at which of them are about a topic, until somebody has read them. */
export function guess<T extends Text>(topic: string, among: T[]): T[] {
  const wanted = vector(topic);
  return among.filter((p) => dot(wanted, about(p)) >= ALIKE);
}

/**
 * How alike each two groups are, from -1 to 1. What all propositions have in
 * common is taken out first: with it, every group resembles every other.
 */
export function closeness(groups: { id: string; members: Text[] }[], all: Text[]): Record<string, Record<string, number>> {
  if (!all.length) return {};
  const usual = mean(all.map(about));
  const middles = groups
    .filter((g) => g.members.length)
    .map(({ id, members }) => {
      const own = mean(members.map(about)).map((x, i) => x - usual[i]);
      const length = Math.hypot(...own) || 1;
      return { id, at: own.map((x) => x / length) };
    });
  return Object.fromEntries(
    middles.map((a) => [a.id, Object.fromEntries(middles.flatMap((b) => (a === b ? [] : [[b.id, Math.round(dot(a.at, b.at) * 100) / 100]])))]),
  );
}
