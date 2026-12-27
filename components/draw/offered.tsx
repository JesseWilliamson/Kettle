"use client";

// A mark at the edge of the pad: the teacher did something elsewhere while the
// person was at work here, so the view stayed where it was.
import { ArrowRight, ChartSpline, GraduationCap, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setOffer, useOffer } from "@/lib/draw/hands";

const TURN = { right: "", down: "rotate-90", left: "rotate-180", up: "-rotate-90" };

export function Offered({ padKey }: { padKey: string }) {
  const offer = useOffer();
  if (offer?.key !== padKey) return null;
  const { to, go } = offer;
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="absolute top-2.5 left-1/2 z-10 -translate-x-1/2 animate-in rounded-full border-brand bg-popover shadow-soft duration-200 fade-in-0 pointer-coarse:h-11 dark:bg-popover"
      onClick={() => {
        setOffer();
        go();
      }}
    >
      <GraduationCap className="text-brand" />
      {to === "plot" ? "On the calculator" : to === "draw" ? "On the whiteboard" : "Marked over there"}
      {to === "plot" ? <ChartSpline /> : to === "draw" ? <PenLine /> : <ArrowRight className={TURN[to]} />}
    </Button>
  );
}
