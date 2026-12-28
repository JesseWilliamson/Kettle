// The sign-in page: a greeting over the form. `connect`: it is for connecting the
// desktop app, and goes on to that (app/auth/desktop).
import { Button } from "@/components/ui/button";
import type { ConnectRequest } from "@/lib/schema/desktop-link";
import { otherModels } from "@/lib/server/site";
import { FrontHeader, frontMetadata, FrontTheme } from "./front";
import { SignInForm } from "./sign-in-form";

export const signInMetadata = () => frontMetadata("/auth/login", "Sign in · Learnbetter", "Sign in to Learnbetter with Google, GitHub or a code by email.");

export const SignIn = ({ failed, nonce, connect }: { failed?: string | string[]; nonce?: string; connect?: ConnectRequest }) => (
  <div className="flex min-h-dvh flex-col">
    <FrontTheme nonce={nonce} />
    <FrontHeader>
      <Button variant="ghost" className="-mr-3.5" asChild>
        <a href="/home">What is Learnbetter?</a>
      </Button>
    </FrontHeader>
    <SignInForm failed={failed} others={otherModels()} connect={connect} />
  </div>
);
