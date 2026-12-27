// What the teacher had looked up on the web for a reply (lib/server/lookups.ts).
import { z } from "zod";

/** A web page that a reply rests on, placed by [[w_…]] in the text. */
export const Source = z.object({
  id: z.string(),
  /** Plain text. */
  title: z.string(),
  /** http or https only. */
  url: z.string(),
  /** Its host, without "www.". */
  site: z.string(),
});
export type Source = z.infer<typeof Source>;

/** Something is being looked up; or, with `sources`, that is over. Without any in it, nothing was found. */
export const LookupEvent = z.object({ type: z.literal("lookup"), question: z.string(), sources: z.array(Source).optional() });
