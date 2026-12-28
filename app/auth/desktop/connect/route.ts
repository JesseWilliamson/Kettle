// The click on "Connect" (components/auth/connect.tsx): a code for the computer
// that asked. Only from a browser where the person is signed in themselves: a
// computer that is connected can't connect others.
import { ConnectRequest } from "@/lib/schema/desktop-link";
import { displayName } from "@/lib/server/auth";
import { desktopAccess } from "@/lib/server/desktop-access";
import { Invalid } from "@/lib/server/errors";
import { json, signedIn } from "@/lib/server/http";

export const POST = signedIn(async ({ account, email, name, desktop, input }) => {
  if (desktop) return json(403);
  const asked = ConnectRequest.safeParse(input);
  if (!asked.success) throw new Invalid("This address isn’t complete. Start again in the app.");
  return { code: await desktopAccess().offer({ account, email, name: displayName({ name, email }) }, asked.data) };
});
