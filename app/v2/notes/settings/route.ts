import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** What may be done with notes: `facts` and `web`. Without either it only reads them. */
export const POST = signedIn(({ account, input: { facts, web } }) =>
  services().checks.settings(account, facts === undefined && web === undefined ? undefined : { facts, web }),
);
