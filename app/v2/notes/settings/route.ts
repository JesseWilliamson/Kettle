import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** What may be done with notes, `facts` and `web`, and whether the teacher may
    look things up, `lookups`. Without any of them it only reads them. */
export const POST = signedIn(({ account, input: { facts, web, lookups } }) =>
  services().checks.settings(account, [facts, web, lookups].every((v) => v === undefined) ? undefined : { facts, web, lookups }),
);
