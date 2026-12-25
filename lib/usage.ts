// This month's share of the AI budget, in words and as a level.
import type { Usage } from "./schema/usage";

export const money = (usd: number) => "$" + usd.toFixed(2);
/** The day a month's counters reset, e.g. "January 1". */
export const resetDay = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1)).toLocaleDateString(undefined, { month: "long", day: "numeric", timeZone: "UTC" });
};
/** When today's counters reset (midnight UTC), in the person's own time. */
const resetTime = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
};

/** How much of the month's budget is spent, from 0 to 1. */
export const share = ({ ai }: Usage) => (ai.budgetUsd > 0 ? Math.min(1, ai.usd / ai.budgetUsd) : 1);
export const level = (usage: Usage) => {
  const used = share(usage);
  return used >= 1 ? "full" : used >= 0.8 ? "high" : "ok";
};
export const spent = ({ ai }: Usage) => money(ai.usd) + " of " + money(ai.budgetUsd);

/** Why chat has stopped and when it resumes, or nothing while it works. */
export function limitReached(usage?: Usage) {
  if (!usage) return;
  if (level(usage) === "full")
    return `You’ve used this month’s ${money(usage.ai.budgetUsd)} AI budget. Chat resumes on ${resetDay(usage.month)}.`;
  if (usage.ai.today >= usage.ai.dailyTurns)
    return `You’ve reached today’s limit of ${usage.ai.dailyTurns.toLocaleString()} AI requests. Chat resumes at ${resetTime()}.`;
}
