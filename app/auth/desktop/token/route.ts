// The desktop app exchanges the code that the browser brought it. Nobody is signed
// in here: the code, and the secret behind the challenge it was made for, say who.
import { mayUse } from "@/lib/server/auth";
import { desktopAccess } from "@/lib/server/desktop-access";
import { body, explained, json, open } from "@/lib/server/http";

export const POST = open(async (request) => {
  const input = await body(request);
  if (!input) return json(413);
  try {
    return json(200, await desktopAccess().exchange(input, mayUse));
  } catch (e) {
    const said = explained(e);
    if (said) return said;
    throw e;
  }
});
