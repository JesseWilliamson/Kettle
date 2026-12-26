// What a stored job says about now (cloud/GRAPH.md). A worker that dies can't
// say so, and its job would look busy for ever. So a job not heard from for
// longer than one can take reads as failed. That is worked out each time it is
// read and never stored: a worker that was only late shows as running again.
import { atWork, type Job, type Source } from "../schema/graph";

const MINUTE = 60 * 1000;
export const DAY = 24 * 60 * MINUTE;
/** A worker says when it starts, and has 15 minutes (cloud/stack.yaml). */
export const RUN_MS = 16 * MINUTE;
/** A job waits for a worker for an hour at most. */
const WAIT_MS = 65 * MINUTE;
/** Longer than any import takes: only the newest hundred jobs are kept, so a file's may be gone. */
const IMPORT_MS = 3 * 60 * MINUTE;
export const STOPPED = "It stopped before it was done.";

export const jobNow = (job: Job, now: number): Job =>
  atWork(job) && now - Date.parse(job.updatedAt) > (job.state === "queued" ? WAIT_MS : RUN_MS) ? { ...job, state: "failed", error: STOPPED } : job;

/** A file is only being read for as long as something reads it. `jobs`: as they
    are now, newest first. A job that is done has said how its file is before, so
    beside one a busy file is only a moment older. */
export function sourceNow(source: Source, jobs: Job[], now: number): Source {
  if (source.status !== "queued" && source.status !== "extracting") return source;
  const job = jobs.find((j) => j.kind === "source" && j.target === source.id);
  if (job && atWork(job)) return source;
  // One from before the file was imported again says nothing about it.
  const failed = job?.state === "failed" && job.updatedAt >= source.importedAt;
  if (!failed && now - Date.parse(source.importedAt) <= IMPORT_MS) return source;
  return { ...source, status: source.stats?.propositions ? "partial" : "failed", error: (failed && job.error) || STOPPED };
}

/** The ones a page follows: what is at work, and what ended lately. What went
    wrong, also in only a part of a job, can be tried again for a day. */
export const recent = (jobs: Job[], now: number) =>
  jobs.filter((j) => atWork(j) || now - Date.parse(j.updatedAt) < (j.state === "failed" || j.error ? DAY : 10 * MINUTE));
