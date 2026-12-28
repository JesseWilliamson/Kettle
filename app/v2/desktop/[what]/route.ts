// What Settings asks the app on one's own computer: its models (lib/server/desktop)
// and everything as one file. The web app has none of it.
import { Invalid } from "@/lib/server/errors";
import { signedIn } from "@/lib/server/http";

const HERE_ONLY = "This is about what is on your computer. Log out first.";
/** As large as everything somebody has. */
const LARGEST = 2 ** 30;

export const POST = (request: Request, { params }: RouteContext<"/v2/desktop/[what]">) =>
  process.env.DESKTOP_SITE === "1"
    ? signedIn(
        async ({ input }) => {
          const { desk, link, setBudget, spent } = await import("@/lib/server/desktop/start");
          const [it, account] = [desk(), link()];
          const state = async () => ({ ...(await it.state()), spentUsd: await spent() });
          switch ((await params).what) {
            case "state":
              return state();
            case "test":
              return it.test(input);
            case "connect":
              await it.connect(input);
              return state();
            case "remove":
              await it.remove(input.id);
              return state();
            case "adapter":
              await it.adapter(input.agent);
              return state();
            case "set":
              it.set(input);
              setBudget(it.budgetUsd);
              return state();
            case "sign-in":
              return account.signIn(input.store);
            case "again":
              return account.again();
            case "signing-in":
              return account.signingIn();
            case "cancel":
              await account.cancel();
              return account.signingIn();
            case "enter":
              return account.enter();
            case "manage":
              account.manage();
              return {};
            case "sign-out":
              return account.signOut();
            case "export":
              if (account.session) throw new Invalid(HERE_ONLY);
              return new Response(await (await import("@/lib/server/desktop/archive")).exported(), { headers: { "content-type": "application/zip" } });
          }
          return new Response(null, { status: 404 });
        },
        { limit: 16_384 },
      )(request)
    : new Response(null, { status: 404 });

/** The file of an import, as it is. */
export const PUT = async (request: Request, { params }: RouteContext<"/v2/desktop/[what]">) => {
  if (process.env.DESKTOP_SITE !== "1" || (await params).what !== "import") return new Response(null, { status: 404 });
  const { imported } = await import("@/lib/server/desktop/archive");
  const { explained, json } = await import("@/lib/server/http");
  const file = new Uint8Array(await request.arrayBuffer());
  if (file.length > LARGEST) return json(413, { error: "This file is too large." });
  try {
    if ((await import("@/lib/server/desktop/start")).link().session) throw new Invalid(HERE_ONLY);
    return json(200, imported(file));
  } catch (e) {
    const said = explained(e);
    if (said) return said;
    console.error("import", (e as Error)?.name);
    return json(500, { error: "The file couldn’t be imported, so nothing was changed." });
  }
};
