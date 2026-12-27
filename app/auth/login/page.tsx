import { headers } from "next/headers";
import { frontViewport } from "@/components/auth/front";
import { SignIn, signInMetadata } from "@/components/auth/sign-in";

export const generateMetadata = signInMetadata;
export const viewport = frontViewport;

export default async function Page({ searchParams }: PageProps<"/auth/login">) {
  return <SignIn failed={"error" in (await searchParams)} nonce={(await headers()).get("x-nonce") ?? undefined} />;
}
