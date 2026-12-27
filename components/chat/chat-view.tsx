"use client";

import { useEffect } from "react";
import { RotateCw, SquarePen } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ChatPathway } from "@/components/pathway/chat-pathway";
import { ViewHeader } from "@/components/shell/view-header";
import { Button } from "@/components/ui/button";
import { chatPad } from "@/lib/draw/pads";
import { sessionFor, startChat, useSession } from "@/lib/sessions";
import { PadLayout } from "@/components/draw/panel";
import { voice } from "@/lib/voice";
import { chatAvailable } from "@/lib/account";
import { useDrop } from "./attachments";
import { ChatMenu, ChatTitle } from "./chat-header";
import { Conversation } from "./conversation";
import { Start } from "./start";

export function ChatView({ chatId, messageId }: { chatId?: string; messageId?: string }) {
  const session = sessionFor(chatId);
  const view = useSession(session);
  // Nobody listens in a chat that isn't on screen. A reply under way goes on.
  useEffect(() => () => voice.leave(session.uid), [session]);
  const empty = view.status !== "loading" && view.status !== "missing" && view.status !== "error" && !view.messages.length;
  const { over, ...drop } = useDrop(chatAvailable && (view.status === "new" || view.status === "ready") ? session : undefined);
  return (
    <section className="relative flex flex-col" aria-label={view.title || "New chat"} {...drop}>
      <ViewHeader title={view.chatId && <ChatTitle id={view.chatId} title={view.title || "New chat"} />}>
        {view.chatId && <ChatMenu id={view.chatId} session={session} />}
      </ViewHeader>
      <ChatPathway session={session}>
        <PadLayout padKey={chatPad(view.chatId)} uid={session.uid} shown={view.status !== "loading"} off={empty}>
          {view.status === "loading" ? (
            <div
              className="mx-auto my-6 grid w-[min(760px,calc(100%-40px))] gap-3.5 px-2.5 py-2 *:h-3 *:animate-pulse *:rounded-sm *:bg-secondary"
              role="status"
              aria-label="Loading chat"
            >
              <i className="ml-auto h-[38px]! w-[40%] rounded-2xl!" />
              <i className="w-[92%]" />
              <i className="w-[70%]" />
            </div>
          ) : view.status === "missing" ? (
            <EmptyState
              title="This chat isn’t here"
              actions={
                <Button onClick={() => startChat()}>
                  <SquarePen /> New chat
                </Button>
              }
            >
              It may have been deleted. Propositions that came from it stay in your graph.
            </EmptyState>
          ) : view.status === "error" ? (
            <EmptyState
              title="Couldn’t open this chat"
              actions={
                <Button variant="outline" onClick={() => void session.load()}>
                  <RotateCw /> Try again
                </Button>
              }
            >
              {view.loadError || "Check your connection and try again."}
            </EmptyState>
          ) : view.messages.length ? (
            <Conversation session={session} messageId={messageId} />
          ) : (
            <Start session={session} />
          )}
        </PadLayout>
      </ChatPathway>
      {over}
    </section>
  );
}
