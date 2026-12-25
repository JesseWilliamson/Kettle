import { json, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(async ({ account, input }) => {
  const { agents } = services();
  if (input.action === "create") return json(201, await agents.create(account, input.name, input.scope));
  if (input.action === "revoke") return { revoked: await agents.revoke(account, String(input.id || "")) };
  return { agents: await agents.list(account) };
});
