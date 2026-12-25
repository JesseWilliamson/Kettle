import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertDialog } from "radix-ui";
import { X } from "lucide-react";
import { dismiss, failure, useApp } from "./store";

export function Spinner({ label }: { label?: string }) {
  return <span className="fa-spinner" role={label ? "status" : undefined} aria-label={label} />;
}

/** A destructive action that needs a clear yes. Shows its own error if it fails. */
export function Confirm({
  open,
  onOpenChange,
  title,
  children,
  action,
  run,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  action: string;
  run: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (open) setError("");
  }, [open]);
  return (
    <AlertDialog.Root open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fa-overlay" />
        <AlertDialog.Content className="fa-dialog">
          <AlertDialog.Title>{title}</AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="fa-dialog-body">{children}</div>
          </AlertDialog.Description>
          {error && (
            <p className="fa-error" role="alert">
              {error}
            </p>
          )}
          <div className="fa-dialog-actions">
            <AlertDialog.Cancel className="fa-btn" disabled={busy}>
              Cancel
            </AlertDialog.Cancel>
            <button
              className="fa-btn fa-btn-danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await run();
                  onOpenChange(false);
                } catch (e) {
                  setError(failure(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? <Spinner /> : null}
              {action}
            </button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  return (
    <div className="fa-toasts" role="region" aria-label="Notifications">
      <div aria-live="polite" aria-atomic="false">
        {toasts.map((t) => (
          <div key={t.id} className="fa-toast" data-tone={t.tone} role={t.tone === "error" ? "alert" : "status"}>
            <span>{t.message}</span>
            {t.action && (
              <button className="fa-toast-action" onClick={t.action.run}>
                {t.action.label}
              </button>
            )}
            <button className="fa-icon-btn fa-toast-close" aria-label="Dismiss notification" onClick={() => dismiss(t.id)}>
              <X />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  children,
  actions,
}: {
  icon?: ReactNode;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="fa-empty">
      {icon && <div className="fa-empty-icon">{icon}</div>}
      <h2>{title}</h2>
      <p>{children}</p>
      {actions && <div className="fa-empty-actions">{actions}</div>}
    </div>
  );
}

const day = 86400000;
const timeOnly = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const shortDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const longDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
/** "3:41 PM" today, "Yesterday", "Dec 12", or "Dec 12, 2025". */
export function when(iso: string) {
  const t = new Date(iso);
  if (isNaN(+t)) return "";
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (+t >= midnight) return timeOnly.format(t);
  if (+t >= midnight - day) return "Yesterday";
  return t.getFullYear() === now.getFullYear() ? shortDate.format(t) : longDate.format(t);
}
export const plural = (n: number, one: string, many = one + "s") => n.toLocaleString() + " " + (n === 1 ? one : many);

/** The latest value, for callbacks that shouldn't re-subscribe on every render. */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}
export const narrowQuery = "(max-width: 899px)";
export function useMedia(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const update = () => setMatches(m.matches);
    update();
    m.addEventListener("change", update);
    return () => m.removeEventListener("change", update);
  }, [query]);
  return matches;
}
