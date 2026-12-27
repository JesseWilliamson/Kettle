"use client";

// The parts of the home page that work. They are the app's own with fixed data,
// and are fetched when they come near the window. Whoever uses them keeps their place.
import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { DiagramRef } from "@/lib/schema/diagram";
import { caseOf, shows, useLesson, type Case } from "./answer";
import type { Drawing } from "./figures";

const DiagramCard = dynamic(() => import("./look").then(() => import("@/components/diagram/diagram")).then((m) => m.DiagramCard), { ssr: false });
const Drawn = dynamic(() => import("./drawn").then((m) => m.Drawn), { ssr: false });
const Graph = dynamic(() => import("./graph").then((m) => m.Graph), { ssr: false });

/** What is in it once that is nearly in view. On a slow computer "not yet" and
    "now" can arrive together, so every entry counts, here as in what it holds. */
export function Near({ children, until }: { children: ReactNode; until?: ReactNode }) {
  const place = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: "700px 0px" });
    watch.observe(place.current!);
    return () => watch.disconnect();
  }, []);
  return near ? children : <div ref={place} className="relative">{until}</div>;
}

export const Sketched = ({ wide, narrow, most = 1.5, left }: Omit<Drawing, "alt"> & { most?: number; left?: boolean }) => (
  <Near>
    <Drawn wide={wide} narrow={narrow} most={most} left={left} />
  </Near>
);
export const Rolling = ({ data }: { data: DiagramRef }) => (
  <Near>
    {/* In no chat: how it is left goes nowhere. */}
    <DiagramCard data={data} />
  </Near>
);
export const Ideas = () => (
  <Near>
    <Graph />
  </Near>
);

/** Marks the case that the visitor's own answer is. */
export function Yours({ when }: { when: Case }) {
  const yours = useLesson((s) => !!s.answer && caseOf(s.answer) === when);
  // On the row's upper edge, as "Now" is on a map's piece, so that no row grows.
  return (
    yours && (
      <span className="absolute -top-2.5 right-0 rounded-full bg-[color-mix(in_srgb,var(--brand)_22%,var(--background))] px-2.5 text-[12px] leading-5 font-[550] text-brand-ink">Your answer</span>
    )
  );
}
/** What the graph has of the question at the top. */
export function YourIdea() {
  const answer = useLesson((s) => s.answer);
  const dot = !answer ? "It is an empty ring, since you haven’t answered it yet." : shows(answer) ? "Its dot stands out, since your answer showed that you know it." : "Its dot is faint, since your answer didn’t show it yet.";
  return "The question at the top is there too, as “Two equal coins”. " + dot;
}
