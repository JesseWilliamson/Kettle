import { useEffect, useState } from "react";
import { accountId, accountFetch, cloudAccount } from "./account";
import { forgetOfflineAccess } from "./OfflineAccess";
import { LogOut } from "lucide-react";

let signingOut = false;
const channel = accountId ? new BroadcastChannel("slate-session") : null;
export function AccountPanel({ disabled }: { disabled: boolean }) {
  const [email, setEmail] = useState("Checking session…"),
    [error, fail] = useState(""),
    [working, wait] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/v1/session", {
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    })
      .then(async (r) => {
        const status = await r.json();
        if (!r.ok || status.account !== accountId) throw Error();
        setEmail(status.email);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setEmail("Session expired. Reload to sign in.");
      });
    return () => controller.abort();
  }, []);
  async function logout() {
    signingOut = true;
    wait(true);
    try {
      if (cloudAccount) await forgetOfflineAccess().catch(() => {});
      const result = await accountFetch("/auth/logout", {
        method: "POST",
        redirect: "error",
      });
      if (!result.ok) throw Error();
      const url = new URL((await result.json()).location);
      if (url.protocol !== "https:") throw Error();
      channel?.postMessage(accountId);
      location.replace(url.href);
    } catch {
      fail("Could not sign out. Check your connection and reload.");
      signingOut = false;
      wait(false);
    }
  }
  return (
    <>
      <label>
        Signed in as <strong>{email}</strong>
      </label>
      <p>
        {cloudAccount ? "Fillament manages the encryption key for My notes. Signing in on another device unlocks them. Recovery-key vaults stay separate." : "Sync encrypts your notes before upload."} Local copies and recovery
        history stay on this device after you sign out. Use a separate browser
        profile on a shared computer.
      </p>
      <button disabled={working || disabled} onClick={logout}>
        <LogOut />
        Sign out
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
export function watchSession() {
  if (!accountId || !channel) return;
  let gate: HTMLDialogElement | undefined;
  const lock = () => {
    if (gate || signingOut) return;
    if (cloudAccount) void forgetOfflineAccess().catch(() => {});
    window.dispatchEvent(new Event("slate:session-lock"));
    gate = document.createElement("dialog");
    gate.className = "account-lock";
    gate.addEventListener("cancel", (e) => e.preventDefault());
    const message = document.createElement("p");
    message.textContent =
      "Sign in with the same account in a new tab to resume editing. Your work is still open here.";
    const login = document.createElement("a");
    login.href = "/auth/login";
    login.target = "_blank";
    login.rel = "noopener noreferrer";
    login.textContent = "Sign in to Fillament";
    const retry = document.createElement("button");
    retry.textContent = "Check session";
    retry.onclick = () => void check();
    gate.append(message, login, retry);
    document.body.append(gate);
    gate.showModal();
  };
  channel.onmessage = (e) => {
    if (e.data === accountId) lock();
  };
  async function check() {
    if (signingOut) return;
    try {
      const response = await fetch("/v1/session", {
        cache: "no-store",
        redirect: "error",
      });
      if (response.status === 401) {
        lock();
        return;
      }
      if (!response.ok) return;
      if ((await response.json()).account !== accountId) {
        lock();
        return;
      }
      if (gate) window.dispatchEvent(new Event("slate:session-resume"));
      gate?.close();
      gate?.remove();
      gate = undefined;
    } catch {
      /* Preserve unsynced work when the network drops. */
    }
  }
  window.addEventListener("online", () => void check());
  window.addEventListener("pageshow", () => void check());
  window.addEventListener("focus", () => void check());
  window.setInterval(() => void check(), 60000);
}
