"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { connectedUrl, type ConnectRequest } from "@/lib/schema/desktop-link";

/** A click right after the page appears was meant for what was there before. */
const SETTLES_MS = 600;
const wide = "h-10 w-full pointer-coarse:h-11";
const row = "grid gap-0.5 px-4 py-3";

/** Says whose account it is and which computer asks, and connects the two on a click. */
export function ConnectForm({ asked, who }: { asked: ConnectRequest; who: { account: string; email: string } }) {
  const [state, setState] = useState<"new" | "asking" | "busy" | "done">("new");
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let timer = 0;
    const appears = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(timer);
      setState((now) => (now === "asking" ? "new" : now));
      timer = window.setTimeout(() => setState((now) => (now === "new" ? "asking" : now)), SETTLES_MS);
    };
    appears();
    document.addEventListener("visibilitychange", appears);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", appears);
    };
  }, []);

  const post = (path: string, body: object) =>
    fetch(path, { method: "POST", headers: { "Content-Type": "application/json", "X-Slate-Account": who.account }, body: JSON.stringify(body), redirect: "error" });
  async function attempt(what: () => Promise<void>) {
    setState("busy");
    setProblem("");
    try {
      await what();
    } catch (e) {
      setProblem((e as Error).message || "That didn’t work. Try again.");
      setState("asking");
    }
  }
  const connect = () =>
    attempt(async () => {
      const response = await post("/auth/desktop/connect", asked).catch(() => {
        throw Error("Couldn’t reach Learnbetter. Check your connection.");
      });
      // Signed out meanwhile, or in with another account: this page says which.
      if (response.status === 401 || response.status === 403) return location.reload();
      const answer = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(answer.error || "Learnbetter had a problem. Try again in a moment.");
      setState("done");
      // A form may not be sent on to another address (proxy.ts), but a page may go there.
      location.replace(connectedUrl(asked, answer.code));
    });
  const another = () =>
    attempt(async () => {
      if (!(await post("/auth/logout", {}).catch(() => undefined))?.ok) throw Error("Could not sign out. Check your connection and try again.");
      location.reload();
    });

  if (state === "done")
    return (
      <p role="status" className="mt-4 max-w-[44ch] text-center text-[15px] leading-[1.55] text-balance text-muted-foreground">
        Going back to the app. If nothing happens there, choose “Sign in” in it again.
      </p>
    );
  return (
    <div className="mt-8 w-[min(400px,100%)]">
      <dl className="divide-y rounded-xl border bg-card text-[15px] leading-[1.45]">
        <div className={row}>
          <dt className="text-[13px] text-muted-foreground">Your account</dt>
          <dd className="font-semibold wrap-anywhere">{who.email}</dd>
        </div>
        <div className={row}>
          <dt className="text-[13px] text-muted-foreground">The computer that asks, as it calls itself</dt>
          <dd className="font-semibold wrap-anywhere">
            <bdi>{asked.name}</bdi>
          </dd>
        </div>
      </dl>
      <p className="mt-4 text-[14px] leading-[1.55] text-pretty text-muted-foreground">
        Connect only if you have just chosen “Sign in” in the Learnbetter app on this computer. It can then read and change everything in your account, until you remove it in Settings, under Account.
      </p>
      <p role="alert" className="mt-2 mb-3 min-h-[1lh] text-[13px] leading-[1.45] text-danger">
        {problem}
      </p>
      <Button type="button" className={wide} disabled={state !== "asking"} onClick={connect}>
        Connect
      </Button>
      <Button type="button" variant="ghost" className={wide + " mt-2"} disabled={state === "busy"} onClick={another}>
        Use another account
      </Button>
    </div>
  );
}
