import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";
import { voiceUsed } from "@/lib/server/usage";

/** What the page used of its passes. It says so with the next pass it asks for,
    or here when it needs none. */
export const POST = signedIn(
  async ({ account, input }) => {
    const used = voiceUsed(input.used);
    if (used.length) await services().usage.settleVoice(account, used);
    return { ok: true };
  },
  { limit: 16_384 },
);
