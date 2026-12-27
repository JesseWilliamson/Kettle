import { neon } from "@/lib/server/auth";
import { json, signedIn } from "@/lib/server/http";
import { originFor } from "@/lib/server/site";

export const POST = signedIn(async ({ request }) => {
  const origin = originFor(request.headers.get("host"));
  // The local site has no sign-in page to go back to.
  if (process.env.LOCAL_SITE === "1") return { location: origin + "/" };
  const { auth, cookies } = neon(request.headers);
  const { error } = await auth.signOut();
  return error ? json(503) : json(200, { location: origin + "/auth/login" }, cookies);
});
