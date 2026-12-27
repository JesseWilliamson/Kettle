// The signed-in app. One page answers every address the app has (lib/route.ts):
// it checks the sign-in, and the browser takes it from there. The pages for
// those who aren't signed in are elsewhere, so that the app doesn't load them:
// app/auth/login, and app/home, which is also at / for them (next.config.ts).
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ClientApp } from "@/components/shell/client-app";
import { scopeOf } from "@/lib/account";
import { href, parse } from "@/lib/route-path";
import { authenticate, displayName } from "@/lib/server/auth";
import { chatEnabled, interactiveUrl, otherModels, voiceHost } from "@/lib/server/site";

export default async function Page({ params }: PageProps<"/[[...view]]">) {
  const { view = [] } = await params;
  const route = parse("/" + view.join("/"));
  if (!route) notFound();
  // Links from before the Library.
  if (view[0] === "sources") redirect(href(route));
  const request = await headers();
  const who = await authenticate(request);
  if ("refused" in who) {
    if (who.refused === 503) throw Error("Sign-in is unavailable.");
    redirect("/auth/login");
  }
  return (
    <>
      <meta name="fillament-account" content={who.account} />
      <meta name="fillament-name" content={displayName(who)} />
      <meta name="fillament-chat" content={chatEnabled() ? "1" : ""} />
      <meta name="fillament-voice" content={voiceHost()} />
      <meta name="fillament-models" content={otherModels() ? "1" : ""} />
      <meta name="fillament-interactive" content={interactiveUrl()} />
      <script
        nonce={request.get("x-nonce") ?? undefined}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: savedTheme(scopeOf(who.account)) }}
      />
      <ClientApp />
    </>
  );
}

/** Sets the theme before the first paint; lib/appearance.ts does the rest. */
const savedTheme = (scope: string) => `try {
  var theme = (JSON.parse(localStorage.getItem(${JSON.stringify(scope + "fillament:appearance")})) || {}).theme;
  if (theme === "system") theme = matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  if (theme === "light") document.documentElement.dataset.theme = "light";
} catch (e) {}`;
