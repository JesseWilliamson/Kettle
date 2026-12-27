import { message, signedIn } from "@/lib/server/http";
import { MAX_BODY } from "@/lib/server/pictures";
import { securityHeaders } from "@/lib/server/site";
import { services } from "@/lib/server/services";

/** Keeps a picture or drawing of a note when there is `data`; otherwise gives it back, or with `scene` what the whiteboard goes on with. */
export const POST = signedIn(
  async ({ account, input: { id, data, drawing, scene } }) => {
    const { pictures } = services();
    if (data !== undefined) return pictures.save(account, { id, data, drawing });
    const found = await pictures.read(account, id, scene === true);
    if (!found) return message(404, "No such picture.");
    return new Response(new Uint8Array(found.bytes), { headers: { ...securityHeaders, "content-type": found.type, "x-content-type-options": "nosniff" } });
  },
  { limit: MAX_BODY },
);
