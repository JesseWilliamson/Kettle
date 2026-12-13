import { scoped, accountId, accountFetch } from "../account";
import { useEffect, useRef, useState } from "react";
import { Dialog } from "radix-ui";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  Lock,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { generateSecret, deriveKeys, validDigest } from "./crypto";
import { runSync, type Files, type SyncState } from "./engine";
import "./sync.css";

export interface SyncProps {
  vaultKey: string;
  enabled: boolean;
  runExclusive: (task: () => Promise<void>) => Promise<void>;
  collect: () => Promise<Files>;
  apply: (files: Files, conflicts: string[]) => Promise<void>;
  onError: (message: string) => void;
}
type Account = { endpoint: string; signedIn: boolean };
interface Desktop {
  syncInfo: () => Promise<Account>;
  syncSignIn: () => Promise<Account>;
  syncSignOut: () => Promise<Account>;
  syncTransfer: (request: {
    method: string;
    id: string;
    token: string;
    body?: string;
  }) => Promise<{ status: number; body: string }>;
}
type Saved = { state: SyncState; time: number };
const desktop: Desktop | undefined = (window as any).slate?.syncInfo
  ? (window as any).slate
  : undefined;
const hosted =
  !!document.querySelector('meta[name="slate-site"]') &&
  window.isSecureContext &&
  /^https?:$/.test(location.protocol);
const web = { endpoint: hosted ? location.origin : "", signedIn: hosted };
// Store the encrypted checkpoint separately from the ephemeral recovery key.
// Always re-read inside the local lock to pick up another tab's latest state.
async function checkpoint(
  vault: string,
  update?: Saved | null,
): Promise<Saved | undefined> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(scoped("slate-sync-state"), 1);
    req.onerror = () => reject(Error("Sync checkpoint storage unavailable."));
    req.onblocked = () =>
      reject(Error("Close other Kettle Notes tabs before syncing."));
    req.onupgradeneeded = () => req.result.createObjectStore("checkpoints");
    req.onsuccess = () => {
      const db = req.result;
      try {
        const tx = db.transaction(
          "checkpoints",
          update === undefined ? "readonly" : "readwrite",
          { durability: "strict" },
        );
        const store = tx.objectStore("checkpoints");
        if (update === null) store.delete(vault);
        else if (update) store.put(update, vault);
        const read = store.get(vault);
        tx.oncomplete = () => resolve(read.result);
        tx.onabort = () =>
          reject(
            Error(
              "Could not save the sync checkpoint. Ensure enough local storage is available.",
            ),
          );
      } catch {
        reject(Error("Sync checkpoint storage unavailable."));
      } finally {
        db.close();
      }
    };
  });
}
function adapter(bridge: Desktop, origin: string): typeof fetch {
  return async (input, init) => {
    const target = new URL(String(input));
    const match = target.pathname.match(/^\/v1\/vaults\/([a-zA-Z0-9_-]{43})$/);
    if (target.origin !== origin || target.search || target.hash || !match)
      throw Error("Unknown server");
    const token = new Headers(init?.headers).get("X-Slate-Token");
    if (!token) throw Error("Missing sync authorization");
    init?.signal?.throwIfAborted();
    const response = await bridge.syncTransfer({
      method: init?.method || "GET",
      id: match[1],
      token,
      body: typeof init?.body === "string" ? init.body : undefined,
    });
    init?.signal?.throwIfAborted();
    return new Response(response.body, {
      status: response.status,
      headers: { "X-Slate-Sync": "1", "Content-Type": "application/json" },
    });
  };
}
async function withLock(vault: string, op: () => Promise<void>) {
  if (!navigator.locks) return op();
  return navigator.locks.request(
    "slate-sync-" + vault,
    { ifAvailable: true },
    async (lock) => {
      if (!lock) throw Error("Another tab is already syncing this vault.");
      await op();
    },
  );
}
export function useSync({
  vaultKey,
  enabled,
  runExclusive,
  collect,
  apply,
  onError,
}: SyncProps) {
  const available = !!desktop || hosted;
  const [visible, show] = useState(false),
    [busy, working] = useState(false),
    [loading, load] = useState(false);
  const [account, setAccount] = useState<Account>(web),
    [saved, setSaved] = useState<Saved>();
  const [create, setCreate] = useState(false),
    [secret, setSecret] = useState(""),
    [revealed, reveal] = useState(false),
    [confirmed, confirmKey] = useState(false);
  const [error, fail] = useState(""),
    [message, status] = useState(""),
    [step, stage] = useState(""),
    [conflicts, copies] = useState<string[]>([]);
  const [copied, copiedKey] = useState(false);
  const keyInput = useRef<HTMLInputElement>(null),
    guard = useRef(false),
    epoch = useRef(0);
  function lock() {
    setSecret("");
    reveal(false);
    confirmKey(false);
    copiedKey(false);
    setCreate(false);
  }
  useEffect(() => {
    epoch.current++;
    lock();
    show(false);
    setSaved(undefined);
    fail("");
    status("");
    copies([]);
  }, [vaultKey]);
  useEffect(() => {
    if (!accountId) return;
    const reset = () => {
      lock();
      show(false);
    };
    window.addEventListener("slate:session-lock", reset);
    return () => window.removeEventListener("slate:session-lock", reset);
  }, []);
  function report(text: string) {
    fail(text);
    onError(text);
  }
  async function open() {
    if (!available) {
      onError("Encrypted sync requires the private site or desktop app.");
      return;
    }
    if (guard.current) return;
    const id = ++epoch.current;
    show(true);
    load(true);
    fail("");
    reveal(false);
    copiedKey(false);
    try {
      const [a, prior] = await Promise.all([
        desktop ? desktop.syncInfo() : web,
        checkpoint(vaultKey),
      ]);
      if (id !== epoch.current) return;
      setAccount(a);
      setSaved(prior);
      if (prior) setCreate(false);
    } catch {
      if (id === epoch.current)
        fail(
          "Unable to read local sync settings. Reopen Kettle Notes and check storage permissions.",
        );
    } finally {
      if (id === epoch.current) load(false);
    }
  }
  async function session() {
    if (!desktop || guard.current) return;
    guard.current = true;
    working(true);
    fail("");
    stage(account.signedIn ? "Signing out…" : "Waiting for private sign-in…");
    try {
      const a = account.signedIn
        ? await desktop.syncSignOut()
        : await desktop.syncSignIn();
      setAccount(a);
      if (account.signedIn) {
        lock();
        status("Signed out on this device.");
      } else if (!a.signedIn)
        fail(
          "Sign-in was cancelled or could not be verified. No files were sent.",
        );
    } catch {
      fail(
        "Could not verify the private session. Check your connection and sign in again.",
      );
    } finally {
      working(false);
      guard.current = false;
      stage("");
    }
  }
  async function copyKey() {
    try {
      await navigator.clipboard.writeText(secret);
      copiedKey(true);
    } catch {
      reveal(true);
      requestAnimationFrame(() => keyInput.current?.select());
      fail(
        "Clipboard access is unavailable. Copy the selected recovery key manually.",
      );
    }
  }
  async function unlink() {
    if (
      guard.current ||
      !confirm(
        "Disconnect this vault on this device? The rollback checkpoint will be erased. Local and server files will remain. Save your recovery key before continuing.",
      )
    )
      return;
    try {
      await withLock(vaultKey, async () => {
        await checkpoint(vaultKey, null);
      });
      lock();
      setSaved(undefined);
      fail("");
      copies([]);
      status("Disconnected on this device.");
    } catch {
      fail(
        "Could not disconnect this vault. Check other Kettle Notes tabs and storage permissions.",
      );
    }
  }
  async function sync() {
    if (
      guard.current ||
      !enabled ||
      !account.signedIn ||
      !validDigest(secret) ||
      (create && !confirmed)
    )
      return;
    guard.current = true;
    working(true);
    status("");
    fail("");
    copies([]);
    reveal(false);
    stage("Preparing vault…");
    let started = false,
      completed = false,
      accepted = false;
    try {
      await runExclusive(async () => {
        started = true;
        try {
          await withLock(vaultKey, async () => {
            const prior = await checkpoint(vaultKey);
            if (
              prior &&
              prior.state.vaultId !== (await deriveKeys(secret)).vaultId
            )
              throw Error(
                "The recovery key does not match the vault linked to this device.",
              );
            if (!desktop) {
              const check = await fetch("/v1/session", {
                credentials: "same-origin",
                redirect: "error",
                cache: "no-store",
                signal: AbortSignal.timeout(15000),
              });
              if (
                !check.ok ||
                check.headers.get("X-Slate-Sync") !== "1" ||
                (accountId && (await check.json()).account !== accountId)
              )
                throw Error(
                  "Private sign-in expired. Save local edits, reload the site and sign in again.",
                );
            }
            const files = await collect();
            stage("Verifying and merging encrypted files…");
            const result = await runSync({
              endpoint: account.endpoint,
              secret,
              files,
              state: prior?.state,
              create,
              fetcher: desktop
                ? adapter(desktop, account.endpoint)
                : accountId
                  ? accountFetch
                  : undefined,
            });
            accepted = true;
            setCreate(false);
            confirmKey(false);
            stage("Applying local changes…");
            copies(result.conflicts);
            await apply(result.files, result.conflicts);
            stage("Saving the local checkpoint…");
            const record = { state: result.state, time: Date.now() };
            await checkpoint(vaultKey, record);
            setSaved(record);
            status(
              "Sync complete · " +
                result.uploaded +
                " server changes · " +
                result.downloaded +
                " local writes · " +
                result.deleted +
                " local deletions",
            );
            completed = true;
          });
        } catch (e) {
          const detail =
            e instanceof Error
              ? e.message
              : "Retry after checking connectivity and disk access.";
          report(
            (accepted
              ? "Sync incomplete. The server may have changed. Local changes or the checkpoint may be incomplete. Keep the same recovery key and review your files before retrying. "
              : "Sync did not finish. ") + detail,
          );
          if (desktop)
            try {
              setAccount(await desktop.syncInfo());
            } catch {}
        }
      });
      if (!started)
        fail(
          "Sync did not start. Finish pending saves, recordings and conflict recovery first.",
        );
    } catch (e) {
      if (!completed)
        report(
          !started && e instanceof Error
            ? "Sync did not start. " + e.message
            : "Sync incomplete. Review local changes before retrying with the same recovery key.",
        );
    } finally {
      guard.current = false;
      working(false);
      stage("");
    }
  }
  const dialog = available ? (
    <Dialog.Root
      open={visible}
      onOpenChange={(b) => {
        if (!busy) {
          show(b);
          reveal(false);
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content className="dialog syncDialog">
          <Dialog.Title>
            <ShieldCheck />
            Encrypted sync
          </Dialog.Title>
          <Dialog.Close
            aria-label="Close sync"
            disabled={busy}
            className="close"
          >
            <X />
          </Dialog.Close>
          <Dialog.Description>
            Manually sync this vault with your private Kettle Notes site. The recovery
            key encrypts file names and contents on your device.
          </Dialog.Description>
          {loading ? (
            <p>Reading sync settings…</p>
          ) : (
            <>
              <div className="syncStatus">
                <div>
                  <strong>
                    {desktop
                      ? account.signedIn
                        ? "Signed in"
                        : "Sign-in required"
                      : accountId
                        ? "Signed in"
                        : "Private site session"}
                  </strong>
                  <small>{account.endpoint}</small>
                </div>
                {desktop && (
                  <button disabled={busy} onClick={session}>
                    {account.signedIn ? "Sign out" : "Sign in"}
                  </button>
                )}
              </div>
              {!enabled ? (
                <p>
                  Open a supported vault and finish any pending edits before
                  syncing.
                </p>
              ) : (
                <>
                  {saved ? (
                    <div className="syncStatus">
                      <div>
                        <strong>Revision {saved.state.revision}</strong>
                        <small>
                          Last sync {new Date(saved.time).toLocaleString()}
                        </small>
                      </div>
                      <button onClick={unlink} disabled={busy}>
                        Disconnect
                      </button>
                    </div>
                  ) : (
                    <div className="syncModes">
                      <button
                        aria-pressed={!create}
                        disabled={busy}
                        onClick={() => {
                          setCreate(false);
                          confirmKey(false);
                          fail("");
                        }}
                      >
                        Join existing
                      </button>
                      <button
                        aria-pressed={create}
                        disabled={busy}
                        onClick={() => {
                          if (!create) {
                            setCreate(true);
                            setSecret(generateSecret());
                            copiedKey(false);
                            reveal(false);
                            fail("");
                            status("");
                          }
                        }}
                      >
                        Create new
                      </button>
                    </div>
                  )}
                  <label htmlFor="slate-recovery-key">
                    <KeyRound />
                    Recovery key
                  </label>
                  <div className="syncKey">
                    <input
                      id="slate-recovery-key"
                      ref={keyInput}
                      type={revealed ? "text" : "password"}
                      autoComplete="off"
                      spellCheck={false}
                      autoCapitalize="none"
                      readOnly={create || busy}
                      value={secret}
                      placeholder="43-character recovery key"
                      onChange={(e) => {
                        setSecret(e.target.value.trim());
                        copiedKey(false);
                        fail("");
                      }}
                    />
                    <button
                      disabled={!secret || busy}
                      aria-label={
                        revealed ? "Hide recovery key" : "Show recovery key"
                      }
                      onClick={() => reveal(!revealed)}
                    >
                      {revealed ? <EyeOff /> : <Eye />}
                    </button>
                    <button
                      disabled={!secret || busy}
                      aria-label="Copy recovery key"
                      onClick={copyKey}
                    >
                      {copied ? <Check /> : <Copy />}
                    </button>
                    {!create && (
                      <button
                        disabled={!secret || busy}
                        aria-label="Forget recovery key from memory"
                        onClick={lock}
                      >
                        <Lock />
                      </button>
                    )}
                  </div>
                  {create ? (
                    <label className="syncCheck">
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={confirmed}
                        onChange={(e) => confirmKey(e.target.checked)}
                      />
                      I saved the key somewhere safe. Kettle Notes cannot recover a
                      lost key.
                    </label>
                  ) : (
                    <small>
                      Your key stays in memory until you lock, switch vaults or
                      quit. Enter it again after restarting.
                    </small>
                  )}
                  {secret && !validDigest(secret) && (
                    <p role="alert">
                      Enter the complete key generated by Kettle Notes.
                    </p>
                  )}
                  <details className="syncDetails">
                    <summary>What changes during sync?</summary>
                    <p>
                      All supported notes, canvases, bases and new attachments
                      are included. The encoded vault limit is 12 MiB. Modified
                      and deleted attachments require manual reconciliation.
                    </p>
                    <p>
                      Joining merges this folder with the remote vault. Later
                      syncs propagate note deletions. Concurrent edits create
                      conflict copies. Back up both devices before the first
                      sync.
                    </p>
                    <p>
                      The server sees a vault identifier, revision, request
                      timing and encrypted size. Keep the key private. Anyone
                      with the key and access to your site session can decrypt
                      these files.
                    </p>
                  </details>
                  <button
                    className="primary syncSubmit"
                    onClick={sync}
                    disabled={
                      busy ||
                      !account.signedIn ||
                      !validDigest(secret) ||
                      (create && !confirmed)
                    }
                  >
                    {busy ? <LoaderCircle /> : <RefreshCw />}
                    {busy
                      ? step
                      : create
                        ? "Create encrypted vault"
                        : saved
                          ? "Sync now"
                          : "Join and sync"}
                  </button>
                </>
              )}
              {message && <p role="status">{message}</p>}
              {conflicts.length > 0 && (
                <div className="syncConflicts">
                  <strong>Conflict copies</strong>
                  {conflicts.map((path) => (
                    <div key={path}>{path}</div>
                  ))}
                </div>
              )}
              {error && <p role="alert">{error}</p>}
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  ) : null;
  return { available, busy, open, dialog };
}
