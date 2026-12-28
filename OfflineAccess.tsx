import { useEffect, useState } from "react";
import { HardDrive } from "lucide-react";
import { accountId } from "./account";

const cacheName = "kettle-shell-v1";
async function trusted() {
  return (
    (await caches.match("/", { cacheName }))?.headers.get(
      "x-kettle-account",
    ) === accountId
  );
}
export async function forgetOfflineAccess() {
  if ("caches" in window && (await trusted())) await caches.delete(cacheName);
}
export function OfflineAccess() {
  const [enabled, setEnabled] = useState(false);
  const [working, wait] = useState(false);
  const [error, fail] = useState("");
  const supported = "serviceWorker" in navigator && "caches" in window;
  useEffect(() => {
    if (supported)
      trusted()
        .then(setEnabled)
        .catch(() => fail("Offline launch is unavailable in this browser."));
  }, []);
  if (!supported) return null;
  async function toggle() {
    wait(true);
    fail("");
    try {
      if (enabled) await forgetOfflineAccess();
      else {
        await navigator.serviceWorker.register("/notes-sw.js");
        await navigator.serviceWorker.ready;
        const response = await fetch("/", {
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(30000),
        });
        if (
          !response.ok ||
          response.headers.get("x-kettle-account") !== accountId
        )
          throw Error("Sign in again before enabling offline access.");
        const cache = await caches.open(cacheName);
        await cache.put("/", response);
        const check = await fetch("/v1/session", {
          cache: "no-store",
          redirect: "error",
        });
        if (!check.ok || (await check.json()).account !== accountId)
          throw Error();
        await navigator.storage.persist?.().catch(() => {});
      }
      setEnabled(await trusted());
    } catch {
      if (!enabled) await forgetOfflineAccess().catch(() => {});
      fail(
        "Could not update offline access. Check your connection and browser storage.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <p>
        On a trusted device, you can open Learnbetter without a connection. Anyone
        using this browser profile can then open your local notes offline until
        you sign out or turn this off.
      </p>
      <button disabled={working} onClick={toggle}>
        <HardDrive />
        {working
          ? "Updating…"
          : enabled
            ? "Turn off offline launch"
            : "Enable offline launch"}
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
