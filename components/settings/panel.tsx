import type { ComponentProps } from "react";
import { cn } from "cn";
import { Card } from "@/components/page";
import { Button } from "@/components/ui/button";

/** The card a section of the settings is on. */
export const Panel = ({ className, ...props }: ComponentProps<"section">) => (
  <Card className={cn("px-5 py-[18px] text-sm leading-[1.55] max-sm:p-4", className)} {...props} />
);
export const PanelButton = ({ className, ...props }: ComponentProps<typeof Button>) => (
  <Button
    variant="outline"
    className={cn(
      "h-[34px] gap-[7px] rounded-[9px] bg-secondary px-[13px] hover:not-disabled:border-muted-foreground hover:not-disabled:bg-accent [&_svg:not([class*='size-'])]:size-[15px]",
      className,
    )}
    {...props}
  />
);
export const Problem = ({ children }: { children: string }) => (
  <p className="mt-2.5 text-danger" role="alert">
    {children}
  </p>
);
