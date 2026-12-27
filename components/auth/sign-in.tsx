// The sign-in page: the greeting of the app's start page, over the form.
import { Button } from "@/components/ui/button";
import { otherModels } from "@/lib/server/site";
import { FrontHeader, frontMetadata, FrontTheme } from "./front";
import { SignInForm } from "./sign-in-form";

export const signInMetadata = () => frontMetadata("/auth/login", "Sign in · Fillament", "Sign in to Fillament with Google, GitHub or a code by email.");

export const SignIn = ({ failed, nonce }: { failed?: boolean; nonce?: string }) => (
  <div className="flex min-h-dvh flex-col">
    <FrontTheme nonce={nonce} />
    <FrontHeader>
      <Button variant="ghost" className="-mr-3.5" asChild>
        <a href="/home">What is Fillament?</a>
      </Button>
    </FrontHeader>
    <SignInForm failed={failed} others={otherModels()} />
  </div>
);
