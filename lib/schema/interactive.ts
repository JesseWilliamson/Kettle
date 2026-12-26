// Interactive pages (cloud/INTERACTIVE.md), as both sides see them.
import { z } from "zod";

export type Value = number | string | boolean;
/** What a page reports: its controls and the values it computes. */
export type PageState = Record<string, Value>;

/** What the browser may see. Facts and checks could answer an open question. */
export type PublicInteractive = InteractiveRef & { html: string; state?: PageState; vote?: Vote };
const id = z.string().regex(/^i_[0-9A-Za-z]{12}$/);
/** On a stored reply. */
export const InteractiveRef = z.object({ id, version: z.number(), title: z.string(), kind: z.literal("page") });
export type InteractiveRef = z.infer<typeof InteractiveRef>;
export const Stage = z.enum(["building", "checking", "repairing", "ready", "failed"]);
export type Stage = z.infer<typeof Stage>;
/** How a page is coming along. `version` comes with "ready". */
export const InteractiveEvent = z.object({ type: z.literal("interactive"), id, title: z.string(), state: Stage, version: z.number().optional() });
export type InteractiveEvent = z.infer<typeof InteractiveEvent>;
/** Sent with a chat turn for each page the learner has used since the last one. */
export type UsedInteractive = { id: string; version: number; state: PageState; error?: string };

export type Vote = 1 | -1 | 0;
export const REASONS = ["confusing", "wrong", "broken", "not my style"] as const;
export type Reason = (typeof REASONS)[number];
