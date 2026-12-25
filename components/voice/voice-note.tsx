"use client";

import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { ShieldCheck, TriangleAlert, Undo2, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import type { Dictation } from "@/lib/dictation";

/** A note that would appear off screen, say under a long answer, scrolls in. */
const show = (el: HTMLElement | null) => {
  // After the box has taken its new height.
  if (el) requestAnimationFrame(() => el.scrollIntoView({ block: "nearest" }));
};

function Note({ className, role, children }: { className?: string; role?: "alert" | "note"; children: ReactNode }) {
  return (
    <div
      ref={show}
      role={role}
      className={cn(
        "flex scroll-m-3 animate-in flex-wrap items-center gap-x-2.5 gap-y-1 rounded-xl border bg-[color-mix(in_srgb,var(--raised)_60%,var(--background))] py-2 pr-2 pl-3.5 text-left text-[13px] leading-[1.45] text-muted-foreground duration-200 fade-in-0 [&>p]:min-w-0 [&>p]:flex-[1_1_200px] [&>svg]:size-[17px]",
        className,
      )}
    >
      {children}
    </div>
  );
}
const action =
  "ml-auto h-8 gap-1.5 rounded-full border-0 px-3 text-[13px] font-semibold hover:bg-accent hover:no-underline pointer-coarse:h-10 [&_svg]:size-[15px]!";

/** What the recording has to say beside the box: an error, Undo after a
 *  cancel, or the one-time privacy note. */
export function VoiceNote({
  dictation,
  refocus,
  className,
}: {
  dictation: Dictation;
  refocus: () => void;
  className?: string;
}) {
  const dismiss = () => {
    flushSync(dictation.dismiss);
    refocus();
  };
  const { error, discarded, notice, active, outcome, quiet, phase } = dictation;
  if (!dictation.supported) return null;
  return (
    <>
      {error ? (
        <Note
          key="error"
          role="alert"
          className={cn(
            "border-danger/38 bg-[color-mix(in_srgb,var(--danger)_9%,var(--background))] text-foreground [&>svg]:text-danger",
            className,
          )}
        >
          <TriangleAlert aria-hidden="true" />
          <p>{error.message}</p>
          <span className="ml-auto flex flex-none">
            {error.retry && (
              <Button type="button" variant="link" className={cn(action, "ml-0")} onClick={dictation.start}>
                {error.kept ? "Keep going" : "Try again"}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              className={cn(action, "ml-0 w-8 p-0 hover:not-disabled:text-muted-foreground pointer-coarse:w-10")}
              aria-label="Dismiss"
              onClick={dismiss}
            >
              <X aria-hidden="true" />
            </Button>
          </span>
        </Note>
      ) : discarded ? (
        <Note key="undo" className={cn("w-fit [&>p]:flex-auto", className)}>
          <p>Recording discarded.</p>
          <Button
            type="button"
            variant="link"
            className={action}
            onClick={() => {
              flushSync(dictation.undo);
              refocus();
            }}
          >
            <Undo2 aria-hidden="true" /> Undo
          </Button>
        </Note>
      ) : notice ? (
        <Note key="notice" role="note" className={className}>
          <ShieldCheck aria-hidden="true" />
          <p>
            Your browser turns your speech into text. Chrome sends the audio to Google to do it. Fillament only gets the
            words.
          </p>
          <Button type="button" variant="link" className={action} onClick={dismiss}>
            Got it
          </Button>
        </Note>
      ) : null}
      {/* Milestones only: reading out every word would talk over the speaker. */}
      <span className="sr-only" aria-live="polite">
        {phase === "recording"
          ? quiet
            ? "Still listening."
            : ""
          : active
            ? ""
            : outcome === "added"
              ? "Recording finished. Your words are in the box."
              : outcome === "discarded"
                ? "Recording discarded."
                : ""}
      </span>
    </>
  );
}
