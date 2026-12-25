import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(
  async ({ account, input }) => {
    const { store, search } = services();
    const { revision } = await store.commit(account, input, "web");
    const { pending } = await search.catchUp(account, 6000).catch(() => ({ pending: -1 }));
    return { revision, pending };
  },
  { limit: 1048576 },
);
