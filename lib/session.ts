"use client";

// Watches the sign-in. When it ends, here or in another tab, the page locks
// but keeps its place until the same account signs in again.
import { useCallback, useEffect, useState } from "react";
import { accountFetch, accountId } from "./account";
import { voice } from "./voice";

const channel = typeof window === "undefined" ? undefined : new BroadcastChannel("slate-session");
let signingOut = false;

/** Ends the session here and locks the account's other tabs. */
export async function signOut() {
  signingOut = true;
  voice.stop({ now: true });
  try {
    const response = await accountFetch("/auth/logout", { method: "POST", redirect: "error" });
    if (!response.ok) throw Error();
    const { location: next } = await response.json();
    // Only ever on to a secure page, or to this same site (http in local dev).
    const url = new URL(next);
    if (url.protocol !== "https:" && url.origin !== location.origin) throw Error();
    channel?.postMessage(accountId);
    location.replace(url.href);
  } catch {
    signingOut = false;
    throw Error("Could not sign out. Check your connection and reload.");
  }
}

export function useSessionLock() {
  const [locked, setLocked] = useState(false);
  const check = useCallback(async () => {
    if (signingOut) return;
    try {
      const response = await fetch("/v1/session", { cache: "no-store", redirect: "error" });
      if (response.status === 401) return setLocked(true);
      if (response.ok) setLocked((await response.json()).account !== accountId);
    } catch {
      // Offline: keep the page as it is.
    }
  }, []);
  // Nobody listens in a page that is locked.
  useEffect(() => {
    if (locked) voice.stop({ now: true });
  }, [locked]);
  useEffect(() => {
    const ended = (e: MessageEvent) => {
      if (e.data === accountId && !signingOut) setLocked(true);
    };
    const events = ["online", "pageshow", "focus"];
    channel?.addEventListener("message", ended);
    events.forEach((name) => window.addEventListener(name, check));
    const timer = window.setInterval(check, 60000);
    return () => {
      channel?.removeEventListener("message", ended);
      events.forEach((name) => window.removeEventListener(name, check));
      window.clearInterval(timer);
    };
  }, [check]);
  return { locked, check };
}
