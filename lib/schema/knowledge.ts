// What the app knows about knowledge: where a proposition came from, how well
// the person knows it, and whether what their notes say checks out
// (cloud/GRAPH.md). All of it is worked out from stored facts when it is read.
import { z } from "zod";
import type { Provenance } from "./graph";

// Provenance -----------------------------------------------------------------
/** Where a proposition began. Being tested on it is a separate fact (Recall). */
export type Origin = "notes" | "answers" | "both";
export const fromAnswers = (p: Pick<Provenance, "source">) => p.source.startsWith("chat:");
export function originOf(provenance: Pick<Provenance, "source">[]): Origin {
  const answers = provenance.some(fromAnswers);
  return answers && provenance.some((p) => !fromAnswers(p)) ? "both" : answers ? "answers" : "notes";
}
/** The ids of the notes behind it, written and imported, each once. */
export const notesOf = (provenance: Pick<Provenance, "source">[]) => [
  ...new Set(provenance.filter((p) => !fromAnswers(p)).map((p) => p.source.slice(p.source.indexOf(":") + 1))),
];

// Recall ---------------------------------------------------------------------
/** How an answer counts, as spaced repetition grades it: again, hard, good, easy. */
export type Grade = 1 | 2 | 3 | 4;
/**
 * How well the person knows a proposition: worked out from their answers, and
 * not to be confused with an answer's `confidence`, which is what they said.
 */
export type Recall = {
  /** The chance, 0 to 1, that they would recall it now. */
  now: number;
  testedAt: string;
  /** How the latest answer went. */
  last: Grade;
  answers: number;
};

// Fact checks ----------------------------------------------------------------
export const Verdict = z.enum(["holds", "disputed", "unverified"]);
export type Verdict = z.infer<typeof Verdict>;
export type Claim = {
  id: string;
  /** The note's own words. */
  quote: string;
  verdict: Verdict;
  reason: string;
  /** Words to put in place of the quote. */
  correction?: string;
  /** Pages found on the web, when it was used. */
  evidence?: { title: string; url: string }[];
  checkedAt: string;
  /** The propositions that say the same. */
  propositions: string[];
  /** When the person decided to keep their words. */
  dismissedAt?: string;
};
/** `budget`: the month's budget ran out before it was done. */
export type Progress = { state: "running" | "done" | "failed" | "budget"; at: string; error?: string };
export type NoteChecks = {
  /** Reading a written note for its propositions; `rev` is the version read. */
  read?: Progress & { rev: number };
  check?: Progress;
  /** Oldest passage first. */
  claims: Claim[];
};
/** The same for a list: how many claims there are of each kind. Dismissed ones aren't counted as disputed. */
export type CheckSummary = Pick<NoteChecks, "read" | "check"> & Record<Verdict, number>;
/** What is disputed about a proposition, and in which note. */
export type Dispute = { note: string; claim: string; reason: string; correction?: string; dismissed?: boolean };

export const CheckSettings = z.object({
  /** Check the facts in notes. */
  facts: z.boolean(),
  /** Look claims up on the web when Claude isn't sure of them. */
  web: z.boolean(),
});
export type CheckSettings = z.infer<typeof CheckSettings>;
