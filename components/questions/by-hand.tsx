"use client";

// An answer written by hand: the way to the whiteboard, and then what is on it.
import { useEffect, type Ref } from "react";
import { PenLine } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { clearDraft, goesAlong, type PadDraft, usePad } from "@/lib/draw/pads";
import { openPad, usePanel } from "@/lib/draw/panel";
import { useThemed } from "@/lib/draw/theme";

/** What went with the last answer by hand. It is in the chat, so the next answer begins on a clean sheet. */
let sheet: PadDraft | undefined;
export const usedSheet = (drawn: PadDraft) => void (sheet = drawn);

const box = "mt-3.5 flex min-h-[92px] w-full flex-col items-center justify-center gap-2.5 rounded-xl border border-input px-3.5 py-3 text-[14px] leading-[1.45]";

export function ByHand({ padKey, ref, disabled }: { padKey: string; ref?: Ref<HTMLButtonElement>; disabled?: boolean }) {
  const pad = usePad(padKey);
  const { open, tool, side } = usePanel();
  const beside = side && open && tool === "draw";
  const draft = goesAlong(pad) ? pad.draft : undefined;
  const shown = useThemed(draft?.picture.src, draft ?? {}, "--raised");
  useEffect(() => {
    if (!disabled && pad.sent && pad.draft === sheet) clearDraft(padKey);
  }, [disabled, pad.sent, pad.draft]);
  if (draft && shown)
    return (
      <div className={cn(box, "bg-raised")}>
        <img src={shown} alt="What you wrote by hand" className="max-h-[132px] max-w-full object-contain" />
        {!beside && (
          <Button ref={ref} type="button" variant="link" size="text" className="text-[13px] pointer-coarse:min-h-10" disabled={disabled} onClick={() => openPad("draw")}>
            Go on writing
          </Button>
        )}
      </div>
    );
  return (
    <div className={cn(box, "border-dashed text-muted-foreground")}>
      {beside ? (
        <span className="flex items-center gap-2">
          <PenLine aria-hidden="true" className="size-4" /> Write it on the whiteboard
        </span>
      ) : (
        <Button ref={ref} type="button" className="h-[38px] px-[18px] font-semibold pointer-coarse:h-11" disabled={disabled} onClick={() => openPad("draw")}>
          <PenLine /> Open the whiteboard
        </Button>
      )}
    </div>
  );
}
