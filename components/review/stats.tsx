"use client";

// What someone has done here, ever: a quiet line at the foot of the start page.
import { useMemo } from "react";
import { useApp } from "@/lib/store";

export function Stats() {
  const totals = useApp((s) => s.totals);
  const ideas = useApp((s) => s.graph?.nodes.length ?? 0);
  const answers = useApp((s) => s.review?.answers);
  const days = useMemo(() => new Set(answers?.map((m) => new Date(m * 60_000).toDateString())).size, [answers]);
  if (!totals?.sent) return null;
  const figures = [
    [totals.sent, "message sent", "messages sent"],
    [totals.answered, "question answered", "questions answered"],
    [ideas, "idea in your graph", "ideas in your graph"],
    [days, "day of learning", "days of learning"],
  ] as const;
  return (
    <ul aria-label="All time" className="flex flex-wrap justify-center gap-x-6 gap-y-1 text-[13px] text-faint tabular-nums">
      {figures.map(
        ([n, one, many]) =>
          n > 0 && (
            <li key={many}>
              <strong className="font-semibold text-muted-foreground">{n.toLocaleString()}</strong> {n === 1 ? one : many}
            </li>
          ),
      )}
    </ul>
  );
}
