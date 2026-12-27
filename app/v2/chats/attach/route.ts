import { MAX_UPLOAD } from "@/lib/server/attachments";
import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** Takes in a file for a message that isn't sent yet: `kind` and what is in it.
    `to` with `page`: the picture of a page of a PDF. `drop`: takes one off again. */
export const POST = signedIn(
  async ({ account, input }) => {
    const { attachments } = services();
    if (input.drop !== undefined) await attachments.drop(account, input.drop);
    else if (input.to !== undefined) await attachments.addPage(account, input.to, input.page, input.picture);
    else return attachments.add(account, input);
    return { ok: true };
  },
  { limit: MAX_UPLOAD },
);
