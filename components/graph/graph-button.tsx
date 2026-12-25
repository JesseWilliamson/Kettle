import type { ComponentProps } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";

/** A button on the graph's surface: over the canvas, in its settings and sheets. */
export const GraphButton = ({ className, ...props }: ComponentProps<typeof Button>) => (
  <Button
    variant="ghost"
    size="text"
    className={cn(
      "gap-[7px] rounded-[5px] p-[5px] text-[length:inherit] font-normal text-(--graph-muted) transition-none hover:not-disabled:bg-(--graph-hover) hover:not-disabled:text-(--graph-ink) focus-visible:outline-1 focus-visible:outline-offset-0 focus-visible:outline-(--graph-accent) aria-pressed:text-(--graph-accent) aria-pressed:hover:not-disabled:text-(--graph-accent)",
      className,
    )}
    {...props}
  />
);
