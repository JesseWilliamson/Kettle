"use client";

// The day's review, as the app shows it, with the visitor's own answer in it.
import { ReviewRing } from "@/components/review/ring";
import { useLesson } from "./lesson";

const GOAL = 10;

export function Day() {
  const answered = useLesson((s) => !!s.answer);
  const done = answered ? 7 : 6;
  return (
    <div className="flex items-center gap-3.5">
      <ReviewRing goal={GOAL} done={done} className="size-9" />
      <p className="text-[15px] leading-[1.5] text-pretty text-muted-foreground">
        <strong className="font-[550] text-foreground">{GOAL - done} left today.</strong> {answered ? "Your answer further up counted. A wrong one does too." : "Every answer counts, wrong ones too."}
      </p>
    </div>
  );
}
