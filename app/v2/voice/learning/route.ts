import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** The languages being learnt, after a change when one is given. Choosing a voice
    of ElevenLabs' library adds it to the account there. */
export const POST = signedIn(async ({ account, input }) => {
  const { voices } = services();
  return { learning: await (input.change === undefined ? voices.learning(account) : voices.learn(account, input.change)) };
});
