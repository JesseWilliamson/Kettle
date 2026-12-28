// The desktop app on somebody's account, and the computers that are connected to it.
import { type DesktopLink, type OutOfDate, STORAGE } from "@/lib/schema/desktop-link";
import { displayName } from "@/lib/server/auth";
import { desktopAccess } from "@/lib/server/desktop-access";
import { accountAccess } from "@/lib/server/desktop-access-aws";
import { Invalid } from "@/lib/server/errors";
import { json, signedIn } from "@/lib/server/http";
import { interactiveUrl, otherModels, voiceHost } from "@/lib/server/site";

export const POST = signedIn(async ({ account, email, name, desktop, input }) => {
  switch (input.action) {
    case "list":
      return { computers: await desktopAccess().list(account, desktop) };
    case "remove":
      return { removed: await desktopAccess().remove(account, input.id) };
    case "open": {
      // Credentials are for the app's own server, never for a page.
      if (!desktop) return json(403);
      if (input.storage !== STORAGE) return json(409, { error: "Update Learnbetter to use models of your own with your account.", update: true } satisfies OutOfDate);
      return {
        account,
        email,
        name: displayName({ name, email }),
        voice: voiceHost(),
        models: otherModels(),
        interactive: interactiveUrl(),
        ...(await accountAccess(account, desktop)),
      } satisfies DesktopLink;
    }
  }
  throw new Invalid("No such action.");
});
