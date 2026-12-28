"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDown } from "lucide-react";
import { cn } from "cn";
import { MessageMap } from "@/components/pathway/chat-pathway";
import { QuestionText } from "@/components/questions/parts";
import { QuestionCard } from "@/components/questions/question-card";
import { WriteTask } from "@/components/questions/write-question";
import { OverPad } from "@/components/draw/panel";
import { StopReading } from "@/components/voice/read-aloud";
import { VoiceNotes } from "@/components/voice/voice-notes";
import { useSession, type Session } from "@/lib/sessions";
import { toast } from "@/components/toaster";
import { onTheirWay } from "@/lib/attachments";
import { chatPad } from "@/lib/draw/pads";
import { hushed } from "@/lib/speech/hush";
import { taughtAt, taughtIn } from "@/lib/speech/lesson";
import { SentFiles } from "./attachments";
import { Composer } from "./composer";
import { LimitNotice } from "./limit-notice";
import { Message, MessageDrawing, MessagePlot } from "./message";
import { Ask, Start } from "./start";
import { partsOf } from "@/lib/schema/chat";

/** The messages and the composer. Replies stream in at the bottom. While there are none, today's review is in their
    place, so that the composer stays where it is when the first is sent. */
export function Conversation({ session, messageId }: { session: Session; messageId?: string }) {
  const view = useSession(session);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [below, setBelow] = useState(false);
  const [flash, setFlash] = useState<string>();
  const over = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(36);
  const list = useRef<HTMLDivElement>(null);
  const count = view.messages.length;
  const last = view.messages[count - 1];
  const taught = useMemo(() => taughtAt(view.messages), [view.messages]);
  // Follow the reply as it streams, unless you scrolled up to read.
  const toEnd = useRef(() => {});
  toEnd.current = () => {
    const el = scroller.current;
    if (!el || !count || !pinned.current) return;
    el.scrollTop = el.scrollHeight;
    // A question taller than the window starts at its first line instead.
    const card = last?.question && document.getElementById("m-" + last.id)?.querySelector("[data-question-card]");
    if (card) el.scrollTop += Math.min(0, card.getBoundingClientRect().top - el.getBoundingClientRect().top - 12);
  };
  useLayoutEffect(() => toEnd.current(), [view.messages]);
  useLayoutEffect(() => {
    pinned.current = true;
    const el = scroller.current;
    if (el && count) el.scrollTop = el.scrollHeight;
  }, [session, count && last?.role === "user" ? count : 0]);
  // What voice says lies over the end of the messages, so that nothing moves.
  // When that is more than a line, leave room to scroll past it.
  useEffect(() => {
    const el = scroller.current;
    if (!over.current || !el) return;
    const watch = new ResizeObserver(([entry]) => {
      const room = Math.max(36, Math.ceil(entry.contentRect.height) + 14);
      if (el.style.getPropertyValue("--over") === room + "px") return;
      el.style.setProperty("--over", room + "px");
      setRoom(room);
      if (pinned.current && list.current) el.scrollTop = el.scrollHeight;
    });
    watch.observe(over.current);
    return () => watch.disconnect();
  }, []);
  // The composer grows as you type, and the pad beside it narrows the column:
  // stay at the end if you were there.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let height = el.clientHeight;
    let width = el.clientWidth;
    const watch = new ResizeObserver(() => {
      const shrunk = height - el.clientHeight;
      const wrapped = width !== el.clientWidth;
      height = el.clientHeight;
      width = el.clientWidth;
      if (!pinned.current) return;
      if (wrapped) toEnd.current();
      else if (shrunk > 0 && list.current) el.scrollTop += shrunk;
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!messageId) return;
    const el = document.getElementById("m-" + messageId);
    if (!el) return;
    pinned.current = false;
    el.scrollIntoView({ block: "center" });
    setFlash(messageId);
    const t = setTimeout(() => setFlash(undefined), 2600);
    return () => clearTimeout(t);
  }, [messageId, session, view.status]);
  const scrollDown = () => {
    const el = scroller.current;
    if (!el) return;
    pinned.current = true;
    el.scrollTo({ top: el.scrollHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  return (
    <>
      <div
        className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain", !count && "flex flex-col", count && "[scrollbar-gutter:stable_both-edges] max-sm:[scrollbar-gutter:auto]")}
        ref={scroller}
        data-scroller
        onScroll={(e) => {
          const el = e.currentTarget;
          const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
          pinned.current = gap < 80;
          setBelow(gap > 240);
        }}
      >
        {!count && <Ask />}
        {!!count && (
          <div
            ref={list}
            className="mx-auto flex w-[min(760px,calc(100%-40px))] flex-col gap-5 pt-2 pb-(--over,36px) max-sm:w-[calc(100%-28px)] max-sm:gap-6"
            role="log"
            aria-label="Conversation"
          >
            {view.messages.map((m, i) => {
              // The answered card above already shows this message.
              if (m.answer) return null;
              // The teacher opened this review: the person wrote nothing.
              if (m.opens) return null;
              const next = view.messages[i + 1];
              const sent = next?.answer ? partsOf(next.drawing) : {};
              return (
                <Message
                  key={m.key ?? m.id}
                  message={m}
                  session={session}
                  highlight={flash === m.id}
                  latest={i === count - 1}
                  taught={taught[i]}
                  answering={!!view.messages[i - 1]?.answer || !view.messages[i - 1]?.text.trim()}
                >
                  {m.map && <MessageMap message={m} session={session} />}
                  {m.question && (
                    <QuestionCard
                      key={m.question.id}
                      question={m.question}
                      padKey={chatPad(view.chatId)}
                      chatId={view.chatId}
                      taught={() => taughtIn(view.messages)}
                      answered={next?.answer}
                      drawing={sent.drawing && <MessageDrawing message={next} chatId={view.chatId} />}
                      plot={sent.plot && <MessagePlot message={next} chatId={view.chatId} />}
                      files={next?.answer && !!next.files?.length && <SentFiles files={next.files} chatId={view.chatId} />}
                      waiting={view.files.length}
                      said={next?.spoken}
                      skipped={!!next && !next.answer}
                      hushed={hushed(view.messages)}
                      toMessage={(text) => {
                        const { draft } = session.view;
                        session.setDraft(draft.trim() ? draft.trimEnd() + "\n" + text : text);
                        window.dispatchEvent(new Event("learnbetter:focus-composer"));
                      }}
                      disabled={view.busy}
                      onSubmit={(answer, along) => {
                        const { kind } = m.question!;
                        if (kind !== "say" && kind !== "write" && onTheirWay(view.files)) return void toast("Your file is still on its way. Submit again in a moment.");
                        session.answer(answer, along);
                      }}
                    />
                  )}
                  {m.question && !next && (
                    <OverPad>
                      {m.question.kind === "write" ? <WriteTask question={m.question} chatId={view.chatId} /> : <QuestionText text={m.question.question} />}
                    </OverPad>
                  )}
                </Message>
              );
            })}
          </div>
        )}
        {/* Over the end of the messages, and above what voice says. It takes no room, and
            nothing of it may stand out below: that would move the end of the messages. */}
        <div className="pointer-events-none sticky bottom-[calc(var(--over,36px)+2px)] z-2 mx-auto -mt-9 h-9 w-[min(760px,calc(100%-40px))] *:pointer-events-auto max-sm:w-[calc(100%-28px)]">
          {below && (
            <button
              className="absolute left-1/2 grid size-9 -translate-x-1/2 animate-in place-items-center rounded-full border border-input bg-raised shadow-soft duration-[160ms] fade-in-0"
              onClick={scrollDown}
              aria-label="Scroll to latest message"
            >
              <ArrowDown className="size-[17px]" />
            </button>
          )}
          <StopReading scroller={scroller} room={room} className="absolute top-1/2 right-0 -translate-y-1/2" />
        </div>
      </div>
      <div className="relative mx-auto w-[min(760px,calc(100%-32px))] flex-none pb-[max(12px,env(safe-area-inset-bottom))] max-sm:w-[calc(100%-16px)] max-sm:pb-[max(8px,env(safe-area-inset-bottom))]">
        <div className="absolute inset-x-0 bottom-full bg-background before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-6 before:bg-linear-to-b before:from-transparent before:to-background">
          <div ref={over} className="flex flex-col gap-1.5 *:last:mb-1.5">
            <VoiceNotes />
          </div>
        </div>
        <Composer
          session={session}
          view={view}
          placeholder={!count ? "Ask anything" : last?.question && !view.busy ? "Answer above or here" : "Reply"}
          autoFocus
        />
        <LimitNotice className="text-center" />
      </div>
      {/* As much room under the composer as over it, so that it stands in the middle. */}
      {!count && <Start />}
    </>
  );
}

