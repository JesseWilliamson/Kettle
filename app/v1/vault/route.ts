import { json, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";
import { vault } from "@/lib/server/vault";

export const POST = signedIn(async ({ account, input, request }) => {
  // Once an account moves to per-note storage the legacy snapshot is
  // read-only, so an outdated tab cannot publish changes nobody will see.
  if (input.action === "write" && (await services().store.exists(account))) return json(410);
  return vault(request.headers.get("x-slate-token"), account, input);
});
