import { useEffect, useState } from "react";
import { LogOut } from "lucide-react";
import { accountId } from "@/lib/account";
import { failure } from "@/lib/api";
import { signOut } from "@/lib/session";
import { Computers } from "./computers";
import { Panel, PanelButton, Problem } from "./panel";

export function AccountPanel() {
  const [email, setEmail] = useState("Checking session…");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/v1/session", { cache: "no-store", redirect: "error", signal: controller.signal })
      .then(async (response) => {
        const session = await response.json();
        if (!response.ok || session.account !== accountId) throw Error();
        setEmail(session.email);
      })
      .catch(() => {
        if (!controller.signal.aborted) setEmail("Session expired. Reload to sign in.");
      });
    return () => controller.abort();
  }, []);
  return (
    <>
      <Panel>
        <p className="mb-2.5 text-[14.5px]">
          Signed in as <strong className="font-semibold">{email}</strong>
        </p>
        <p className="mb-3 text-muted-foreground">
          Your chats, notes and graph are stored in your Learnbetter account, so they’re the same on every device you sign
          in on. Use a separate browser profile on a shared computer.
        </p>
        <PanelButton
          disabled={working}
          onClick={() => {
            setWorking(true);
            signOut().catch((e) => {
              setError(failure(e));
              setWorking(false);
            });
          }}
        >
          <LogOut /> Sign out
        </PanelButton>
        {error && <Problem>{error}</Problem>}
      </Panel>
      <Computers />
    </>
  );
}
