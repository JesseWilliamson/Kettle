import type { Status } from "@/lib/pathway";
import "./pathway.css";

/** The mark inside a status circle. Each status has its own shape, so colour is never the only sign. */
export const statusGlyph: Partial<Record<Status, string>> = {
  shown: "M4.6 8.3 7 10.7 11.6 5.7",
  known: "M4.9 8.2 7.1 10.4 11.2 5.9",
  skipped: "M5 8h6",
};
export function StatusIcon({ status, className = "" }: { status: Status; className?: string }) {
  return (
    <svg className={"pw-status flex-none " + className} data-status={status} viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6.75" />
      {status === "working" && <path className="pw-half" d="M8 3.6a4.4 4.4 0 0 1 0 8.8Z" />}
      {status === "current" && <circle className="pw-dot" cx="8" cy="8" r="3.4" />}
      {statusGlyph[status] && <path d={statusGlyph[status]} />}
    </svg>
  );
}
