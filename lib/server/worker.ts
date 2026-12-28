import { explainExtraction } from "./extract";
import { JobKind, type Job } from "@/lib/schema/graph";
import { services, type Services } from "./services";

// Extraction jobs (cloud/GRAPH.md), invoked asynchronously with { account, job }
// by the API, the chat function and itself: a long note or chat continues in a
// fresh invocation with what isn't read yet. Never throws,
// so Lambda does not retry a job that already spent money.
const RESERVE_MS = 4 * 60 * 1000;
type WorkerEvent = { account?: string; job?: Job };
type Context = { getRemainingTimeInMillis?: () => number };
export const worker = (event?: WorkerEvent, context?: Context) => work(services(), event, context);
/** With the services the job was made with, where a process can have others by the time it runs (desktop/). */
export async function work(its: Services, event?: WorkerEvent, context?: Context) {
  const { account, job } = event || {};
  if (!account || !/^[a-f0-9]{64}$/.test(account) || typeof job?.id !== "string" || !JobKind.safeParse(job.kind).success) {
    console.error("worker: invalid event");
    return { ok: false };
  }
  const { graph, chats, notes, extraction, reader, checker, checks, memory, groups, enqueue, startJob, startSorting } = its;
  const checkFacts = async (account: string, id: string) => {
    if ((await checks.settings(account)).facts) await startJob(account, "check", id, { reuse: true });
  };
  // Beside what the job was for: that it can't start is no failure of the job.
  const sortNew = () => startSorting(account).catch((e) => console.error("groups", e?.name, e?.message));
  const left = context?.getRemainingTimeInMillis?.() ?? Infinity;
  const until = Number.isFinite(left) ? Date.now() + left - RESERVE_MS : Infinity;
  const control = new AbortController();
  const timer = Number.isFinite(left) ? setTimeout(() => control.abort(), Math.max(0, left - 20000)) : null;
  try {
    await graph.jobs.update(account, job.id, { state: "running", error: null });
    if (job.kind === "memory") {
      await memory.backfill(account, { chats, nodes: (await graph.read(account)).nodes });
      await graph.jobs.update(account, job.id, { state: "done" });
      return { ok: true };
    }
    if (job.kind === "groups") {
      const { more, error } = await groups[job.target === "find" ? "find" : "sort"](account, control.signal, { until });
      // It goes on in a fresh invocation. The topics are found by then.
      if (more) await enqueue(account, { ...job, target: "sort" });
      else {
        await graph.jobs.update(account, job.id, { state: error ? "failed" : "done", error: error ?? null });
        // What was added as this job ended was handed to it too late.
        if (!error) await startSorting(account);
      }
      return { ok: !error };
    }
    if (job.kind !== "chat") {
      await notes.prepare(account, job.target);
      const agent = job.kind === "check" ? checker.check : reader.read;
      const { more, error } = await agent(account, job.target, control.signal, { until });
      if (more) {
        await enqueue(account, job);
        return { ok: true, next: 0 };
      }
      // Reading comes first, so that a check knows which propositions the claims
      // became. The check starts before this job ends: a page that follows the
      // jobs then always sees one at work.
      if (job.kind !== "check") {
        await checkFacts(account, job.target);
        await sortNew();
      }
      await graph.jobs.update(account, job.id, { state: error ? "failed" : "done", error: error ?? null });
      return { ok: !error };
    }
    const stats = await extraction.extractChat(account, job.target, control.signal, { until });
    // Unread answers continue in a fresh invocation, unless a part failed:
    // it would be read first again.
    if (stats.next !== null && !stats.failed) {
      await enqueue(account, job);
      return { ok: true, next: stats.next };
    }
    const state = stats.failed && !stats.processed ? "failed" : "done";
    if (stats.processed) await sortNew();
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
    return { ok: false };
  } finally {
    clearTimeout(timer ?? undefined);
  }
}
