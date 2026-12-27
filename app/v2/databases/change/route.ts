import { message, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(
  async ({ account, input }) => (await services().changeDatabase(account, input)) ?? message(404, "This database was deleted."),
  // A file of 5,000 rows.
  { limit: 5 * 1024 * 1024 },
);
