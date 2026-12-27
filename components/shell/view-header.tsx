"use client";

import type { ReactNode } from "react";
import { Menu, PanelLeftOpen, SquarePen } from "lucide-react";
import { cn } from "cn";
import { ReviewBadge, useReviewLeft } from "@/components/review/review-item";
import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar";
import { mod } from "@/lib/keys";
import { startChat } from "@/lib/sessions";
import { AccountButton } from "./account-menu";
import { AtWorkDot, useOutOfSight } from "./at-work";

/** Shows the sidebar, with a dot while agents are at work in it and a ring
    while there is something to review, and starts a chat. For while the sidebar is out of sight. */
export function SidebarButtons({ className, buttons }: { className?: string; buttons?: string }) {
  const { mode, toggle } = useSidebar();
  const atWork = useOutOfSight();
  const left = useReviewLeft();
  const drawer = mode === "drawer";
  if (mode === "open") return null;
  return (
    <div className={cn("flex gap-0.5", className)}>
      <Button
        variant="ghost"
        size="icon"
        onClick={toggle}
        aria-label={drawer ? "Open menu" : "Show sidebar"}
        aria-describedby={[atWork && "at-work-dot", left && "review-badge"].filter(Boolean).join(" ") || undefined}
        title={drawer ? "Menu" : "Show sidebar (" + mod + "+Shift+S)"}
        className={cn("relative", buttons)}
      >
        {drawer ? <Menu /> : <PanelLeftOpen />}
        {atWork && <AtWorkDot id="at-work-dot" state={atWork} />}
        {!!left && <ReviewBadge id="review-badge" />}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        onClick={() => startChat()}
        aria-label="New chat"
        title={"New chat (" + mod + "+Shift+O)"}
        className={buttons}
      >
        <SquarePen />
      </Button>
    </div>
  );
}
/** The account, while the sidebar that has it is hidden. A drawer has it too. */
export const HeaderAccount = () => useSidebar().mode === "hidden" && <AccountButton />;

/** The bar at the top of a view. The graph has none, and floats the same buttons. */
export function ViewHeader({ title, children }: { title?: ReactNode; children?: ReactNode }) {
  const { mode } = useSidebar();
  return (
    <header className="relative z-3 flex h-[52px] flex-none items-center gap-2 px-3 max-sm:h-[50px] max-sm:gap-1 max-sm:px-1.5">
      <SidebarButtons className="mr-0.5" />
      <div className="flex min-w-0 flex-1 items-center [&_h1]:truncate [&_h1]:text-[15px] [&_h1]:font-semibold">
        {title}
      </div>
      {(children || mode === "hidden") && (
        <div className="flex min-w-0 items-center gap-1.5">
          {children}
          <HeaderAccount />
        </div>
      )}
    </header>
  );
}
