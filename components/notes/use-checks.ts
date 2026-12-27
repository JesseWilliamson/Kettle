// What a check of the note's facts found, for the marks in its text and the panel.
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { toast } from "@/components/toaster";
import { api, failure, type Claim, type NoteChecks } from "@/lib/api";
import { loadGraph, useApp } from "@/lib/store";

export function useChecks(id: string, text: string, stored: boolean) {
  const summary = useApp((s) => s.graph?.checks?.[id]);
  const [found, setFound] = useState<NoteChecks>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const version = JSON.stringify(summary ?? null);
  useEffect(() => {
    if (!stored) return;
    let current = true;
    api.noteChecks(id).then(
      (found) => current && (setFound(found), setError("")),
      (e) => current && setError(failure(e, "Couldn’t load the fact check.")),
    );
    return () => void (current = false);
  }, [id, stored, version, attempt]);
  // A claim that was edited away waits for the next check without its result.
  const later = useDeferredValue(text);
  const claims = useMemo(() => (found?.claims ?? []).filter((c) => later.includes(c.quote)), [found, later]);
  async function dismiss(claim: Claim, dismissed: boolean) {
    const mark = (dismissed: boolean) =>
      setFound((f) => f && { ...f, claims: f.claims.map((c) => (c.id === claim.id ? { ...c, dismissedAt: dismissed ? new Date().toISOString() : undefined } : c)) });
    mark(dismissed);
    try {
      await api.dismissClaim(id, claim.id, dismissed);
      void loadGraph();
    } catch (e) {
      mark(!dismissed);
      toast("Couldn’t save that. " + failure(e), { tone: "error" });
    }
  }
  return { found, claims, error, dismiss, retry: () => setAttempt((n) => n + 1), disputed: claims.filter((c) => c.verdict === "disputed" && !c.dismissedAt) };
}
export type Checks = ReturnType<typeof useChecks>;
