"use client";

import { ViewLink } from "@/components/view-link";
import { chatAvailable } from "@/lib/account";
import { SpokenWords } from "@/components/voice/spoken-words";
import { VoiceNotes } from "@/components/voice/voice-notes";
import { useSession, type Session } from "@/lib/sessions";
import { useApp } from "@/lib/store";
import { Composer } from "./composer";
import { LimitNotice } from "./limit-notice";

/** A new chat: a question, set on the same left edge as the composer. The
    composer's top stays put: words, notes and hints only push things below. */
export function Start({ session }: { session: Session }) {
  const view = useSession(session);
  const graph = useApp((s) => s.graph);
  const fresh = graph && !graph.nodes.length && !graph.sources.length;
  return (
    <div className="flex flex-1 flex-col items-center overflow-y-auto px-5 py-4 max-sm:px-3.5 max-sm:py-2">
      <div className="flex w-[min(700px,100%)] flex-col">
        <div className="flex min-h-[36dvh] flex-col justify-end max-sm:min-h-[32dvh] max-sm:px-1">
          <h1 className="mb-2.5 text-[38px] leading-[1.12] font-semibold tracking-[-0.032em] text-balance max-sm:text-[30px]">
            What are you curious about?
          </h1>
          <p className="mb-7 text-base leading-[1.45] text-pretty text-muted-foreground max-sm:mb-[22px] max-sm:text-[15px]">
            Learn by answering questions. What you show you understand goes in your graph.
          </p>
        </div>
        <Composer session={session} view={view} placeholder="Ask anything" autoFocus />
        {/* Room for the words, so what follows stays where it is. */}
        <div className="flex min-h-7 flex-col gap-1.5 pt-1.5">
          <SpokenWords chat={session.uid} />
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
    </div>
  );
}
