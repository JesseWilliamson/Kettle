// What Settings asks the app on one's own computer: its models (lib/server/desktop)
// and everything as one file. The web app has none of it.
import { signedIn } from "@/lib/server/http";

/** As large as everything somebody has. */
const LARGEST = 2 ** 30;

export const POST = (request: Request, { params }: RouteContext<"/v2/desktop/[what]">) =>
  process.env.DESKTOP_SITE === "1"
    ? signedIn(
        async ({ input }) => {
          const { desk, setBudget } = await import("@/lib/server/desktop/start");
          const it = desk();
          switch ((await params).what) {
            case "state":
              return it.state();
            case "test":
              return it.test(input);
            case "connect":
              await it.connect(input);
              return it.state();
            case "remove":
              await it.remove(input.id);
              return it.state();
            case "adapter":
              await it.adapter(input.agent);
              return it.state();
            case "set":
              it.set(input);
              setBudget(it.budgetUsd);
              return it.state();
            case "export":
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
    return json(200, imported(file));
  } catch (e) {
    const said = explained(e);
    if (said) return said;
    console.error("import", (e as Error)?.name);
    return json(500, { error: "The file couldn’t be imported, so nothing was changed." });
  }
};
