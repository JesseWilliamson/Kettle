import { signedIn } from "@/lib/server/http";
import { recent } from "@/lib/server/jobs";
import { services } from "@/lib/server/services";

/** What works in the background, for a page that follows it: one small read, unlike the whole graph. */
export const POST = signedIn(async ({ account }) => ({ jobs: recent(await services().graph.jobs.list(account), Date.now()) }));
