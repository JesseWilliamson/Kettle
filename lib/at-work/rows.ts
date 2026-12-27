// The rows of the list at the bottom of the sidebar: which agents are at work
// and on what, and when a row comes and goes. Only what is known is said: the
// pages of a PDF are counted, but nobody knows how long a job takes.
import { plural } from "@/lib/format";
import type { Target } from "@/lib/route-path";
import { atWork, type Job } from "@/lib/schema/graph";

export type Row = {
  /** The same for as long as it is the same agent on the same kind of work. */
  key: string;
  /** Its place in the list. Those that come and go most are at the top, away from the edge the list stands on. */
  rank: number;
  agent: string;
  state: "working" | "waiting" | "done" | "failed";
  /** A few words, in lower case: they follow the agent's name. */
  doing: string;
  /** The title of the chat or note, or how many there are. */
  on: string;
  to: Target;
  /** Why it failed. */
  why?: string;
  /** For the teacher: the chat. */
  chat?: string;
  /** For the researcher: the chat it helps in. */
  helps?: string;
  /** For the others: the jobs the row stands for. A PDF that is read in this browser has none. */
  jobs?: Job[];
};
/** The PDF that is being read, and the last one that couldn't be. */
export type Pdf = { reading?: { name: string; doing: string }; failed?: { name: string; why: string } };
export type Reply = { chat: string; title: string; doing: string; /** The question that is looked up for it. */ lookup?: string };

const DAY = 24 * 60 * 60 * 1000;
/** One row for each: an import of a hundred files is still one agent at work. */
const groups = [
  { kinds: ["chat"], agent: "Graph builder", doing: "reading answers", one: "chat", all: { view: "library", tab: "chats" } },
  { kinds: ["source", "note"], agent: "Graph builder", doing: "reading", one: "note", all: { view: "library", tab: "notes" } },
  { kinds: ["check"], agent: "Fact checker", doing: "checking claims", one: "note", all: { view: "library", tab: "notes" } },
  { kinds: ["memory"], agent: "Review planner", doing: "catching up", one: "", all: { view: "graph" } },
  { kinds: ["groups"], agent: "Topic finder", doing: "grouping", one: "", all: { view: "graph" } },
] satisfies { kinds: Job["kind"][]; agent: string; doing: string; one: string; all: Target }[];

const place = ({ kind, target }: Job): Target =>
  kind === "chat" ? { view: "chat", chatId: target } : kind === "memory" || kind === "groups" ? { view: "graph" } : { view: "note", noteId: target };
/** Part of a job can fail: it is done then, and says what went wrong. */
export const broke = (job: Job) => job.state === "failed" || (job.state === "done" && !!job.error);

export function rowsOf({
  replies,
  lost,
  pdf = {},
  jobs,
  name,
  away,
  now,
}: {
  /** Replies being written. */
  replies: Reply[];
  /** Replies that failed in a chat that wasn't open. */
  lost: (Pick<Reply, "chat" | "title"> & { why: string })[];
  pdf?: Pdf;
  /** Newest first. */
  jobs: Job[];
  /** What a job works on, or undefined when that is gone. */
  name: (job: Job) => string | undefined;
  /** Jobs whose failure was put away. */
  away: string[];
  now: number;
}): Row[] {
  const seen = new Set<string>();
  const latest = jobs.filter((job) => {
    const key = job.kind + job.target;
    return !seen.has(key) && !!seen.add(key) && name(job) !== undefined;
  });
  const teacher = { agent: "Teacher", rank: 0 };
  const rows: Row[] = replies.flatMap(({ chat, title, doing, lookup }): Row[] => {
    const to: Target = { view: "chat", chatId: chat };
    return [
      ...(lookup ? [{ key: "lookup:" + chat, rank: -1, agent: "Researcher", state: "working" as const, doing: "looking up", on: lookup, to, helps: chat }] : []),
      { ...teacher, key: "reply:" + chat, state: "working", doing, on: title, to, chat },
    ];
  });
  const failed: Row[] = lost.map(({ chat, title, why }) => ({
    ...teacher, rank: groups.length + 1, key: "lost:" + chat, state: "failed", doing: "couldn’t reply", on: title, to: { view: "chat", chatId: chat }, why, chat,
  }));
  const reader = { agent: "PDF reader", to: { view: "library" } as const };
  if (pdf.reading) rows.push({ ...reader, key: "pdf", rank: 0.5, state: "working", doing: pdf.reading.doing, on: pdf.reading.name });
  if (pdf.failed) failed.push({ ...reader, key: "pdf-failed", rank: groups.length + 1, state: "failed", doing: "stopped", on: pdf.failed.name, why: pdf.failed.why });
  groups.forEach(({ kinds, agent, doing, one, all }, i) => {
    const mine = latest.filter((j) => (kinds as string[]).includes(j.kind));
    const row = (jobs: Job[], n = jobs.length) => ({ agent, jobs, on: jobs.length === 1 || !one ? name(jobs[0])! : plural(n, one), to: jobs.length === 1 ? place(jobs[0]) : all });
    const active = mine.filter(atWork);
    const running = active.filter((j) => j.state === "running").length;
    const waiting = active.length - running;
    if (active.length)
      rows.push({
        ...row(active, running || waiting),
        ...(one && active.length > 1 && running && waiting ? { on: plural(running, one) + ", " + waiting.toLocaleString() + " waiting" } : {}),
        key: kinds[0], rank: i + 1, state: running ? "working" : "waiting", doing: running ? doing : "waiting",
      });
    const broken = mine.filter((j) => broke(j) && now - Date.parse(j.updatedAt) < DAY && !away.includes(j.id));
    const reasons = new Set(broken.map((j) => j.error));
    if (broken.length)
      failed.push({
        ...row(broken), key: kinds[0] + "-failed", rank: groups.length + 1, state: "failed", doing: "stopped",
        ...(reasons.size === 1 ? { why: broken[0].error || "Something went wrong." } : {}),
      });
  });
  return [...rows, ...failed];
}

// Coming and going ----------------------------------------------------------
export type Shown = Row & {
  /** From when it shows. */
  from: number;
  /** When it starts to leave. */
  until?: number;
};
/** Work that is over sooner never shows, so nothing flickers by. */
const DELAY = { working: 600, waiting: 1500, done: 0, failed: 0 };
/** How long finished work stays, checked off. */
const CHECKED = 1500;
/** How long a row takes to fold away. */
export const LEAVING = 200;

/** The rows after `shown`, now that there are `rows`. `well`: whether what a row stood for ended well. */
export function settle(shown: Shown[], rows: Row[], now: number, well: (row: Row) => boolean): Shown[] {
  const coming = new Map(rows.map((row) => [row.key, row]));
  const next = shown.flatMap((old): Shown[] => {
    const row = coming.get(old.key);
    coming.delete(old.key);
    if (row) return [{ ...row, from: Math.min(old.from, now + DELAY[row.state]) }];
    if (old.until !== undefined) return old.until + LEAVING > now ? [old] : [];
    if (old.from > now) return [];
    return [old.state !== "failed" && well(old) ? { ...old, state: "done", doing: "done", until: now + CHECKED } : { ...old, until: now }];
  });
  for (const row of coming.values()) next.push({ ...row, from: now + DELAY[row.state] });
  return next.sort((a, b) => a.rank - b.rank);
}
/** When the rows next change by themselves. */
export function wake(shown: Shown[], now: number) {
  const times = shown.flatMap(({ from, until }) => [from, ...(until === undefined ? [] : [until, until + LEAVING])]).filter((t) => t > now);
  return times.length ? Math.min(...times) : undefined;
}
