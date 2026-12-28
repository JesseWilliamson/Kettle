"use client";

// Today's review on the start page, in one line under the year: the sidebar's
// ring, what is left, and the way into it.
import { Spinner } from "@/components/spinner";
import { Button } from "@/components/ui/button";
import { startReview } from "@/lib/review/start";
import { useToday } from "./review-item";
import { ReviewRing } from "./ring";

export function Today() {
  const { goal, done, left, starting, title } = useToday();
  const line = !goal ? "Nothing due today" : !left ? "Done for today" : left === 1 ? "One left today" : done ? `${left} left today` : `${left} to review today`;
  const action = !goal ? "Review anyway" : !left ? "Keep reviewing" : done ? "Continue review" : "Start review";
  return (
    <section className="flex items-center gap-3 text-sm" aria-label="Today’s review" title={title}>
      <ReviewRing goal={goal} done={done} className="size-6" />
      <p className={left ? "font-medium" : "text-muted-foreground"}>
        {line}
        {left > 0 && (
          <span className="sr-only">
            , {done} of {goal} done
          </span>
        )}
      </p>
      <Button size="sm" variant="outline" className="min-w-[118px] pointer-coarse:h-11" disabled={starting} aria-busy={starting || undefined} onClick={() => void startReview()}>
        {starting ? <Spinner label="Starting" /> : action}
      </Button>
    </section>
  );
}
