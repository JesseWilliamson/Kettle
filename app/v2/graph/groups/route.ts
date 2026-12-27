import { Invalid } from "@/lib/server/errors";
import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";
import { FEWEST } from "@/lib/schema/groups";

/** Changes the groups of the graph, one thing at a time, and starts the sorting or finding this asks for. */
export const POST = signedIn(
  async ({ account, input }) => {
    const { graph, groups, startJob, startSorting } = services();
    const { nodes } = await graph.read(account);
    let job;
    if (input.save) await groups.save(account, input.save);
    else if (input.remove) await groups.remove(account, input.remove);
    else if (input.take) await groups.take(account, input.take);
    else if (input.find) {
      if (Object.keys(nodes).length < FEWEST) throw new Invalid("There are too few propositions to group yet.");
      job = await startJob(account, "groups", "find", { reuse: true });
    } else if (!input.sort) throw new Invalid("Say what to do with the groups.");
    if (input.save || input.take || input.sort) job = await startSorting(account, nodes);
    return { groups: await groups.view(account, nodes), job: job ?? null };
  },
  { limit: 32 * 1024 },
);
