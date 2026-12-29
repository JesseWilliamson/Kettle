"use client";

// How much of today's review is done, as a ring that closes (cloud/PRACTICE.md).
import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import "./ring.css";

const SIZE = 28;

/** `width` is how thick it is where it is 28 across. */
export function ReviewRing({ goal, done, width = 5, className }: { goal: number; done: number; width?: number; className?: string }) {
  const r = (SIZE - width) / 2;
  /** The round ends reach beyond the line: a ring that isn't closed must not look it. */
  const open = 1 - width / (2 * Math.PI * r) - 0.05;
  const closed = goal > 0 && done >= goal;
  const before = useRef(closed || !goal);
  const [closing, setClosing] = useState(false);
  // Only when it closes in front of them, not when it is closed already.
  useEffect(() => {
    if (closed && !before.current) setClosing(true);
    before.current = closed || !goal;
  }, [closed, goal]);
  const circle = { cx: SIZE / 2, cy: SIZE / 2, r, strokeWidth: width, pathLength: 1 };
  return (
    <svg
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      fill="none"
      aria-hidden="true"
      data-closing={closing || undefined}
      onAnimationEnd={(e) => e.target === e.currentTarget && setClosing(false)}
      className={cn("review-ring size-7 flex-none overflow-visible", className)}
    >
      <circle {...circle} className={goal ? "stroke-brand/22" : "stroke-foreground/14"} />
      {goal > 0 && (
        <circle
          {...circle}
          className="review-done"
          strokeLinecap="round"
          strokeDasharray={`${closed ? 1 : Math.min(done / goal, open) || 0.001} 2`}
          transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
        />
      )}
      {closing && <circle {...circle} className="review-sweep" strokeLinecap="round" strokeDasharray="0.14 2" />}
      {closed && <path className="review-tick" d="m10.2 14.3 2.7 2.7 5-5.6" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}
