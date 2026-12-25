import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DropdownMenu } from "radix-ui";
import { ArrowDown, Ellipsis, Pencil, RotateCw, SquarePen, Trash2, Waypoints } from "lucide-react";
import { cloudAi } from "../cloudAi";
import { api } from "./api";
import { Composer, UsageLine } from "./Composer";
import { Message } from "./Message";
import { href, navigate } from "./route";
import { sessionFor, startChat, useSession, type Session } from "./sessions";
import { ViewHeader } from "./shell";
import { deleteChat, failure, getApp, renameChat, setGraph, toast, useApp } from "./store";
import { QuestionCard } from "./teacher/QuestionCard";
import { EmptyState } from "./ui";

export function ChatView({ chatId, messageId }: { chatId?: string; messageId?: string }) {
  const session = sessionFor(chatId);
  const view = useSession(session);
  const started = view.messages.length > 0;
  return (
    <section className="fa-chat" data-started={started || undefined} aria-label={view.title || "New chat"}>
      <ViewHeader title={view.chatId && <ChatTitle id={view.chatId} title={view.title || "New chat"} />}>
        {view.chatId && <ChatMenu id={view.chatId} session={session} />}
      </ViewHeader>
      {view.status === "loading" ? (
        <div className="fa-chat-loading" role="status" aria-label="Loading chat">
          <i />
          <i />
          <i />
        </div>
      ) : view.status === "missing" ? (
        <EmptyState
          title="This chat isn’t here"
          actions={
            <button className="fa-btn fa-btn-primary" onClick={() => startChat()}>
              <SquarePen /> New chat
            </button>
          }
        >
          It may have been deleted. Propositions that came from it stay in your graph.
        </EmptyState>
      ) : view.status === "error" ? (
        <EmptyState
          title="Couldn’t open this chat"
          actions={
            <button className="fa-btn" onClick={() => void session.load()}>
              <RotateCw /> Try again
            </button>
          }
        >
          {view.loadError || "Check your connection and try again."}
        </EmptyState>
      ) : started ? (
        <Conversation session={session} messageId={messageId} />
      ) : (
        <Start session={session} />
      )}
    </section>
  );
}

function Start({ session }: { session: Session }) {
  const view = useSession(session);
  const graph = useApp((s) => s.graph);
  const fresh = graph && !graph.nodes.length && !graph.sources.length;
  return (
    <div className="fa-start">
      <div className="fa-start-inner">
        <div className="fa-start-top">
          <h1>What are you curious about?</h1>
          <p className="fa-start-lead">Learn by answering questions. What you show you understand goes in your graph.</p>
        </div>
        <Composer session={session} view={view} placeholder="Ask anything" autoFocus />
        <UsageLine />
        {fresh && cloudAi && (
          <p className="fa-start-hint">
            Have notes already? <a href={href({ view: "sources" })}>Import them as sources</a> to give replies more to
            work with.
          </p>
        )}
      </div>
    </div>
  );
}

function Conversation({ session, messageId }: { session: Session; messageId?: string }) {
  const view = useSession(session);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [below, setBelow] = useState(false);
  const [flash, setFlash] = useState<string>();
  const count = view.messages.length;
  const last = view.messages[count - 1];
  // Follow the reply as it streams, unless you scrolled up to read.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !pinned.current) return;
    el.scrollTop = el.scrollHeight;
    // A question taller than the window starts at its first line instead.
    const card = last?.question && document.getElementById("m-" + last.id)?.querySelector(".qc");
    if (card) el.scrollTop += Math.min(0, card.getBoundingClientRect().top - el.getBoundingClientRect().top - 12);
  }, [view.messages]);
  useLayoutEffect(() => {
    pinned.current = true;
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [session, count && last?.role === "user" ? count : 0]);
  // The composer grows while you speak: stay at the end if you were there.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let height = el.clientHeight;
    const watch = new ResizeObserver(() => {
      const shrunk = height - el.clientHeight;
      height = el.clientHeight;
      if (pinned.current && shrunk > 0) el.scrollTop += shrunk;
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
        className="fa-scroll"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
          pinned.current = gap < 80;
          setBelow(gap > 240);
        }}
      >
        <div className="fa-thread" role="log" aria-label="Conversation">
          {view.messages.map((m, i) => {
            // The answered card above already shows this message.
            if (m.answer) return null;
            const next = view.messages[i + 1];
            return (
              <Message
                key={m.key ?? m.id}
                message={m}
                session={session}
                highlight={flash === m.id}
                latest={i === count - 1}
                answering={!!view.messages[i - 1]?.answer}
              >
                {m.question && (
                  <QuestionCard
                    key={m.question.id}
                    question={m.question}
                    answered={next?.answer}
                    skipped={!!next && !next.answer}
                    disabled={view.busy}
                    onSubmit={(answer) => session.answer(answer)}
                  />
                )}
              </Message>
            );
          })}
        </div>
      </div>
      <div className="fa-dock">
        {below && (
          <button className="fa-jump" onClick={scrollDown} aria-label="Scroll to latest message">
            <ArrowDown />
          </button>
        )}
        <Composer session={session} view={view} placeholder={last?.question && !view.busy ? "Answer above or here" : "Reply"} autoFocus />
        <UsageLine />
      </div>
    </>
  );
}

function ChatTitle({ id, title }: { id: string; title: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const start = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== id) return;
      setDraft(title);
      setEditing(true);
    };
    window.addEventListener("fillament:rename-chat", start);
    return () => window.removeEventListener("fillament:rename-chat", start);
  }, [id, title]);
  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);
  if (!editing)
    return (
      <button
        className="fa-title-btn"
        onClick={() => {
          setDraft(title);
          setEditing(true);
        }}
        title="Rename chat"
      >
        <h1>{title}</h1>
      </button>
    );
  const finish = (save: boolean) => {
    setEditing(false);
    if (save) void renameChat(id, draft);
  };
  return (
    <input
      ref={input}
      className="fa-title-input"
      aria-label="Chat name"
      value={draft}
      maxLength={120}
      autoFocus
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(true);
        else if (e.key === "Escape") finish(false);
      }}
    />
  );
}

function ChatMenu({ id, session }: { id: string; session: Session }) {
  const busy = useApp((s) => s.busy.includes(id));
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger className="fa-icon-btn" aria-label="Chat options">
        <Ellipsis />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="fa-menu" align="end" sideOffset={4} collisionPadding={8}>
          <DropdownMenu.Item
            className="fa-menu-item"
            disabled={busy}
            onSelect={async () => {
              try {
                const { job } = await api.extractChat(id);
                if (!job) return void toast("Nothing new to add. Answer questions in this chat to show what you understand.");
                const g = getApp().graph;
                if (g) setGraph({ ...g, jobs: [job, ...g.jobs.filter((j) => j.id !== job.id)] });
                toast("Checking your answers for what you’ve shown you understand. Follow along in Sources.");
              } catch (e) {
                toast(failure(e, "Couldn’t check your answers. Try again."), { tone: "error" });
              }
            }}
          >
            <Waypoints /> Update graph from my answers
          </DropdownMenu.Item>
          <DropdownMenu.Item
            className="fa-menu-item"
            onSelect={() => window.dispatchEvent(new CustomEvent("fillament:rename-chat", { detail: id }))}
          >
            <Pencil /> Rename
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="fa-menu-sep" />
          <DropdownMenu.Item
            className="fa-menu-item"
            data-danger
            onSelect={() => {
              session.stop();
              deleteChat(id, () => navigate({ view: "chat" }, { replace: true }));
            }}
          >
            <Trash2 /> Delete chat
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

