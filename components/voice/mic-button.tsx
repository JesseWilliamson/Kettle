"use client";

import { Mic } from "lucide-react";
import { cn } from "cn";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { micShortcut, type Dictation } from "@/lib/dictation";

/** Starts a recording: a round mic, or with `label` a full button. */
export function MicButton({ dictation, disabled, label }: { dictation: Dictation; disabled?: boolean; label?: string }) {
  if (!dictation.supported) return null;
  return (
    <TooltipProvider delayDuration={350}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            data-voice-start
            className={cn(
              "flex-none text-foreground disabled:opacity-45",
              label
                ? "inline-flex h-10 items-center justify-center gap-2 rounded-full border border-brand-line bg-brand-soft pr-[18px] pl-3.5 text-sm font-semibold transition-[background-color,border-color,scale] duration-120 hover:not-disabled:border-brand hover:not-disabled:bg-[color-mix(in_srgb,var(--brand)_24%,transparent)] active:not-disabled:scale-98 pointer-coarse:h-[46px] pointer-coarse:text-[15px]"
                : "mr-0.5 grid size-9 place-items-center rounded-full transition-[background-color] duration-120 hover:not-disabled:bg-accent dark:hover:not-disabled:bg-foreground/10 pointer-coarse:size-11",
            )}
            aria-label={label ? undefined : "Think aloud"}
            aria-keyshortcuts={micShortcut.aria}
            disabled={disabled}
            onClick={dictation.start}
          >
            <Mic
              aria-hidden="true"
              className={
                label
                  ? "size-[18px] text-brand-ink [stroke-width:2.1]"
                  : "size-5 [stroke-width:1.9] pointer-coarse:size-[21px]"
              }
            />
            {label}
          </button>
        </TooltipTrigger>
        {/* Touch has no use for a tooltip. */}
        <TooltipContent
          className="flex items-center gap-2 rounded-md border border-input bg-raised px-[9px] py-1.5 text-[12.5px] leading-[1.3] text-foreground shadow-pop [&_svg]:hidden [@media(hover:none)]:hidden"
          side="top"
          sideOffset={6}
        >
          {!label && "Think aloud"}
          <kbd className="font-sans text-xs text-faint">{micShortcut.label}</kbd>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
