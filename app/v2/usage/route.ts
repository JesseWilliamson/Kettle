import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(async ({ account }) => {
  const { store, agents, attachments, usage } = services();
  const [{ manifest }, bytes] = await Promise.all([store.loadManifest(account), attachments.bytes(account)]);
  const summary = await usage.summary(account, { manifest, agents: (await agents.list(account)).length });
  // Drawings and files in chats take up storage too.
  return { ...summary, storage: { ...summary.storage, bytes: summary.storage.bytes + bytes } };
});
