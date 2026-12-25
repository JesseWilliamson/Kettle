import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(async ({ account }) => {
  const { store, agents, usage } = services();
  const { manifest } = await store.loadManifest(account);
  return usage.summary(account, { manifest, agents: (await agents.list(account)).length });
});
