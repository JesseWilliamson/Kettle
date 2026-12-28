// The signed-in app. One page answers every address the app has (lib/route.ts):
// it checks the sign-in, and the browser takes it from there. The pages for
// those who aren't signed in are elsewhere, so that the app doesn't load them:
// app/auth/login, and app/home, which is also at / for them (next.config.ts).
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ClientApp } from "@/components/shell/client-app";
import { scopeOf } from "@/lib/account";
import { href, parse } from "@/lib/route-path";
import { authenticate, displayName } from "@/lib/server/auth";
import { chatEnabled, interactiveUrl, otherModels, voiceHost } from "@/lib/server/site";

/** The app names the tab. A title from Next belongs to React, which often gets
    to it after the app has set its own, and would then write it back. */
export const metadata: Metadata = { title: "" };

export default async function Page({ params }: PageProps<"/[[...view]]">) {
  const { view = [] } = await params;
  const route = parse("/" + view.join("/"));
  if (!route) notFound();
  // Links from before the Library, and to the practice page there used to be.
  if (view[0] === "sources" || view[0] === "practice") redirect(href(route));
  const request = await headers();
  const who = await authenticate(request);
  if ("refused" in who) {
    if (who.refused === 503) throw Error("Sign-in is unavailable.");
    redirect("/auth/login");
  }
  const desktop = process.env.DESKTOP_SITE === "1" ? await (await import("@/lib/server/desktop/start")).onComputer() : undefined;
  return (
    <>
      {desktop && <meta name="learnbetter-desktop" content={JSON.stringify(desktop)} />}
      <meta name="learnbetter-account" content={who.account} />
      <meta name="learnbetter-name" content={displayName(who)} />
      <meta name="learnbetter-chat" content={chatEnabled() ? "1" : ""} />
      <meta name="learnbetter-voice" content={voiceHost()} />
      <meta name="learnbetter-models" content={otherModels() ? "1" : ""} />
      <meta name="learnbetter-interactive" content={interactiveUrl()} />
      <script
        nonce={request.get("x-nonce") ?? undefined}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: atOnce(scopeOf(who.account)) }}
      />
      <ClientApp />
    </>
  );
}

/** Names the tab until the app does (components/shell/app.tsx), and sets the
    theme before the first paint; lib/appearance.ts does the rest. */
const atOnce = (scope: string) => `document.title = "Learnbetter";
try {
  var theme = (JSON.parse(localStorage.getItem(${JSON.stringify(scope + "learnbetter:appearance")})) || {}).theme;
  if (theme === "system") theme = matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  if (theme === "light") document.documentElement.dataset.theme = "light";
} catch (e) {}`;
