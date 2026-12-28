import { Button } from "@/components/ui/button";
import { giveUp, openAgain, signIn, useDesktop } from "@/lib/desktop";

/** What signing in asks for or waits for, wherever it was begun. Nothing while nobody does. */
export function SigningIn({ className }: { className?: string }) {
  const { signing, busy } = useDesktop();
  if (signing.state === "asks")
    return (
      <div className={className} role="alert">
        <p className="mb-3">This computer has no keychain that Learnbetter can use, such as GNOME Keyring or KWallet. If you store the sign-in all the same, any program you run could read it and use your account.</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => void signIn("session")}>Only until I close the app</Button>
          <Button size="sm" variant="outline" onClick={() => void signIn("weak")}>Store it all the same</Button>
          <Button size="sm" variant="ghost" onClick={giveUp}>Cancel</Button>
        </div>
      </div>
    );
  if (signing.state !== "waiting") return null;
  return (
    <div className={className} role="status">
      <p className="mb-3">{busy ? "Opening your account…" : "Finish signing in in your browser."}</p>
      {!busy && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={giveUp}>Cancel</Button>
          <Button size="sm" variant="outline" onClick={openAgain}>Open again</Button>
        </div>
      )}
    </div>
  );
}
