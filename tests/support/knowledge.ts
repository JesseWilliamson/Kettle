// A written note with propositions of its own, one of them tested, and checked facts.
import { iso, seed, server, written } from "./account";

export const id = "note_Seed00000001";
export const atoms = "They are the **atoms** of arithmetic.";
const proposition = (id: string, name: string, statement: string, provenance: object[]) => ({
  id,
  name,
  statement,
  aliases: [],
  createdAt: iso(server.now() - 86400e3),
  provenance,
});
export const claim = (o = {}) => ({
  id: "cl_1",
  quote: "Every number is a product of primes",
  verdict: "disputed",
  reason: "1 isn’t a product of primes, and neither is 0.",
  correction: "Every whole number above 1 is a product of primes",
  evidence: [{ title: "Fundamental theorem of arithmetic", url: "https://example.org/fta" }],
  checkedAt: iso(),
  propositions: ["n_Factoring001"],
  ...o,
});
/** One of its two propositions was also shown in a chat. */
export function known(claims = [claim()]) {
  const db = seed();
  const note = { source: "note:" + id };
  db.notes.push(written());
  db.nodes.push(proposition("n_Factoring001", "Products of primes", "Every number is a product of primes.", [note]));
  db.nodes.find((n) => n.id === "n_PrimeFactor1").provenance.push(note);
  db.checks[id] = { read: { state: "done", at: iso(), rev: 3 }, check: { state: "done", at: iso() }, claims };
  db.still = true;
  return db;
}
/** The same, with a gap an answer showed (support/questions.ts asks it) and an idea that was explained. */
export function learning() {
  const db = known();
  const at = iso(server.now() - 60_000);
  db.nodes.push(
    proposition(
      "n_Cancelling01",
      "Cancelling in fractions",
      "A common factor of a fraction's numerator and denominator cancels, but a number added to both does not.",
      [{ source: "chat:c_Pendulum0001", messageId: "m_ask2", how: "gap", at }],
    ),
    proposition("n_Reciprocal01", "Equal reciprocals", "If two nonzero numbers are equal, their reciprocals are equal.", [
      { source: "chat:c_Pendulum0001", messageId: "m_other", how: "told", at },
    ]),
  );
  Object.assign(db.recall, {
    n_Cancelling01: { now: 0, unshown: "gap", testedAt: at, last: 1, answers: 1 },
    n_Reciprocal01: { now: 0.3, unshown: "told", answers: 0 },
  });
  return db;
}
