// What is kept about each note's claims (cloud/GRAPH.md): how far reading and
// checking them has come, and the result for every claim, by the passage it is
// in. A passage that changed has another fingerprint, so its claims are new.
import { createHash } from "node:crypto";
import type { CheckSettings, CheckSummary, Claim, Dispute, NoteChecks, Progress } from "@/lib/schema/knowledge";
import type { Storage } from "./clients";
import { createDocument } from "./document";
import { Invalid } from "./errors";
import { RUN_MS, STOPPED } from "./jobs";

/** `left`: it was never checked, and nobody is asked about it until the person wants that. */
type Passage = { at: string; claims: Claim[]; left?: boolean };
export type NoteEntry = Omit<NoteChecks, "claims" | "left"> & { passages: Record<string, Passage> };
export type ChecksDoc = { version: 1; settings: CheckSettings; notes: Record<string, NoteEntry> };

/** Claims are the same when their words are, whatever the spacing. */
export const claimId = (quote: string) =>
  "claim_" + createHash("sha256").update(quote.normalize("NFKC").replace(/\s+/g, " ").trim()).digest("hex").slice(0, 16);
const claimsOf = (entry: NoteEntry) => Object.values(entry.passages).flatMap((p) => p.claims);

export function createChecks({ s3, bucket, now = () => new Date() }: { s3: Storage; bucket: string; now?: () => Date | number }) {
  const iso = () => new Date(now()).toISOString();
  const document = createDocument<ChecksDoc>({
    s3,
    bucket,
    path: "graph/checks.json",
    shape: (doc) => ({ ...doc, version: 1, settings: { facts: true, web: true, lookups: true, ...doc?.settings }, notes: doc?.notes ?? {} }),
  });
  const change = (account: string, id: string, edit: (entry: NoteEntry) => NoteEntry) =>
    document.update(account, (doc) => ({ ...doc, notes: { ...doc.notes, [id]: edit(doc.notes[id] ?? { passages: {} }) } }));

  const progress = (account: string, id: string, step: "read" | "check", next: Omit<Progress, "at"> & { rev?: number }) =>
    change(account, id, (entry) => ({
      ...entry,
      [step]: { ...(step === "read" ? { rev: next.rev ?? entry.read?.rev ?? 0 } : {}), state: next.state, at: iso(), ...(next.error ? { error: next.error } : {}) },
    }));
  /** Stores what checking these passages found, and forgets passages that are gone. */
  const store = (account: string, id: string, found: Record<string, Claim[]>, current: Set<string>) =>
    change(account, id, (entry) => {
      // A dismissal holds for as long as the claim keeps its words.
      const dismissed = new Map(claimsOf(entry).flatMap((c) => (c.dismissedAt ? [[c.id, c.dismissedAt]] : [])));
      const passages = Object.fromEntries(Object.entries(entry.passages).filter(([fp]) => current.has(fp)));
      for (const [fp, claims] of Object.entries(found))
        passages[fp] = { at: iso(), claims: claims.map((c) => (dismissed.has(c.id) ? { ...c, dismissedAt: dismissed.get(c.id) } : c)) };
      return { ...entry, passages };
    });
  async function dismiss(account: string, id: string, claim: string, dismissed: boolean) {
    let found = false;
    await document.update(account, (doc) => {
      const entry = doc.notes[id];
      found = Boolean(entry && claimsOf(entry).some((c) => c.id === claim));
      if (!found) return doc;
      const mark = ({ dismissedAt, ...c }: Claim): Claim =>
        c.id !== claim ? { ...c, ...(dismissedAt ? { dismissedAt } : {}) } : dismissed ? { ...c, dismissedAt: dismissedAt ?? iso() } : c;
      const passages = Object.fromEntries(Object.entries(entry.passages).map(([fp, p]) => [fp, { ...p, claims: p.claims.map(mark) }]));
      return { ...doc, notes: { ...doc.notes, [id]: { ...entry, passages } } };
    });
    return found;
  }
  /** Passages of these notes have other fingerprints, although they say the same. `words` are those of their claims now. */
  const renameParts = (account: string, renamed: Map<string, { parts: Map<string, string>; rev: { from: number; to: number } }>, words: (quote: string) => string) =>
    document.update(account, (doc) => {
      const claim = (c: Claim): Claim => {
        const quote = words(c.quote);
        return quote === c.quote ? c : { ...c, id: claimId(quote), quote, ...(c.correction ? { correction: words(c.correction) } : {}) };
      };
      const notes = { ...doc.notes };
      for (const [id, { parts, rev }] of renamed) {
        const entry = notes[id];
        if (!entry) continue;
        const passages = Object.fromEntries(Object.entries(entry.passages).map(([fp, p]) => [parts.get(fp) ?? fp, parts.has(fp) ? { ...p, claims: p.claims.map(claim) } : p]));
        notes[id] = { ...entry, ...(entry.read?.rev === rev.from ? { read: { ...entry.read, rev: rev.to } } : {}), passages };
      }
      return { ...doc, notes };
    });
  /** The person asks for all of it: what was left is open again. */
  const open = (account: string, id: string) =>
    document.update(account, (doc) => {
      const entry = doc.notes[id];
      if (!entry || !Object.values(entry.passages).some((p) => p.left)) return doc;
      return { ...doc, notes: { ...doc.notes, [id]: { ...entry, passages: Object.fromEntries(Object.entries(entry.passages).filter(([, p]) => !p.left)) } } };
    });
  const forget = (account: string, id: string) =>
    document.update(account, (doc) => {
      if (!Object.hasOwn(doc.notes, id)) return doc;
      const { [id]: _, ...notes } = doc.notes;
      return { ...doc, notes };
    });
  async function settings(account: string, next?: unknown): Promise<CheckSettings> {
    if (next === undefined) return (await document.read(account)).settings;
    const { facts, web, lookups } = (next ?? {}) as Partial<CheckSettings>;
    if ([facts, web, lookups].some((v) => v !== undefined && typeof v !== "boolean")) throw new Invalid("facts, web and lookups must be true or false.");
    return (
      await document.update(account, (doc) => ({
        ...doc,
        settings: { facts: facts ?? doc.settings.facts, web: web ?? doc.settings.web, lookups: lookups ?? doc.settings.lookups },
      }))
    ).settings;
  }
  /** How far the steps have come now. One whose worker died would look busy for ever (jobs.ts). */
  function steps({ read, check }: NoteEntry): Pick<NoteChecks, "read" | "check"> {
    const at = new Date(now()).getTime();
    const asOf = <P extends Progress>(step: P): P =>
      step.state === "running" && at - Date.parse(step.at) > RUN_MS ? { ...step, state: "failed", error: STOPPED } : step;
    return { ...(read ? { read: asOf(read) } : {}), ...(check ? { check: asOf(check) } : {}) };
  }
  const detail = async (account: string, id: string): Promise<NoteChecks> => {
    const entry = (await document.read(account)).notes[id] ?? { passages: {} };
    return { ...steps(entry), ...(Object.values(entry.passages).some((p) => p.left) ? { left: true } : {}), claims: claimsOf(entry) };
  };
  /** For the whole graph: a summary of each note, and what is disputed about each proposition. */
  async function overview(account: string) {
    const doc = await document.read(account);
    const checks: Record<string, CheckSummary> = {};
    const disputes: Record<string, Dispute[]> = {};
    for (const [note, entry] of Object.entries(doc.notes)) {
      const count: CheckSummary = { ...steps(entry), holds: 0, disputed: 0, unverified: 0 };
      for (const c of claimsOf(entry)) {
        if (c.verdict !== "disputed" || !c.dismissedAt) count[c.verdict]++;
        if (c.verdict !== "disputed") continue;
        for (const id of c.propositions)
          (disputes[id] ??= []).push({
            note,
            claim: c.quote,
            reason: c.reason,
            ...(c.correction ? { correction: c.correction } : {}),
            ...(c.dismissedAt ? { dismissed: true } : {}),
          });
      }
      checks[note] = count;
    }
    return { checks, disputes };
  }
  return { read: document.read, update: document.update, progress, store, dismiss, renameParts, open, forget, settings, detail, overview };
}
export type Checks = ReturnType<typeof createChecks>;
