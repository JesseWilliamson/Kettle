// The knowledge graph as the API returns it: propositions joined by reasoning
// chains, the documents they came from, and the jobs reading those documents.
import { z } from "zod";
import type { Topic } from "./groups";
import type { CheckSummary, Dispute, Recall } from "./knowledge";
import type { NoteSummary } from "./notes";
import type { Review } from "./review";

/** Where something came from: `chat:<id>` (an answer; `messageId` holds its
    question), `note:<id>` (a note written here) or `src:<id>` (an imported one).
    `part` is the fingerprint of the passage it was read from. `how` marks a
    chat in which the person did not show that they understand it, with when:
    it came up as a gap in what they know, or it was explained to them.
    `page` is the page of an imported PDF that says it. */
export const Provenance = z.object({
  source: z.string(),
  messageId: z.string().optional(),
  part: z.string().optional(),
  how: z.enum(["gap", "told"]).optional(),
  at: z.string().optional(),
  page: z.number().optional(),
});
export type Provenance = z.infer<typeof Provenance>;

export const Proposition = z.object({
  id: z.string(),
  name: z.string(),
  statement: z.string(),
  aliases: z.array(z.string()),
  createdAt: z.string(),
  provenance: z.array(Provenance),
});
export type Proposition = z.infer<typeof Proposition>;

/** Premises that together support a conclusion. */
export const Chain = z.object({
  id: z.string(),
  premises: z.array(z.string()),
  conclusion: z.string(),
  createdAt: z.string(),
  provenance: z.array(Provenance),
});
export type Chain = z.infer<typeof Chain>;

export const SourceStatus = z.enum(["queued", "extracting", "done", "partial", "failed"]);
export type SourceStatus = z.infer<typeof SourceStatus>;
export const Source = z.object({
  id: z.string(),
  name: z.string(),
  path: z.string(),
  chars: z.number(),
  importedAt: z.string(),
  status: SourceStatus,
  error: z.string().optional(),
  stats: z.object({ propositions: z.number(), chains: z.number(), linked: z.number() }).optional(),
  /** Only for a PDF. Its text says where each page begins (lib/pdf/pages.ts), and
      may hold only some of its `pages`. `hash` tells the same file from another
      of its name. `lost`: pages whose formulas or pictures couldn't be written down. */
  pdf: z.object({ hash: z.string(), pages: z.number(), lost: z.array(z.number()).optional() }).optional(),
});
export type Source = z.infer<typeof Source>;

export const JobState = z.enum(["queued", "running", "done", "failed"]);
export type JobState = z.infer<typeof JobState>;
export const JobKind = z.enum(["source", "chat", "note", "check", "memory", "groups"]);
export const Job = z.object({
  id: z.string(),
  /** source: read an imported note. note: read one written here. chat: read
      answers. check: check a note's facts. memory: grade the answers of old chats.
      groups: "find" topics, or "sort" propositions into those there are. */
  kind: JobKind,
  target: z.string(),
  state: JobState,
  createdAt: z.string(),
  updatedAt: z.string(),
  error: z.string().optional(),
});
export type Job = z.infer<typeof Job>;
/** Waiting for a worker, or in the hands of one. */
export const atWork = ({ state }: Pick<Job, "state">) => state === "queued" || state === "running";

/** What is known about propositions and notes beside the graph itself, by id. */
export type Knowledge = {
  recall: Record<string, Recall>;
  disputes: Record<string, Dispute[]>;
  checks: Record<string, CheckSummary>;
};
export type GraphSnapshot = {
  nodes: Proposition[];
  chains: Chain[];
  sources: Source[];
  jobs: Job[];
  /** Notes written here. */
  notes?: NoteSummary[];
  /** Topics that propositions belong to. */
  groups?: Topic[];
  /** How far today's review is. */
  review?: Review;
} & Partial<Knowledge>;
export type NodeDetail = { node: Proposition; supports: Chain[]; supportedBy: Chain[] };
