import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(async ({ account }) => {
  const { chats } = services();
  const [list, totals] = await Promise.all([
    chats.list(account),
    // The list matters more than the figures.
    chats.totals(account).catch((e) => void console.error("totals", e?.message)),
  ]);
  return { chats: list, ...(totals ? { totals } : {}) };
});
