// Where the desktop app sends the system's browser to be connected to an account.
// Whoever isn't signed in does that here first, and then comes back to this page.
import { headers } from "next/headers";
import { Connect } from "@/components/auth/connect";
import { frontMetadata, frontViewport } from "@/components/auth/front";
import { SignIn } from "@/components/auth/sign-in";
import { CONNECT_PATH, ConnectRequest } from "@/lib/schema/desktop-link";
import { authenticate } from "@/lib/server/auth";

export const generateMetadata = () => frontMetadata(CONNECT_PATH, "Connect the desktop app · Learnbetter", "Use your Learnbetter account in the desktop app.");
export const viewport = frontViewport;

export default async function Page({ searchParams }: PageProps<"/auth/desktop">) {
  const params = await searchParams;
  const asked = ConnectRequest.safeParse(params).data;
  const request = await headers();
  const nonce = request.get("x-nonce") ?? undefined;
  const who = await authenticate(request);
  if ("refused" in who) {
    if (who.refused === 503) throw Error("Sign-in is unavailable.");
    if (asked) return <SignIn failed={params.error} nonce={nonce} connect={asked} />;
  }
  return <Connect asked={asked} who={"refused" in who ? undefined : { account: who.account, email: who.email }} nonce={nonce} />;
}
