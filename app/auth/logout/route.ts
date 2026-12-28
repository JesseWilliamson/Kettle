import { neon } from "@/lib/server/auth";
import { desktopAccess } from "@/lib/server/desktop-access";
import { json, signedIn } from "@/lib/server/http";
import { originFor } from "@/lib/server/site";

export const POST = signedIn(async ({ account, desktop, request }) => {
  const origin = originFor(request.headers.get("host"));
  // The desktop app has no session, but a token of its own, which ends here.
  if (desktop) {
    await desktopAccess().remove(account, desktop);
    return { location: origin + "/auth/login" };
  }
  // The local site has no sign-in page to go back to.
  if (process.env.LOCAL_SITE === "1") return { location: origin + "/" };
  const { auth, cookies } = neon(request.headers);
  const { error } = await auth.signOut();
  return error ? json(503) : json(200, { location: origin + "/auth/login" }, cookies);
});
