// The home page at an address of its own, for those who are signed in as well.
// Everyone else gets it at / too (next.config.ts).
import { headers } from "next/headers";
import { frontViewport } from "@/components/auth/front";
import { Home, homeMetadata } from "@/components/home/home";
import { authenticate } from "@/lib/server/auth";

export const generateMetadata = homeMetadata;
export const viewport = frontViewport;

export default async function Page() {
  const request = await headers();
  const who = await authenticate(request);
  // On a dev server everybody is signed in. There it is shown as visitors get it.
  const account = "refused" in who || process.env.NODE_ENV === "development" ? undefined : who.account;
  return <Home nonce={request.get("x-nonce") ?? undefined} account={account} />;
}
