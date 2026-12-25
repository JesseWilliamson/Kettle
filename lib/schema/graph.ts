// The knowledge graph as the API returns it: propositions joined by reasoning
// chains, the documents they came from, and the jobs reading those documents.
import { z } from "zod";

/** `chat:<id>` or `src:<id>`. */
export const Provenance = z.object({ source: z.string(), messageId: z.string().optional() });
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
});
export type Source = z.infer<typeof Source>;

export const JobState = z.enum(["queued", "running", "done", "failed"]);
export type JobState = z.infer<typeof JobState>;
export const Job = z.object({
  id: z.string(),
  kind: z.enum(["source", "chat"]),
  target: z.string(),
  state: JobState,
  createdAt: z.string(),
  updatedAt: z.string(),
  error: z.string().optional(),
});
export type Job = z.infer<typeof Job>;

export type GraphSnapshot = { nodes: Proposition[]; chains: Chain[]; sources: Source[]; jobs: Job[] };
export type NodeDetail = { node: Proposition; supports: Chain[]; supportedBy: Chain[] };
