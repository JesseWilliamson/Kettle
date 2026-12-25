import { progressText } from "@/lib/pathway";
import type { PathwaySummary } from "@/lib/schema/pathway";

/** "3 of 8", beside a chat's name in a list. */
export const PathwayProgress = ({ pathway }: { pathway?: PathwaySummary }) =>
  pathway && (
    <span className="flex-none text-xs text-muted-foreground tabular-nums" title={progressText(pathway)}>
      {pathway.shown} of {pathway.total}
    </span>
  );
