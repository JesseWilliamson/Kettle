"use client";

// Today's review on the start page: the sidebar's ring, large, with what is
// left and the way into it. Its place and size are in components/chat/start.css.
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
    <section className="today" aria-label="Today’s review">
      <div className="today-ring" title={title}>
        <ReviewRing large goal={goal} done={done} className="size-full" />
        {left > 0 && (
          <p className="today-count">
            <strong>{done}</strong> of {goal}
            <span className="sr-only"> done</span>
          </p>
        )}
      </div>
      <div className="today-words">
        <p className="today-line">{line}</p>
        <Button variant={left ? "default" : "outline"} className="min-w-[142px] pointer-coarse:h-11" disabled={starting} aria-busy={starting || undefined} onClick={() => void startReview()}>
          {starting ? <Spinner label="Starting" /> : action}
        </Button>
      </div>
    </section>
  );
}
