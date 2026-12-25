"use client";

import { cn } from "cn";
import { useApp } from "@/lib/store";

const resetDay = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1)).toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
};

/** This month's spending, under the composer. */
export function UsageLine({ className }: { className?: string }) {
  const usage = useApp((s) => s.usage);
  const line = cn("mt-[9px] text-center text-xs leading-[1.45] text-faint tabular-nums", className);
  if (!usage)
    return (
      <p className={line} aria-hidden="true">
        &nbsp;
      </p>
    );
  const { usd, budgetUsd } = usage.ai;
  const full = usd >= budgetUsd;
  return (
    <p className={cn(line, full ? "text-danger" : usd >= budgetUsd * 0.8 && "text-warn")}>
      ${usd.toFixed(2)} of ${budgetUsd.toFixed(2)} this month
      {full && <> · Limit reached until {resetDay(usage.month)}</>}
    </p>
  );
}
