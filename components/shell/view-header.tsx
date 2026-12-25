"use client";

import type { ReactNode } from "react";
import { Menu, PanelLeftOpen, SquarePen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar";
import { mod } from "@/lib/keys";
import { startChat } from "@/lib/sessions";
import { VoiceIndicator } from "@/components/voice/voice-button";
import { AccountButton } from "./account-menu";

/** The bar at the top of each view. Shows the sidebar and New chat buttons
    when the sidebar is out of sight. */
export function ViewHeader({ title, children }: { title?: ReactNode; children?: ReactNode }) {
  const { mode, toggle } = useSidebar();
  const drawer = mode === "drawer";
  /** Nothing in it: Page makes it a thin strip, and voice mustn't stretch it. */
  const bare = mode === "open" && !title && !children;
  return (
    <header className="relative z-3 flex h-[52px] flex-none items-center gap-2 px-3 max-sm:h-[50px] max-sm:gap-1 max-sm:px-1.5">
      {mode !== "open" && (
        <div className="mr-0.5 flex gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            onClick={toggle}
            aria-label={drawer ? "Open menu" : "Show sidebar"}
            title={drawer ? "Menu" : "Show sidebar (" + mod + "+Shift+S)"}
          >
            {drawer ? <Menu /> : <PanelLeftOpen />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => startChat()}
            aria-label="New chat"
            title={"New chat (" + mod + "+Shift+O)"}
          >
            <SquarePen />
          </Button>
        </div>
      )}
      <div className="flex min-w-0 flex-1 items-center [&_h1]:truncate [&_h1]:text-[15px] [&_h1]:font-semibold">
        {title}
      </div>
      <VoiceIndicator className={bare ? "absolute top-2.5 right-4" : "mr-1"} />
      {(children || mode === "hidden") && (
        <div className="flex min-w-0 items-center gap-1.5">
          {children}
          {mode === "hidden" && <AccountButton />}
        </div>
      )}
    </header>
  );
}
