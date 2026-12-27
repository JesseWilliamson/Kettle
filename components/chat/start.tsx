"use client";

import { useState } from "react";
import { Logo } from "@/components/logo";
import { ViewLink } from "@/components/view-link";
import { accountName, chatAvailable } from "@/lib/account";
import { Year } from "@/components/review/year";
import { VoiceNotes } from "@/components/voice/voice-notes";
import { greeting } from "@/lib/greeting";
import { useSession, type Session } from "@/lib/sessions";
import { useApp } from "@/lib/store";
import { Composer } from "./composer";
import { LimitNotice } from "./limit-notice";

/** A new chat: a greeting over the composer. The composer's top stays put: notes and hints only push things below. */
export function Start({ session }: { session: Session }) {
  const view = useSession(session);
  const graph = useApp((s) => s.graph);
  const review = useApp((s) => s.review);
  const [hello] = useState(() => greeting(accountName));
  const fresh = graph && !graph.nodes.length && !graph.sources.length;
  return (
    <div className="flex flex-1 flex-col items-center overflow-y-auto px-5 py-4 max-sm:px-3.5 max-sm:py-2">
      <div className="flex w-[min(700px,100%)] flex-col">
        <div className="flex min-h-[36dvh] flex-col justify-end max-sm:min-h-[32dvh] max-sm:px-1">
          <h1 className="mb-8 flex items-center justify-center gap-3.5 font-serif text-[40px] leading-[1.1] font-normal tracking-[-0.02em] max-sm:mb-6 max-sm:gap-2.5 max-sm:text-[31px]">
            <Logo className="size-[34px] flex-none max-sm:size-7" />
            <span className="min-w-0 text-balance wrap-anywhere">{hello}</span>
          </h1>
        </div>
        <Composer session={session} view={view} placeholder="Ask anything" autoFocus />
        <div className="pt-2 pb-1.5">
          <VoiceNotes />
        </div>
        <LimitNotice className="ml-4" />
        {fresh && chatAvailable && (
          <p className="mt-[14px] ml-4 text-[13.5px] text-muted-foreground">
            Have notes already?{" "}
            <ViewLink to={{ view: "library" }} className="text-brand-ink underline">
              Import them into your library
            </ViewLink>{" "}
            to give replies more to work with.
          </p>
        )}
      </div>
      {/* Its room is kept until the answers are there. */}
      {(!review || !!review.answers.length) && (
        <div className="mt-auto w-[min(700px,100%)] pt-10">
          <div className="review-year">{review && <Year answers={review.answers} closed={review.closed} />}</div>
        </div>
      )}
    </div>
  );
}
