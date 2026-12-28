import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** The words somebody has met of a language, after a change when one is given. A whole list of them comes at once (MOST_ADDED). */
export const POST = signedIn(
  async ({ account, input }) => {
    const { words } = services();
    return input.change === undefined ? words.list(account, input.lang) : words.change(account, input.lang, input.change);
  },
  { limit: 256 * 1024 },
);
