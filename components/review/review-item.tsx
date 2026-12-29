"use client";

// Today's review in the sidebar: how much is left, and the way into it. The start page has it too (today.tsx).
import { cn } from "cn";
import { Spinner } from "@/components/spinner";
import { SidebarIcon, SidebarMenuItem, SidebarName, SidebarTip, useSidebar } from "@/components/ui/sidebar";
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
      <SidebarTip name="Review" aside={left ? `${left} left` : undefined} more={title}>
        <SidebarIcon
          onClick={() => void startReview().then(closeDrawer)}
          aria-label={"Review" + (says && ": " + says)}
          aria-busy={starting || undefined}
        >
          {starting ? <Spinner /> : <ReviewRing goal={goal} done={done} width={4} className="mx-px size-[15px]!" />}
          <SidebarName count={!known ? undefined : left ? `${left} left` : goal ? "Done for today" : "Nothing due"}>Review</SidebarName>
        </SidebarIcon>
      </SidebarTip>
    </SidebarMenuItem>
  );
}

/** A small ring on the button that shows the sidebar, while something is left. */
export const ReviewBadge = ({ id }: { id: string }) => (
  <span id={id} className="absolute right-1 bottom-1 size-[11px] rounded-full border-[2.5px] border-brand bg-background ring-2 ring-background">
    <span className="sr-only">There is something to review today</span>
  </span>
);
