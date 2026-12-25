import { explainExtraction } from "../../cloud/extract.mjs";
import type { Job } from "@/lib/schema/graph";
import { services } from "./services";

// Extraction jobs (cloud/GRAPH.md), invoked asynchronously with { account, job }
// by the API, the chat function and itself: a long source continues in a
// fresh invocation from the part where the last one stopped. Never throws,
// so Lambda does not retry a job that already spent money.
const RESERVE_MS = 4 * 60 * 1000;
type WorkerEvent = { account?: string; job?: Job; from?: number };
type Context = { getRemainingTimeInMillis?: () => number };
export async function worker(event?: WorkerEvent, context?: Context) {
  const { account, job, from } = event || {};
  if (!account || !/^[a-f0-9]{64}$/.test(account) || typeof job?.id !== "string" || !["source", "chat"].includes(job.kind)) {
    console.error("worker: invalid event");
    return { ok: false };
  }
  const { graph, extraction, enqueue, startJob } = services();
  const left = context?.getRemainingTimeInMillis?.() ?? Infinity;
  const until = Number.isFinite(left) ? Date.now() + left - RESERVE_MS : Infinity;
  const control = new AbortController();
  const timer = Number.isFinite(left) ? setTimeout(() => control.abort(), Math.max(0, left - 20000)) : null;
  try {
    await graph.jobs.update(account, job.id, { state: "running", error: null });
    if (job.kind === "source") {
      const stats = await extraction.extractSource(account, job.target, control.signal, {
        from: Number.isSafeInteger(from) && from! > 0 ? from : 0,
        until,
      });
      if (stats.next !== null && !stats.gone) {
        await enqueue(account, job, { from: stats.next });
        return { ok: true, next: stats.next };
      }
      const state = stats.failed && !stats.processed ? "failed" : "done";
      await graph.jobs.update(account, job.id, { state, error: stats.gone ? "The source was removed or imported again." : (stats.error ?? null) });
      return { ok: state === "done", stats };
    }
    const stats = await extraction.extractChat(account, job.target, control.signal, { until });
    // Unread answers continue in a fresh invocation, unless a part failed:
    // it would be read first again.
    if (stats.next !== null && !stats.failed) {
      await enqueue(account, job);
      return { ok: true, next: stats.next };
    }
    const state = stats.failed && !stats.processed ? "failed" : "done";
    await graph.jobs.update(account, job.id, { state, error: stats.error ?? null });
    // An answer assessed while this job ran was handed to it, perhaps after it
    // had read the chat. The job no longer counts as active, so this is a new one.
    if (!stats.failed && (await extraction.uncovered(account, job.target).catch(() => 0)))
      await startJob(account, "chat", job.target, { reuse: true });
    return { ok: state === "done", stats };
  } catch (e: any) {
    console.error("worker", job.kind, e?.name, e?.status, e?.message);
    const message = explainExtraction(e, control.signal);
    await graph.jobs.update(account, job.id, { state: "failed", error: message }).catch(() => {});
    // A source is never left looking busy after its job ended.
    if (job.kind === "source") {
      const source = (await graph.read(account).catch(() => null))?.sources[job.target];
      if (source && (source.status === "queued" || source.status === "extracting"))
        await graph
          .upsertSource(account, { ...source, status: source.stats?.propositions ? "partial" : "failed", error: message })
          .catch(() => {});
    }
    return { ok: false };
  } finally {
    clearTimeout(timer ?? undefined);
  }
}
