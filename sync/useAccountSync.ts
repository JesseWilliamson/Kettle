import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { accountFetch, accountId } from "../account";
import { deriveKeys, validDigest } from "./crypto";
import { legacyBase, runSync, type Files } from "./engine";
import {
  finishIndexing,
  remoteRevision,
  runCloudSync,
  type CloudOptions,
  type CloudState,
} from "./cloud";
import { checkpoint, withLock, type SyncProps } from "./useSync";

type Saved = { time: number; state: CloudState };
// Per-note state lives beside the legacy snapshot checkpoint under its own key.
async function cloudCheckpoint(vault: string, update?: Saved) {
  const saved = (await checkpoint("cloud:" + vault, update as any)) as unknown;
  const state = (saved as Saved | undefined)?.state;
  return state?.version === 2 ? (saved as Saved) : undefined;
}
const cloud = (): Omit<CloudOptions, "files"> => ({
  storage:
    document.querySelector<HTMLMetaElement>('meta[name="kettle-s3"]')?.content || "",
  api: (path, body, signal) =>
    accountFetch(path, {
      method: "POST",
      signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
      cache: "no-store",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
});

interface Options extends SyncProps {
  ready: boolean;
  version: object;
}

async function request(
  path: string,
  signal: AbortSignal,
  token?: string,
  body?: object,
) {
  const response = await accountFetch(path, {
    method: "POST",
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    cache: "no-store",
    redirect: "error",
    headers: token
      ? { "X-Slate-Token": token, "Content-Type": "application/json" }
      : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401 || response.status === 403)
    throw Error("Sign in with the same account to resume sync.");
  if (!response.ok || response.headers.get("X-Slate-Sync") !== "1")
    throw Error("Account sync is unavailable. Fillament will retry.");
  return response.json();
}

export function useAccountSync(options: Options) {
  const { enabled, vaultKey, ready, version } = options;
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  const [message, status] = useState("Waiting to sync");
  // Callers waiting for the next completed sync (true) or failure (false).
  const waiters = useRef<((ok: boolean) => void)[]>([]);
  const settle = (ok: boolean) => waiters.current.splice(0).forEach((done) => done(ok));
  const [error, fail] = useState("");
  const [last, signed] = useState(0);
  const [conflicts, copies] = useState<string[]>([]);
  const wake = useRef((_delay: number, _force = false) => {});
  useLayoutEffect(() => {
    if (!enabled) return;
    let timer: number | undefined;
    let running = false,
      locked = false,
      active = true,
      queued = false;
    let control: AbortController | undefined;
    let secret = "";
    let synced: object | undefined;
    // Returns the merge base for the first per-note sync, or undefined when
    // local notes changed and the sync must start over.
    async function migrate(
      signal: AbortSignal,
      current: Options,
      unchanged: () => boolean,
    ): Promise<Files | undefined> {
      const legacy = await checkpoint(vaultKey);
      const revision = await remoteRevision({ ...cloud(), files: {} }, signal);
      if (!secret) {
        const data = await request("/v1/notes-key", signal);
        signal.throwIfAborted();
        if (
          data.account !== accountId ||
          typeof data.secret !== "string" ||
          !validDigest(data.secret)
        )
          throw Error("Unable to verify this account's sync key.");
        secret = data.secret;
      }
      // Another device already moved: the old baseline still says which
      // differences are local edits and which are remote ones.
      if (revision > 0) return legacy ? legacyBase(secret, legacy.state) : {};
      // First device to move: fold in the last snapshot other devices wrote.
      const { token, vaultId } = await deriveKeys(secret);
      const check = await request("/v1/vault", signal, token, { id: vaultId, action: "check" });
      signal.throwIfAborted();
      if (!check.revision) return {};
      const files = await current.collect();
      signal.throwIfAborted();
      if (!unchanged()) return undefined;
      const result = await runSync({
        endpoint: location.origin,
        files,
        secret,
        state: legacy?.state,
        signal,
        initialize: true,
        fetcher: accountFetch,
      });
      signal.throwIfAborted();
      if (result.downloaded || result.deleted) {
        if (!unchanged()) return undefined;
        await latest.current.runExclusive(async () => {
          signal.throwIfAborted();
          await latest.current.apply(result.files, result.conflicts);
        });
        if (result.conflicts.length) copies(result.conflicts);
        // Applying changed the notes; the next run migrates from here.
        await checkpoint(vaultKey, { time: Date.now(), state: result.state });
        return undefined;
      }
      return {};
    }
    signed(0);
    copies([]);
    fail("");
    status("Waiting to sync");
    const schedule = (delay: number, force = false) => {
      if (!active || locked) return;
      if (!navigator.onLine) {
        status("Offline");
        return;
      }
      if (force) synced = undefined;
      window.clearTimeout(timer);
      if (!latest.current.ready) {
        status("Waiting to sync");
        return;
      }
      if (synced !== latest.current.version) status("Waiting to sync");
      timer = window.setTimeout(start, delay);
    };
    wake.current = schedule;
    async function start() {
      if (!active || locked || !latest.current.ready || !navigator.onLine)
        return;
      if (running) {
        queued = true;
        return;
      }
      running = true;
      const current = latest.current;
      const { signal } = (control = new AbortController());
      const unchanged = () =>
        latest.current.ready &&
        latest.current.version === current.version &&
        latest.current.vaultKey === vaultKey;
      try {
        await withLock(vaultKey, async () => {
          signal.throwIfAborted();
          if (!unchanged()) return;
          const options = cloud();
          const saved = await cloudCheckpoint(vaultKey);
          signal.throwIfAborted();
          if (synced === current.version && saved) {
            const revision = await remoteRevision({ ...options, files: {} }, signal);
            signal.throwIfAborted();
            if (revision === saved.state.revision && unchanged()) {
              status("Synced");
              fail("");
              signed(Date.now());
              settle(true);
              return;
            }
          }
          if (!unchanged()) return;
          status("Syncing…");
          let base: Files | undefined = saved?.state.base;
          if (!saved) {
            // One-time move from the encrypted snapshot to per-note storage.
            const moved = await migrate(signal, current, unchanged);
            if (moved === undefined) {
              queued = true;
              return;
            }
            base = moved;
          }
          const files = await current.collect();
          signal.throwIfAborted();
          if (!unchanged()) return;
          const result = await runCloudSync({ ...options, files, base, signal });
          signal.throwIfAborted();
          if (result.downloaded || result.deleted) {
            // A local edit while the transfer was in flight wins the right to
            // merge again. Never apply an older manifest over that edit.
            if (!unchanged()) {
              queued = true;
              return;
            }
            await latest.current.runExclusive(async () => {
              signal.throwIfAborted();
              await latest.current.apply(result.files, result.conflicts);
            });
          }
          if (result.pending)
            void finishIndexing({ ...options, files: {} }, new AbortController().signal).catch(() => {});
          signal.throwIfAborted();
          const time = Date.now();
          await cloudCheckpoint(vaultKey, { time, state: result.state });
          if (!saved) await checkpoint(vaultKey, null);
          signal.throwIfAborted();
          synced = current.version;
          fail("");
          signed(time);
          if (result.conflicts.length) copies(result.conflicts);
          if (unchanged()) {
            status("Synced");
            settle(true);
          } else queued = true;
        });
      } catch (e) {
        if (!signal.aborted) {
          settle(false);
          status(navigator.onLine ? "Sync paused" : "Offline");
          fail(
            e instanceof TypeError
              ? "Check your connection. Fillament will retry."
              : e instanceof Error
                ? e.message
                : "Could not sync notes.",
          );
        }
      } finally {
        running = false;
        if (queued) {
          queued = false;
          schedule(900);
        }
      }
    }
    const online = () => schedule(150, true);
    const offline = () => {
      control?.abort();
      status("Offline");
    };
    const focus = () => {
      if (!document.hidden) schedule(500);
    };
    const lock = () => {
      locked = true;
      secret = "";
      control?.abort();
      status("Sign in to sync");
    };
    const resume = () => {
      locked = false;
      online();
    };
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    window.addEventListener("slate:session-lock", lock);
    window.addEventListener("slate:session-resume", resume);
    const poll = window.setInterval(focus, 60000);
    schedule(10);
    return () => {
      active = false;
      lock();
      wake.current = () => {};
      clearTimeout(timer);
      clearInterval(poll);
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
      window.removeEventListener("slate:session-lock", lock);
      window.removeEventListener("slate:session-resume", resume);
    };
  }, [enabled, vaultKey]);
  useEffect(() => {
    wake.current(950);
  }, [version, ready]);
  return {
    message,
    error,
    last,
    conflicts,
    retry: () => wake.current(0, true),
    // Syncs now and resolves once it finishes. Resolves false on failure or
    // when the vault isn't ready within the timeout.
    syncNow: (timeout = 15000) =>
      new Promise<boolean>((resolve) => {
        const done = (ok: boolean) => {
          clearTimeout(timer);
          waiters.current = waiters.current.filter((w) => w !== done);
          resolve(ok);
        };
        const timer = setTimeout(() => done(false), timeout);
        waiters.current.push(done);
        wake.current(0, true);
      }),
    dismiss: () => copies([]),
  };
}
