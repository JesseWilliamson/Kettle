// Imported notes as the graph lists them: a record for each file, worked out
// from the list of notes, the jobs, what has been read, and the graph itself.
import { atWork, type GraphSnapshot, type Job, type Source, type SourceStatus } from "../schema/graph";
import type { Progress } from "../schema/knowledge";
import { noteOrigin } from "../schema/notes";
import type { IndexEntry } from "./notes";

type Read = Record<string, { read?: Progress }>;
/** How far reading a file is. A job that ended later than the last reading failed before it could read. */
function state(id: string, jobs: Job[], read?: Progress): { status: SourceStatus; error?: string } {
  const job = jobs.find((j) => j.kind === "source" && j.target === id);
  if (job && atWork(job)) return { status: job.state === "queued" ? "queued" : "extracting" };
  if (job?.state === "failed" && job.updatedAt >= (read?.at ?? "")) return { status: "failed", error: job.error };
  if (!read) return { status: "queued" };
  if (read.state === "done") return { status: "done" };
  return read.state === "running" ? { status: "extracting" } : { status: "failed", error: read.error };
}
/** `waiting`: files from before notes were of one kind, which still have a record of their own. */
export function sourcesOf(index: IndexEntry[], { nodes, chains, jobs, waiting }: Pick<GraphSnapshot, "nodes" | "chains" | "jobs"> & { waiting: Source[] }, checks: Read): Source[] {
  const count = (all: { provenance: { source: string }[] }[]) => {
    const by = new Map<string, number>();
    for (const { provenance } of all) for (const source of new Set(provenance.map((p) => p.source))) by.set(source, (by.get(source) ?? 0) + 1);
    return by;
  };
  const [said, argued] = [count(nodes), count(chains)];
  const old = new Map(waiting.map((s) => [s.id, s]));
  return index.flatMap((n): Source[] => {
    if (!n.file) return [];
    const before = n.waiting && old.get(n.id);
    if (before) return [before];
    const origin = noteOrigin(n.id);
    const { status, error } = state(n.id, jobs, checks[n.id]?.read);
    const stats = { propositions: said.get(origin) ?? 0, chains: argued.get(origin) ?? 0, linked: 0 };
    return [
      {
        id: n.id,
        name: n.name,
        path: n.file.path,
        chars: n.chars,
        importedAt: n.file.importedAt,
        status: status === "failed" && stats.propositions ? "partial" : status,
        ...(error ? { error } : {}),
        ...(stats.propositions || stats.chains || status === "done" ? { stats } : {}),
        ...(n.file.pdf ? { pdf: n.file.pdf } : {}),
      },
    ];
  });
}
