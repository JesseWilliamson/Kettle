// The desktop app signed in to an account: proxy.ts brings the page's requests
// here, and they go on to Learnbetter's site. The web app has none of it.
import { open } from "@/lib/server/http";

const on = (request: Request, { params }: RouteContext<"/v2/desktop/site/[...path]">) =>
  process.env.DESKTOP_SITE === "1"
    ? open(async () => (await import("@/lib/server/desktop/pass")).pass(request, "/" + (await params).path.join("/")))(request)
    : new Response(null, { status: 404 });
export const GET = on;
export const POST = on;
export const PUT = on;
