"use client";

import { CircleAlert } from "lucide-react";
import { ViewLink } from "@/components/view-link";
import { useApp } from "@/lib/store";
import { limitReached } from "@/lib/usage";

/** By the composer, only while a limit keeps messages from being answered. */
export function LimitNotice({ className }: { className?: string }) {
  const reason = useApp((s) => limitReached(s.usage));
  return (
    <div role="status" className={className}>
      {reason && (
        <p className="mt-2.5 text-[13px] leading-[1.45] text-pretty text-muted-foreground">
          <CircleAlert className="mr-1.5 inline size-[15px] align-[-3px] text-danger" aria-hidden="true" />
          {reason}{" "}
          <ViewLink
            to={{ view: "settings", section: "usage" }}
            className="whitespace-nowrap text-brand-ink underline underline-offset-2"
          >
            See usage
          </ViewLink>
        </p>
      )}
    </div>
  );
}
