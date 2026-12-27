import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { Shell } from "@/components/shell";
import "./globals.css";

export const metadata: Metadata = { title: { default: "Idiolect", template: "%s · Idiolect" }, description: "Learn a language from the words you know" };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: [{ media: "(prefers-color-scheme: light)", color: "#fbfbf8" }, { media: "(prefers-color-scheme: dark)", color: "#121310" }] };

export default async function Layout({ children }: { children: React.ReactNode }) {
  // Each answer has a nonce of its own (proxy.ts), so no page is made beforehand.
  await connection();
  return (
    <html lang="en">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
