// Nation's four strands: understanding, saying, studying the language itself,
// and getting faster with what is known, each about a quarter of the time.
import { STRANDS, type Spent, type Strand } from "../types";
import { DAY } from "./memory";

export function balance(spent: Spent[], now: number, days = 7): { seconds: Record<Strand, number>; all: number } {
  const seconds = Object.fromEntries(STRANDS.map((s) => [s, 0])) as Record<Strand, number>;
  for (const s of spent) if (s.at > now - days * DAY) seconds[s.strand] += s.seconds;
  return { seconds, all: STRANDS.reduce((n, s) => n + seconds[s], 0) };
}
/** The strand that has had least, once there is enough to go by. */
export function neglected(spent: Spent[], now: number): Strand | undefined {
  const { seconds, all } = balance(spent, now);
  if (all < 15 * 60) return;
  const least = STRANDS.toSorted((a, b) => seconds[a] - seconds[b])[0];
  return seconds[least] < all * 0.15 ? least : undefined;
}
