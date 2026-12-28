import { useEffect, useState } from "react";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { failure } from "@/lib/api";
import { leave, look, signIn, useDesktop } from "@/lib/desktop";
import { useRoute } from "@/lib/route";
import { useApp } from "@/lib/store";
import { SigningIn } from "./signing-in";

/** Says above everything that the account can't be used now. The app stays
    open: what is being written stays, and one can go on without the account. */
export default function Trouble() {
  const { link, signing, busy } = useDesktop();
  const route = useRoute();
  const refused = useApp((s) => s.signedOut);
  const [trying, setTrying] = useState(false);
  const signedIn = !!link;
  useEffect(() => {
    if (!signedIn) return;
    const again = () => void look();
    const events = ["online", "focus"];
    // The first after a moment: the page that opens asks for everything else, too.
    const timer = window.setInterval(again, 60_000);
    for (const name of events) window.addEventListener(name, again);
    return () => {
      window.clearInterval(timer);
      for (const name of events) window.removeEventListener(name, again);
    };
  }, [signedIn]);
  // The account refused something. It is asked whether that is so.
  useEffect(() => void (refused && look()), [refused]);
  // Settings, Account says the same there.
  if (!link || link.state === "in" || (route.view === "settings" && route.section === "account")) return null;
  const ended = link.state === "ended";
  const begun = signing.state === "asks" || signing.state === "waiting";
  return (
    <div className="flex flex-none flex-wrap items-center justify-center gap-x-3.5 gap-y-2 border-b border-warn/40 bg-[color-mix(in_srgb,var(--warn)_14%,var(--background))] px-3.5 py-2 text-[13.5px]" role="alert" aria-label="Your account">
      {begun ? (
        <SigningIn className="flex max-w-[90ch] flex-wrap items-center gap-x-3.5 gap-y-2 *:m-0" />
      ) : (
        <>
          <span>
            {signing.state === "failed" ? signing.error : ended ? "This computer isn’t signed in to your account any more. Nothing was deleted." : "Couldn’t reach Learnbetter, where your account is. Check your connection."}
          </span>
          {ended ? (
            <Button size="sm" disabled={busy} onClick={() => void signIn()}>
              Sign in again
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={busy || trying}
              onClick={() => {
                setTrying(true);
                void look().finally(() => setTrying(false));
              }}
            >
              {trying ? "Trying…" : "Try again"}
            </Button>
          )}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void leave().catch((e) => toast(failure(e), { tone: "error" }))}>
            Go on without the account
          </Button>
        </>
      )}
    </div>
  );
}
