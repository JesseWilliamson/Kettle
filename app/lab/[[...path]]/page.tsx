// The drawing lab (cloud/LAB.md). It is only on one's own computer: a build has
// neither this page nor what it is made of.
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { authenticate } from "@/lib/server/auth";

// The title too: the answer 404 of a build would have it.
export const metadata: Metadata = process.env.NODE_ENV === "development" ? { title: "Drawing lab" } : {};

export default async function Page() {
  if (process.env.NODE_ENV === "development") {
    const who = await authenticate(await headers());
    const { ClientLab } = await import("@/components/lab/client-lab");
    if ("account" in who)
      return (
        <>
          <meta name="learnbetter-account" content={who.account} />
          <ClientLab />
        </>
      );
  }
  notFound();
}
