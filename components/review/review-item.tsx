"use client";

// Today's review in the sidebar: how much is left, and the way into it. The start page shows it large (today.tsx).
import { cn } from "cn";
import { Spinner } from "@/components/spinner";
import { SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { startReview } from "@/lib/review/start";
import { useApp } from "@/lib/store";
import { ReviewRing } from "./ring";

export const useReviewLeft = () => useApp((s) => (s.review ? s.review.goal - s.review.done : 0));

/** How far today's review is, here and on the start page. */
export function useToday() {
  const { goal = 0, done = 0, row = 0 } = useApp((s) => s.review) ?? {};
  const known = useApp((s) => !!s.review);
  const starting = useApp((s) => s.startingReview);
  const left = goal - done;
  const says = !known ? "" : !goal ? "nothing due" : left ? `${done} of ${goal} done today` : `done for today, ${goal} of ${goal}`;
  const days = row > 1 ? ` · ${row} days in a row` : "";
  return { goal, done, left, known, starting, says, title: says && says[0].toUpperCase() + says.slice(1) + days };
}

export function ReviewItem() {
  const { closeDrawer } = useSidebar();
  const { goal, done, left, known, starting, says, title } = useToday();
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        onClick={() => void startReview().then(closeDrawer)}
        aria-label={"Review" + (says && ": " + says)}
        aria-busy={starting || undefined}
        title={title}
        className={cn("mt-1 h-[42px] gap-[5px] pl-[4.5px] max-sm:h-[46px] [&>svg]:size-7", left ? "font-semibold" : "text-muted-foreground")}
      >
        <ReviewRing goal={goal} done={done} />
        Review
        <span className={cn("ml-auto inline-flex items-center text-xs font-medium tabular-nums", left ? "font-semibold text-brand-ink" : "text-faint")}>
          {starting ? <Spinner /> : !known ? null : left ? `${left} left` : goal ? "Done for today" : "Nothing due"}
        </span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/** A small ring on the button that shows the sidebar, while something is left. */
export const ReviewBadge = ({ id }: { id: string }) => (
  <span id={id} className="absolute right-1 bottom-1 size-[11px] rounded-full border-[2.5px] border-brand bg-background ring-2 ring-background">
    <span className="sr-only">There is something to review today</span>
  </span>
);
