import type { Metadata } from "next";
import { SignIn } from "@/components/auth/sign-in";

export const metadata: Metadata = {
  title: "Fillament · Sign in",
  description: "Write Markdown notes, explore links between ideas and study with flashcards in Fillament.",
};

export default async function Page({ searchParams }: PageProps<"/auth/login">) {
  return <SignIn failed={"error" in (await searchParams)} />;
}
