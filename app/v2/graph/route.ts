import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(async ({ account }) => {
  const { graph, groups, notes, knowledge, upkeep } = services();
  const { backfilled, ...known } = await knowledge.read(account);
  await upkeep(account, { backfilled }).catch((e) => console.error("upkeep", e?.name, e?.message));
  const [snapshot, written] = await Promise.all([graph.snapshot(account), notes.list(account)]);
  const topics = await groups.view(account, Object.fromEntries(snapshot.nodes.map((n) => [n.id, n])));
  return { ...snapshot, notes: written, groups: topics, ...known };
});
