"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";

/** A frame whose content changes height without moving a conversation away from its end.
    `head`: what stays in sight even when the end then doesn't. */
export function KeepsEnd({ className, head, children }: { className?: string; head?: RefObject<HTMLElement | null>; children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const scroller = frame.current?.closest<HTMLElement>("[data-scroller]");
    if (!scroller) return;
    const box = frame.current!;
    let gap = 0;
    let height = 0;
    const measure = () => {
      gap = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      height = box.offsetHeight;
    };
    // Scrolling that a change of height caused comes before the observer.
    const scrolled = () => void (box.offsetHeight === height && measure());
    measure();
    const watch = new ResizeObserver(() => {
      // What somebody opened in it brings itself into sight, and the rest stays under their finger.
      if (gap < 80 && !box.querySelector("[data-opened]")) {
        scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight - gap;
        if (head?.current) scroller.scrollTop += Math.min(0, head.current.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12);
      }
      measure();
    });
    watch.observe(box);
    scroller.addEventListener("scroll", scrolled);
    return () => {
      watch.disconnect();
      scroller.removeEventListener("scroll", scrolled);
    };
  }, []);
  return (
    <div ref={frame} className={className}>
      {children}
    </div>
  );
}
