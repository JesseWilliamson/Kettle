import { useEffect, useState, type ReactNode } from "react";
import { Card } from "@/components/page";
import { Problem } from "@/components/settings/panel";
import { Button } from "@/components/ui/button";
import { failure } from "@/lib/api";
import { leave, leftUnsaid, look, manage, signIn, useDesktop } from "@/lib/desktop";
import { SigningIn } from "./signing-in";

/** One row: what it is about on the left, and what can be done on the right. */
const Row = ({ title, text, children }: { title: ReactNode; text: ReactNode; children?: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-[18px] py-4 max-sm:px-3.5">
    <div className="min-w-[240px] flex-1">
      <p className="text-sm font-[550] wrap-anywhere">{title}</p>
      <p className="mt-0.5 text-[13px] text-pretty text-muted-foreground">{text}</p>
    </div>
    <div className="flex flex-none gap-2">{children}</div>
  </div>
);

/** Settings, Account: the only place in the app that is about one. */
export default function Account() {
  const { link, signing, busy } = useDesktop();
  const [error, setError] = useState("");
  const [unsaid, setUnsaid] = useState<string>();
  useEffect(() => {
    // Read once, and not again where React runs this twice.
    setUnsaid((was) => was ?? leftUnsaid());
    void look();
  }, []);
  const run = (what: Promise<unknown>) => {
    setError("");
    what.catch((e) => setError(failure(e)));
  };
  const begun = signing.state === "asks" || signing.state === "waiting";
  const SignIn = ({ children }: { children: string }) => (
    <Button size="sm" disabled={begun || busy} onClick={() => void signIn()}>
      {children}
    </Button>
  );
  const who = link && (link.name && link.name !== link.email ? `${link.name} (${link.email})` : link.email);
  return (
    <>
      <Card className="divide-y">
        {!link ? (
          <Row title="Your account" text="Learnbetter works without one. When you sign in, you see the chats, notes and graph you have on learnbetter.dev, and can use its models beside your own. What is on this computer stays here, apart from them, and is back when you log out.">
            <SignIn>Sign in</SignIn>
          </Row>
        ) : link.state === "ended" ? (
          <Row title={`You were signed in as ${who}.`} text="This computer isn’t signed in any more. Nothing was deleted, here or in your account.">
            <SignIn>Sign in again</SignIn>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => run(leave())}>
              Go on without the account
            </Button>
          </Row>
        ) : (
          <Row
            title={`You are signed in as ${who}.`}
            text={link.state === "unreachable" ? "Learnbetter can’t be reached now. Check your connection." : "What you write is kept in your account, for all your devices. Your keys and connected models stay on this computer."}
          >
            <Button size="sm" variant="outline" disabled={busy} onClick={() => run(manage())}>
              Manage
            </Button>
            <Button size="sm" variant="destructive" disabled={busy} onClick={() => run(leave())}>
              {busy ? "Logging out…" : "Log out"}
            </Button>
          </Row>
        )}
        <SigningIn className="px-[18px] py-4 text-sm leading-[1.55]" />
      </Card>
      {signing.state === "failed" && <Problem>{signing.error}</Problem>}
      {error && <Problem>{error}</Problem>}
      {!link && unsaid && (
        <p className="mt-3.5 text-[13px] text-pretty text-muted-foreground" role="status">
          You are logged out here, but Learnbetter couldn’t be reached to say so. Remove this computer at {new URL(unsaid).host} in Settings, under Account.
        </p>
      )}
    </>
  );
}
