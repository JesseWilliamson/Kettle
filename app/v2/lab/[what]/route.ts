// The calls of the drawing lab (cloud/LAB.md). They answer with prompts and the
// sources of drawings, so there are none but on one's own computer.
import { signedIn } from "@/lib/server/http";

export const POST = (request: Request, { params }: RouteContext<"/v2/lab/[what]">) =>
  process.env.NODE_ENV === "development"
    ? signedIn(
        async ({ account, input }) => {
          const lab = await import("@/lib/server/lab");
          switch ((await params).what) {
            case "contents":
              return lab.contents(account);
            case "draw":
              return { drawn: await lab.draw(input as Parameters<typeof lab.draw>[0]) };
            case "given":
              return lab.given();
            case "keep":
              return lab.keep(input.style);
            case "note":
              return lab.note(input.id, input.text);
          }
          return new Response(null, { status: 404 });
        },
        { limit: 8_000_000 },
      )(request)
    : new Response(null, { status: 404 });
