// A disputed claim, in the card beside the words and in the panel.
import type { ReactNode } from "react";
import { cn } from "cn";
import { Check, ChevronRight, CircleHelp, SearchCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Claim } from "@/lib/api";
import { plural } from "@/lib/format";
import { PageLink } from "./page-link";

export const Quote = ({ claim: { quote, page } }: { claim: Claim }) => (
  <blockquote className="border-l-2 pl-2.5 text-[13.5px] break-words whitespace-pre-line">
    {quote}
    {!!page && <PageLink page={page} className="ml-1.5" />}
  </blockquote>
);
export function Evidence({ claim }: { claim: Claim }) {
  const pages = claim.evidence?.filter((e) => /^https?:\/\//.test(e.url)) ?? [];
  if (!pages.length) return null;
  return (
    <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12.5px]" aria-label="Found on the web">
      {pages.map((e) => (
        <li key={e.url} className="max-w-full">
          <a className="block truncate text-brand-ink underline" href={e.url} title={e.url} target="_blank" rel="noopener noreferrer">
            {e.title || e.url}
          </a>
        </li>
      ))}
    </ul>
  );
}
/** The reason, the sources, better wording to put in, and "Dismiss". */
export function Disputed({ claim, onUse, onDismiss, children }: { claim: Claim; onUse?: () => void; onDismiss: () => void; children?: ReactNode }) {
  return (
    <div role="group" aria-label="Disputed claim">
      {children}
      <p className="text-[13.5px] leading-normal text-pretty">{claim.reason}</p>
      {claim.correction && (
        <p className="mt-2 rounded-md bg-secondary px-2.5 py-2 text-[13.5px] leading-normal text-pretty" aria-label="Suggested wording">
          {claim.correction}
        </p>
      )}
      <Evidence claim={claim} />
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {claim.correction && onUse && (
          <Button variant="outline" size="sm" className="pointer-coarse:h-11" onClick={onUse}>
            Use this wording
          </Button>
        )}
        <Button variant="ghost" size="sm" className="pointer-coarse:h-11" onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
    </div>
  );
}
function Group({ icon, title, claims, children }: { icon: ReactNode; title: string; claims: Claim[]; children?: (claim: Claim) => ReactNode }) {
  if (!claims.length) return null;
  return (
    <details className="group text-[13.5px]">
      <summary className={cn("flex cursor-pointer list-none items-center gap-2 rounded-md py-1.5 text-muted-foreground hover:text-foreground pointer-coarse:min-h-11", "[&::-webkit-details-marker]:hidden [&>svg]:size-[15px]")}>
        {icon} {title}
        <ChevronRight className="group-open:rotate-90" aria-hidden="true" />
      </summary>
      <ul className="mt-1.5 mb-2 grid gap-3.5 pl-[23px]">
        {claims.map((claim) => (
          <li key={claim.id}>
            <Quote claim={claim} />
            <p className="mt-1 text-[13px] text-pretty text-muted-foreground">{claim.reason}</p>
            <Evidence claim={claim} />
            {children?.(claim)}
          </li>
        ))}
      </ul>
    </details>
  );
}
export function Others({ claims, onFlag }: { claims: Claim[]; onFlag: (claim: Claim) => void }) {
  const of = (verdict: Claim["verdict"], dismissed = false) => claims.filter((c) => c.verdict === verdict && !!c.dismissedAt === dismissed);
  const [kept, open, holds] = [of("disputed", true), claims.filter((c) => c.verdict === "unverified"), claims.filter((c) => c.verdict === "holds")];
  return (
    <>
      <Group icon={<SearchCheck />} title={kept.length.toLocaleString() + " dismissed"} claims={kept}>
        {(claim) => (
          <Button variant="link" size="text" className="mt-1 text-[13px]" onClick={() => onFlag(claim)}>
            Flag it again
          </Button>
        )}
      </Group>
      <Group icon={<CircleHelp />} title={plural(open.length, "claim") + " couldn’t be verified"} claims={open} />
      <Group icon={<Check />} title={plural(holds.length, "claim") + (holds.length === 1 ? " holds up" : " hold up")} claims={holds} />
    </>
  );
}
