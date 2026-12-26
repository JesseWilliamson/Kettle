"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** A frame whose content changes height without moving a conversation away from its end. */
export function KeepsEnd({ className, children }: { className?: string; children: ReactNode }) {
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
      if (gap < 80) scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight - gap;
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
