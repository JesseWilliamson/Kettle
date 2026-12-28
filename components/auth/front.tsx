// What the two pages outside the app share, the home page and the sign-in page:
// their theme, the line at the top, and what a shared link shows of them.
import type { ReactNode } from "react";
import type { Metadata, Viewport } from "next";
import { cn } from "cn";
import { Logo } from "@/components/logo";
import { scopeOf } from "@/lib/account";
import { siteOrigin } from "@/lib/server/site";

/** `path` is the page's own address: it answers at others too. */
export function frontMetadata(path: string, title: string, description: string): Metadata {
  const origin = siteOrigin();
  return {
    title,
    description,
    metadataBase: origin ? new URL(origin) : null,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: "Learnbetter", url: path, title, description, images: [{ url: "/images/home.png", width: 1200, height: 630, alt: "Learnbetter. An AI teacher that asks before it explains." }] },
    twitter: { card: "summary_large_image" },
  };
}
/** The browser's own bar follows the system, as these pages do. */
export const frontViewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#1c1c1c" },
  ],
};

/** The width of both, so that the logo stays where it is between them. */
export const frontWidth = "mx-auto w-full max-w-[1180px] px-6 max-sm:px-4";

/**
 * Sets the theme before the first paint. Nobody has chosen one here, so it is
 * the system's, or the account's own for someone who is signed in (/home).
 */
export const FrontTheme = ({ nonce, account }: { nonce?: string; account?: string }) => (
  <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: script(account) }} />
);
// `data-look` is for what is drawn on the page (components/home/look.ts).
const script = (account?: string) => `(function () {
  var root = document.documentElement, light = matchMedia("(prefers-color-scheme: light)"), look;
  try { look = ${account ? `JSON.parse(localStorage.getItem(${JSON.stringify(scopeOf(account) + "learnbetter:appearance")})) || { theme: "dark" }` : "null"}; } catch (e) {}
  look = look || { theme: "system" };
  function show() { root.dataset.theme = look.theme === "system" ? (light.matches ? "light" : "dark") : look.theme === "light" ? "light" : "dark"; }
  root.dataset.look = JSON.stringify(look);
  if (/^#[0-9a-f]{6}$/i.test(look.accent)) root.style.setProperty("--brand", look.accent);
  light.addEventListener("change", show);
  show();
})()`;

export const FrontHeader = ({ home, children }: { /** This is the home page. */ home?: boolean; children: ReactNode }) => {
  const name = (
    <>
      <Logo /> Learnbetter
    </>
  );
  const look = "flex items-center gap-2.5 text-base font-semibold";
  return (
    <header className={cn(frontWidth, "flex h-16 flex-none items-center justify-between gap-4")}>
      {home ? <p className={look}>{name}</p> : <a href="/home" className={cn(look, "rounded-sm")}>{name}</a>}
      {children}
    </header>
  );
};
