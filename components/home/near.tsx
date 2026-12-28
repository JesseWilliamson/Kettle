"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

/** Whether it has come near the window, or into it (`margin`), once. */
export function useNear<E extends Element>(margin = "600px 0px"): [RefObject<E | null>, boolean] {
  const place = useRef<E>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: margin });
    watch.observe(place.current!);
    return () => watch.disconnect();
  }, [margin]);
  return [place, near];
}

const Figure = dynamic(() => import("./graph/graph-figure").then((m) => m.GraphFigure), { ssr: false });
/** The graph, fetched once it is nearly in view. */
export function Graph() {
  const [place, near] = useNear<HTMLDivElement>("900px 0px");
  return <div ref={place}>{near ? <Figure /> : <div className="graph-plate noscript:hidden" />}</div>;
}

/** Lets the styles know when it is first seen (`data-seen`), so that a line draws itself then. */
export function Seen({ children, className }: { children: ReactNode; className?: string }) {
  const [place, seen] = useNear<HTMLDivElement>("-18% 0px");
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <div ref={place} className={className} data-wait={(ready && !seen) || undefined} data-seen={seen || undefined}>
      {children}
    </div>
  );
}
