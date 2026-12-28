"use client";

import { CircleAlert } from "lucide-react";
import { ViewLink } from "@/components/view-link";
import { isLocal } from "@/lib/account";
import { useMind } from "@/lib/mind";
import { ownModel } from "@/lib/schema/models";
import { useApp } from "@/lib/store";
import { limitReached } from "@/lib/usage";

/** By the composer, only while a limit keeps messages from being answered. */
export function LimitNotice({ className }: { className?: string }) {
  const { model } = useMind();
  const limit = useApp((s) => limitReached(s.usage));
  // A model connected on one's own computer isn't paid from the account's budget.
  const reason = isLocal || !ownModel(model) ? limit : undefined;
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
